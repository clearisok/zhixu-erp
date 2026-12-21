import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import pg from "pg";
import { MemoryAttachmentStorage } from "../attachments/storage.ts";
import { verifyMigrationsCurrent } from "../db/migration-runner.ts";
import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.ts";
import { readReconciliationLedger } from "../cargo/reconciliation.ts";
import { startDisposablePostgres } from "./postgres-container.ts";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { dispatch } from "./next-fulfillment-scenario.mjs";
import {
  recoveryState,
  verifyRecoveryObjects,
} from "./next-recovery-evidence.mjs";

test(
  "prelaunch: four isolated sessions match fixture permissions, including after revocation",
  { timeout: 120000 },
  async (t) => {
    const fixture = await startFulfillment(t);
    const { request, primary, pool, origin } = fixture;
    const { id } = await dispatch(fixture);
    const order = "sales-orders/" + primary;
    const ledger = "cargo/orders/" + primary + "/reconciliation";
    const schedule = "production-scheduling/orders/" + primary;
    const totals =
      "closing/year?year=" +
      (await request("finance", order)).salesOrder.contractDeliveryDate.slice(
        0,
        4,
      );
    for (const path of [
      order,
      ledger,
      schedule,
      totals,
      "quotes/FX-670",
      "team-access",
    ]) {
      const res = await fetch(origin + "/api/v1/" + path);
      assert.equal(res.status, 401, path);
      await res.body?.cancel();
    }
    for (const job of ["follow", "buyer", "planner", "finance"]) {
      const finance = job === "finance",
        buyer = job === "buyer";
      const { permissions } = await request(job, "auth/permissions");
      const expected = [
        "order.view",
        ...(finance
          ? [
              "closing.view",
              "commercial.sale.view",
              "commercial.labor.view",
              "quote.view",
              "quote.cost.view",
            ]
          : ["style_progress.read"]),
        ...(buyer
          ? ["style_progress.edit", "style_progress.view_history"]
          : ["schedule.view"]),
        ...(job === "planner" ? ["schedule.edit"] : []),
      ];
      assert.deepEqual(permissions.toSorted(), expected.toSorted(), job);
      assert.equal((await request(job, order)).salesOrder.id, primary);
      await request(job, "team-access", undefined, 403);
      await request(job, "team-roles", undefined, 403);
      await request(job, totals, undefined, finance ? 200 : 403);
      await request(job, "quotes/FX-670", undefined, finance ? 200 : 403);
      await request(job, schedule, undefined, buyer ? 403 : 200);
      const report = await request(job, ledger, undefined, finance ? 403 : 200);
      if (!finance) {
        assert.equal(report.orderId, primary);
        assert.equal(report.deal, null);
        assert.equal(report.canEstimate, false);
      }
      const book = await request(job, "cargo");
      assert.equal(book.history.length > 0, buyer);
      for (const field of ["lines", "shipments", "documents"])
        assert.equal(book[field].length > 0, !finance, field);
      assert.equal(book.links.length > 0, finance);
      const { current } = await request(job, order + "/commercial-versions");
      for (const row of [current, ...current.lines]) {
        for (const key of ["sale", "labor"]) {
          if (!finance)
            assert.deepEqual(row[key], { visibility: "restricted" });
          else assert.equal(row[key].visibility, "allowed");
        }
      }
    }
    // Existing cookies must not retain the withdrawn field, journal or plan.
    const withdrawn = await pool.query(`DELETE FROM app_role_permissions WHERE
  (role_id,permission_key) IN (('drill-finance','commercial.sale.view'),('drill-buyer','style_progress.read'),('drill-planner','schedule.view'))`);
    assert.equal(withdrawn.rowCount, 3);
    const { current } = await request(
      "finance",
      order + "/commercial-versions",
    );
    for (const row of [current, ...current.lines]) {
      assert.deepEqual(row.sale, { visibility: "restricted" });
      assert.equal(row.labor.visibility, "allowed");
    }
    await request("buyer", ledger, undefined, 403);
    const limited = await request("buyer", "cargo");
    for (const key of ["lines", "shipments", "documents", "history"])
      assert.deepEqual(limited[key], []);
    // Retaining edit without read is insufficient for writing to the journal.
    const prior = await request("follow", ledger);
    const line = prior.lines.find((l) => l.id === id);
    await request(
      "buyer",
      "cargo",
      {
        action: "demand",
        id,
        version: line.version,
        requestId: randomUUID(),
        demand: "101",
        note: "synthetic read revocation",
      },
      403,
    );
    assert.deepEqual((await request("follow", ledger)).lines, prior.lines);
    await request("planner", schedule, undefined, 403);
  },
);

