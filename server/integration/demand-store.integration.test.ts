import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import pg from "pg";
import type { SavedDemand } from "../cargo/demand-contract.js";
import {
  readDecisions,
  readHistory,
  readUnits,
  saveDecision,
  saveUnit,
} from "../cargo/demand-store.js";
import { runMigrations } from "../db/migration-runner.js";
import { normalizationReferences } from "../sales-orders/normalization-preview.js";
import { createSalesOrder } from "../sales-orders/repository.js";
import { startDisposablePostgres } from "./postgres-container.js";

test("Next demand decisions on a disposable PG16 cluster", async (t) => {
  const db = await startDisposablePostgres();
  const pool = new pg.Pool({ connectionString: await db.createDatabase("demand_store") });
  t.after(async () => {
    await pool.end();
    await db.stop();
  });
  await runMigrations(pool, resolve("database/migrations"));
  const { id: orderId } = await createSalesOrder(pool, { creationSource: "manual" });
  const other = await createSalesOrder(pool, { creationSource: "manual" });
  const actor = (await pool.query(`INSERT INTO app_users(username, password_hash, display_name)
    VALUES ('demand-test','unused','Synthetic') RETURNING id::text`)).rows[0].id;
  const key = "a".repeat(64);
  const value: SavedDemand = {
    fingerprint: "b".repeat(64), quantity: 120, unit: "千克", label: "采购",
    style: "SYN", color: "蓝色", name: "合成面料", sourceIds: ["SYN-1"],
    selection: { kind: "purchase" }, reason: "核对",
  };
  const decision = { orderId, key, value, version: 0 };
  const rule = { kind: "面料", name: "合成面料", from: "克", to: "千克", factor: 0.001, version: 0 };
  const c = await pool.connect();
  const rival = await pool.connect();
  try {
    await t.test("Next runtime can only read and append after explicit provisioning", async () => {
      await pool.query(`CREATE ROLE quote_trial NOLOGIN;
        GRANT SELECT ON app_users, sales_order_effective_identities TO quote_trial;
        GRANT SELECT, UPDATE ON sales_order_attribution_write_epoch TO quote_trial`);
      await c.query("SET ROLE quote_trial");
      await assert.rejects(readUnits(c), { status: 503 });
      await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
      await pool.query(await readFile("scripts/local-edition/access.sql", "utf8"));
      await rival.query("SET ROLE quote_trial");
      assert.deepEqual(await readUnits(c), []);
      assert.deepEqual(await readDecisions(c, [orderId]), []);
      await assert.rejects(c.query("DELETE FROM material_demand_decisions"), { code: "42501" });
      await assert.rejects(c.query("UPDATE material_demand_unit_rules SET factor=1"), { code: "42501" });
    });

    await t.test("concurrent revision has one winner, other orders and rollback stay isolated", async () => {
      const attempts = await Promise.allSettled([c, rival].map(client => saveDecision(client, actor, decision)));
      assert.equal(attempts.filter(x => x.status === "fulfilled").length, 1);
      assert.equal(attempts.find(x => x.status === "rejected")?.reason.status, 409);
      await assert.rejects(saveDecision(c, actor, { ...decision, version: 3 }), { status: 409 });
      await c.query("BEGIN");
      try {
        await saveDecision(c, actor, { ...decision, orderId: other.id });
        await assert.rejects(saveDecision(c, actor, decision), { status: 409 });
      } finally {
        await c.query("ROLLBACK");
      }
      assert.deepEqual(await readDecisions(c, [other.id]), []);
      await saveDecision(c, actor, { ...decision, orderId: other.id });
      assert.equal((await readDecisions(c, [orderId])).length, 1);
      assert.equal((await readDecisions(c, [orderId, other.id])).length, 2);
    });

    await t.test("reconfirmation and undo preserve prior snapshots, actor and revision", async () => {
      const changed: SavedDemand = {
        ...value, quantity: 130, fingerprint: "c".repeat(64), sourceIds: ["SYN-2"],
        selection: { kind: "lines", ids: ["SYN-2"] },
      };
      await saveDecision(c, actor, { ...decision, version: 1, value: changed });
      await saveDecision(c, actor, { ...decision, version: 2, value: null });
      const history = await readHistory(c, orderId, key);
      assert.deepEqual(history.map(row => row.value), [null, changed, value]);
      assert.deepEqual(history.map(row => row.version), [3, 2, 1]);
      assert.equal(history[0].by, "Synthetic");
      assert.ok(Number.isFinite(Date.parse(history[0].at)));
      assert.deepEqual(await readDecisions(c, [orderId]), [history[0]]);
      assert.equal((await readHistory(c)).length, 4);
      await assert.rejects(saveDecision(c, actor, decision), { status: 409 });
      await assert.rejects(pool.query("DELETE FROM material_demand_decisions"), { code: "23514" });
    });

    await t.test("unit rule scope, bounds, version conflict and disabled head", async () => {
      await saveUnit(c, actor, rule);
      await assert.rejects(saveUnit(rival, actor, rule), { status: 409 });
      await saveUnit(rival, actor, { ...rule, kind: "辅料" });
      await saveUnit(c, actor, { ...rule, version: 1, factor: null });
      const rules = await readUnits(rival);
      assert.equal(rules.length, 2);
      assert.equal(rules.find(u => u.kind === "面料")?.factor, null);
      assert.equal(rules.find(u => u.kind === "面料")?.version, 2);
      assert.equal(rules.find(u => u.kind === "辅料")?.factor, 0.001);
      for (const factor of [0, -1, 1e-9, 1e10])
        await assert.rejects(saveUnit(c, actor, { ...rule, factor, version: 2 }), { code: "23514" });
      await assert.rejects(pool.query("UPDATE material_demand_unit_rules SET factor=1"), { code: "23514" });
    });

    await t.test("order evidence includes decision history and fails closed on a partial schema", async () => {
      await c.query("RESET ROLE");
      assert.ok((await normalizationReferences(c)).some(([table]) => table === "material_demand_decisions"));
      await c.query("BEGIN");
      try {
        await c.query("ALTER TABLE material_demand_decisions RENAME TO hidden_decisions");
        await assert.rejects(normalizationReferences(c), { code: "demand_reference_schema_incomplete" });
        await assert.rejects(readDecisions(c, [orderId]), { status: 503 });
      } finally {
        await c.query("ROLLBACK");
      }
    });
  } finally {
    c.release();
    rival.release();
  }
});
