import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import pg from "pg";
import { bootstrapAdmin } from "../auth/bootstrap.js";
import { synchronizePermissionCatalog } from "../auth/permissions.js";
import { runMigrations } from "../db/migration-runner.js";
import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.js";
import { defaultPlanRule, readPlanRule, requirePlanAdmin, savePlanRule } from "../toolbox-plan-rules.js";
import { startDisposablePostgres } from "./postgres-container.js";

test("invoice plan settings enforce admin status, exact decimals and append-only versions", async (t) => {
  const db = await startDisposablePostgres();
  const pool = new pg.Pool({ connectionString: await db.createDatabase("plan_rules") });
  t.after(async () => {
    await pool.end();
    await db.stop();
  });
  await runMigrations(pool, resolve("database/migrations"));
  await synchronizePermissionCatalog(pool);
  const admin = async (username: string) => {
    await bootstrapAdmin(pool, { username, displayName: username, password: randomUUID() });
    return loadExistingBootstrapActor(pool, username);
  };
  const a = await admin("admin-a");
  const b = await admin("admin-b");
  await requirePlanAdmin(pool, a);
  assert.deepEqual(await readPlanRule(pool), {
    version: 0, exchangeRate: "6.7", taxFactor: "1.13", upliftFactor: "1.02",
  });

  for (const invalid of [
    null, [], {}, { ...defaultPlanRule, actor: a.userId }, { ...defaultPlanRule, version: -1 },
    { ...defaultPlanRule, version: 0.2 }, { ...defaultPlanRule, version: "0" },
    { ...defaultPlanRule, taxFactor: "0.99" }, { ...defaultPlanRule, upliftFactor: "2.000001" },
    ...[null, 7, "0.0", "1000", "-1", "1e2", "2.0000001", " 7", "NaN"].map((exchangeRate) => ({
      ...defaultPlanRule, exchangeRate,
    })),
  ]) {
    await assert.rejects(savePlanRule(pool, a, invalid), { status: 400, code: "invalid_plan_rule" });
  }
  await assert.rejects(savePlanRule(pool, a, { ...defaultPlanRule, version: 1 }), { status: 409 });
  const values = [
    { version: 0, exchangeRate: "0.000001", taxFactor: "1", upliftFactor: "2" },
    { version: 0, exchangeRate: "999.999999", taxFactor: "2", upliftFactor: "1" },
  ];
  const attempts = await Promise.allSettled([savePlanRule(pool, a, values[0]), savePlanRule(pool, b, values[1])]);
  const winner = attempts.findIndex((result) => result.status === "fulfilled");
  assert.ok(winner >= 0);
  const other = attempts[1 - winner];
  assert.equal(other.status, "rejected");
  assert.equal(other.reason.code, "plan_rule_conflict");
  const current = { ...values[winner], version: 1 };
  assert.deepEqual(await readPlanRule(pool), current);
  await assert.rejects(savePlanRule(pool, b, defaultPlanRule), { status: 409 });

  // A revoked admin still has the legacy role and the old session's permissions.
  await pool.query("DELETE FROM app_user_roles WHERE user_id=$1", [a.internalUserId]);
  await assert.rejects(requirePlanAdmin(pool, a), { status: 403 });
  await assert.rejects(savePlanRule(pool, a, current), { status: 403 });
  await assert.rejects(savePlanRule(pool, { ...b, userId: a.userId }, current), { status: 403 });
  const restored = await savePlanRule(pool, b, { ...defaultPlanRule, version: current.version });
  assert.deepEqual(restored, { ...defaultPlanRule, version: 2 });
  const history = await pool.query(
    "SELECT version, previous_version, actor_id, created_at FROM toolbox_plan_rules ORDER BY version",
  );
  assert.deepEqual(history.rows.map((row) => [row.version, row.previous_version, row.actor_id]), [
    [1, null, [a, b][winner].internalUserId], [2, 1, b.internalUserId],
  ]);
  assert.ok(history.rows.every((row) => row.created_at instanceof Date));
  for (const sql of ["UPDATE toolbox_plan_rules SET tax_factor=1", "DELETE FROM toolbox_plan_rules", "TRUNCATE toolbox_plan_rules"])
    await assert.rejects(pool.query(sql), /immutable/);
  for (const [version, rate, code] of [[3, "1.0000001", "23514"], [4, "6", "23503"]])
    await assert.rejects(pool.query(
      "INSERT INTO toolbox_plan_rules(version,exchange_rate,tax_factor,uplift_factor,actor_id) VALUES ($1,$2,1,1,$3)",
      [version, rate, b.internalUserId],
    ), { code });

  for (const name of ["toolbox_plan_records", "toolbox_plan_events"]) {
    await assert.rejects(pool.query("DELETE FROM " + name), { code: "23514" });
    await assert.rejects(pool.query("TRUNCATE " + name + " CASCADE"), { code: "23514" });
  }
  // Verify the actual runtime grants in a fresh local copy.
  await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
  const client = await pool.connect();
  try {
    await client.query("BEGIN; CREATE ROLE quote_trial NOLOGIN");
    await client.query(await readFile("scripts/local-edition/access.sql", "utf8"));
    await client.query("SET LOCAL ROLE quote_trial");
    await client.query(
      `INSERT INTO toolbox_plan_rules(version,exchange_rate,tax_factor,uplift_factor,actor_id)
       SELECT MAX(version)+1, 7, 1, 1, $1 FROM toolbox_plan_rules ON CONFLICT (version) DO NOTHING
       RETURNING version, exchange_rate, tax_factor, uplift_factor`,
      [b.internalUserId],
    );
    const id = randomUUID();
    await client.query(
      `INSERT INTO toolbox_plan_records
        (id,owner_id,supplier,target,invoice_count,calculation,rule,application)
       VALUES ($1,$2,'sample',12.34,1,'{}','{}','{"ids":["1"]}')`, [id, b.internalUserId],
    );
    await client.query(
      `INSERT INTO toolbox_plan_events(record_id, attempt, request_id, state)
       VALUES ($1,1,$2,'processing')`, [id,randomUUID()],
    );
    assert.equal((await client.query("SELECT * FROM toolbox_plan_events WHERE record_id=$1",[id])).rowCount,1);
    for (const sql of ["DELETE FROM toolbox_plan_records", "UPDATE toolbox_plan_events SET pp=''",
      "TRUNCATE toolbox_plan_records CASCADE", "SELECT actor_id FROM toolbox_plan_rules", "UPDATE toolbox_plan_rules SET tax_factor=1", "DELETE FROM toolbox_plan_rules"]) {
      await client.query("SAVEPOINT access_check");
      await assert.rejects(client.query(sql), { code: "42501" });
      await client.query("ROLLBACK TO SAVEPOINT access_check");
    }
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