// The two URLs below are created by startDisposablePostgres in this process.
// Never accept a caller-supplied target, database URL or backup filename.
function pgTool(tool, connectionString, options, input) {
  const url = new URL(connectionString);
  const db = url.pathname.slice(1);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, "postgres");
  assert.match(
    db,
    tool === "pg_dump"
      ? /^zhixu_it_next_fulfillment_[a-f0-9]{8}$/u
      : /^zhixu_it_phase7_restore_[a-f0-9]{8}$/u,
  );
  const host = url.searchParams.get("host") || url.hostname;
  assert.ok(host === "127.0.0.1" || host.startsWith("/"));
  return execFileSync(
    tool,
    [
      "-w",
      "-h",
      host,
      "-p",
      url.port || "5432",
      "-U",
      "postgres",
      "-d",
      db,
      ...options,
    ],
    {
      input,
      timeout: 60000,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        PGPASSWORD: decodeURIComponent(url.password),
      },
    },
  );
}
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
test(
  "prelaunch: paired point-in-time dump and attachments survive a later receipt, tampering fails closed",
  { timeout: 180000 },
  async (t) => {
    const fixture = await startFulfillment(t);
    const { pool, storage, primary } = fixture;
    const { id, finish } = await dispatch(fixture);
    const source = pool.options.connectionString;
    const other = await startDisposablePostgres();
    t.after(() => other.stop());
    const target = await other.createDatabase("phase7_restore");
    assert.ok(source !== target);
    const dst = new pg.Pool({ connectionString: target });
    try {
      const before = await recoveryState(pool);
      const objects = await verifyRecoveryObjects(pool, storage);
      const files = new Map(
        [...storage.objects].map(([key, bytes]) => [key, Buffer.from(bytes)]),
      );
      assert.equal(files.size, objects.objects);
      const dump = pgTool("pg_dump", source, ["-Fc"]);
      const signature = digest(dump);
      assert.deepEqual(await recoveryState(pool), before);
      await finish();
      const arrived = async (db) =>
        Number(
          (
            await db.query(
              "SELECT arrived FROM wo_cargo_balance_v3 WHERE id=$1",
              [id],
            )
          ).rows[0].arrived,
        );
      assert.equal(await arrived(pool), 100);
      const restore = async (bytes) => {
        assert.ok(digest(bytes) === signature, "archive mismatch");
        const empty = await dst.query(
          "SELECT count(*)::int n FROM pg_class WHERE relnamespace='public'::regnamespace",
        );
        assert.equal(empty.rows[0].n, 0, "nonempty target");
        pgTool(
          "pg_restore",
          target,
          [
            "--single-transaction",
            "--exit-on-error",
            "--no-owner",
            "--no-privileges",
          ],
          bytes,
        );
      };
      await assert.rejects(
        restore(dump.subarray(0, dump.length - 1)),
        /archive mismatch/,
      );
      await restore(dump);
      await assert.rejects(restore(dump), /nonempty target/);
      assert.deepEqual(await recoveryState(dst), before);
      await verifyMigrationsCurrent(dst, resolve("database/migrations"));
      const recovered = new MemoryAttachmentStorage();
      const verify = () => verifyRecoveryObjects(dst, recovered);
      await assert.rejects(verify(), /missing attachment/);
      for (const [key, bytes] of files) await recovered.put(key, bytes);
      const [first, bytes] = files.entries().next().value;
      const corrupt = Buffer.from(bytes);
      corrupt[0] ^= 1;
      await recovered.put(first, corrupt);
      await assert.rejects(verify(), /attachment digest mismatch/);
      await recovered.put(first, bytes);
      assert.deepEqual(await verify(), objects);
      const ledger = await readReconciliationLedger(
        dst,
        await loadExistingBootstrapActor(dst, "demo"),
        primary,
      );
      assert.equal(Number(ledger.lines.find((l) => l.id === id).arrived), 60);
      assert.equal(await arrived(dst), 60);
      assert.equal(await arrived(pool), 100);
      assert.deepEqual(await recoveryState(dst), before);
      t.diagnostic(
        JSON.stringify({
          tables: Object.keys(before.tables).length,
          sequences: Object.keys(before.sequences).length,
          ...objects,
        }),
      );
    } finally {
      await dst.end();
    }
  },
);
