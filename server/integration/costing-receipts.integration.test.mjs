import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { dualFixture } from "../../tests/fixtures/cost-dual.mjs";
import { Ledger } from "../../tools/cost/ledger.ts";
import { createApp } from "../app.ts";
import { createCosting } from "../cost/routes.ts";
import { execution, withCostMaintenance } from "../cost/lock.ts";
import { drainWindow, HostedLedger } from "../cost/receipts.ts";

const identity = { userId: "a", permissions: ["costing.calculate", "commercial.labor.view", "order.view"] };
const input = () => ({ requestId: randomUUID(), style: "D", exchangeRate: "7" });
const progress = body => "progress/" + body.requestId;

async function fixture(t, pool) {
  const home = mkdtempSync(join(tmpdir(), "cost-receipts-"));
  const folder = join(home, "zhixu");
  const source = Promise.withResolvers();
  const api = {
    home, source, folder, reads: 0, revoked: false,
    file: join(folder, createHash("sha256").update("a").digest("hex") + ".sqlite"),
    restart() {
      api.route = createCosting(home, async () => {
        api.reads++;
        await source.promise;
        return dualFixture();
      }, true, undefined, pool);
      api.app = createApp({ pool: pool ?? {}, allowedOrigins: ["http://localhost"], costing: api.route,
        identityAuthority: { mode: "session", resolve: async req =>
          api.revoked && req.headers.cookie === "original" ? null : { ...identity, userId: req.headers.cookie === "other" ? "b" : "a" },
        },
      });
    },
  };
  api.restart();
  const server = createServer((req, res) => api.app(req, res)).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    source.resolve();
    await api.route.drain();
    await new Promise(resolve => server.close(resolve));
    rmSync(home, { recursive: true, force: true });
  });
  api.call = async (path, body, { cookie = "original", receipt, origin = "http://localhost" } = {}) => {
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/api/v1/costing/" + path, {
      headers: { cookie, "x-zhixu-request": "1", "x-costing-user": cookie === "other" ? "b" : "a",
        "content-type": "application/json", origin, ...(receipt && { "x-costing-request": receipt }) },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
    });
    return { status: res.status, ...await res.json() };
  };
  api.wait = async body => {
    for (let i = 0; i < 100; i++) {
      const result = await api.call(progress(body));
      if (!result.progress) return result;
      await delay(10);
    }
    assert.fail("receipt did not reach a terminal state");
  };
  return api;
}

test("cost receipts • idempotent 202, detached HTTP response, orderly shutdown and restart", async t => {
  const f = await fixture(t);
  const req = { ...input(), factory: "D-A" };
  assert.equal((await f.call("sync", { style: "D" })).error.code, "costing_request_required");
  assert.equal((await f.call("sync", req)).status, 202);
  assert.equal((await f.call("sync", { ...req, style: " d " })).progress.jobId, req.requestId);
  assert.equal((await f.call("sync", { ...req, exchangeRate: "8" })).status, 409);
  assert.equal((await f.call("sync", input())).status, 409);
  assert.equal((await f.call(progress(req), undefined, { cookie: "other" })).status, 404);
  let stopped = false;
  const drain = f.route.drain().then(() => { stopped = true; });
  await delay(10);
  assert.equal(stopped, false);
  f.source.resolve();
  await drain;
  assert.equal((await f.call("sync", input())).error.code, "costing_maintenance");
  f.restart();
  const receipt = await f.call(progress(req));
  assert.ok(receipt.reportId);
  assert.equal((await f.call("sync", req)).reportId, receipt.reportId);
  assert.equal(f.reads, 1);
  const path = "report/" + receipt.reportId;
  assert.equal((await f.call(path, undefined, { receipt: randomUUID() })).status, 404);
  const report = await f.call(path, undefined, { receipt: req.requestId, cookie: "new" });
  assert.equal(report.factory, "D-A");
  assert.equal(report.report.id, receipt.reportId);
  assert.equal(report.report.exchangeRate, "7");
  assert.equal(report.history.length, 1);
  assert.equal((await f.call("history", undefined, { cookie: "other" })).receipts.length, 0);
  const rate = { requestId: randomUUID(), id: receipt.reportId, exchangeRate: "7.0" };
  assert.equal((await f.call("rate", rate)).status, 202);
  assert.equal((await f.wait(rate)).reportId, receipt.reportId);
  const changed = { ...rate, requestId: randomUUID(), exchangeRate: "7.1" };
  await f.call("rate", changed);
  const saved = await f.wait(changed);
  assert.notEqual(saved.reportId, receipt.reportId);
  assert.equal((await f.call("rate", changed)).reportId, saved.reportId);
  assert.equal((await f.call("report/" + saved.reportId)).report.syncedAt, report.report.syncedAt);
  assert.deepEqual((await f.call(path)).report, report.report);
  const stale = { ...rate, requestId: randomUUID() };
  await f.call("rate", stale);
  assert.equal((await f.wait(stale)).status, 422);
  assert.equal((await f.call("history")).history.length, 2);
  assert.equal(f.reads, 1);

  const db = new DatabaseSync(f.file);
  const restored = join(f.home, "backup.sqlite");
  await backup(db, restored);
  db.prepare("UPDATE history SET body = ? WHERE id=?").run(JSON.stringify({ ...report.report, style: "changed" }), receipt.reportId);
  db.close();
  assert.equal((await f.call(path, undefined, { receipt: req.requestId })).error.code, "costing_report_unavailable");
  assert.equal((await f.call("sync", req)).reportId, receipt.reportId);
  const legacy = new Ledger(restored);
  assert.deepEqual(legacy.get(receipt.reportId), report.report);
  legacy.close();
  const copy = new HostedLedger(restored, true);
  assert.deepEqual(copy.verified(copy.find(req.requestId)), report.report);
  assert.equal(copy.find(changed.requestId).reportId, saved.reportId);
  copy.close();
});

test("cost receipts • GET never fences a late POST, explicit resolution does", async t => {
  const f = await fixture(t);
  const req = input();
  const key = { requestId: req.requestId };
  assert.equal((await f.call(progress(req))).status, 404);
  assert.equal((await f.call("resolve", key, { origin: "https://example.invalid" })).status, 403);
  assert.equal((await f.call(progress(req))).status, 404);
  assert.equal((await f.call("resolve", key)).error.code, "costing_failed");
  assert.equal((await f.call("sync", req)).status, 422);
  assert.equal(f.reads, 0);
  const active = input();
  await f.call("sync", active);
  assert.equal((await f.call("resolve", { requestId: active.requestId })).progress.jobId, active.requestId);
  f.revoked = true;
  f.source.resolve();
  await f.route.drain();
  assert.equal((await f.call(progress(active), undefined, { cookie: "new" })).status, 422);
  assert.equal((await f.call("history", undefined, { cookie: "new" })).history.length, 0);
});

test("cost receipts • locked storage before admission, rollback on receipt failure, lost commit acknowledgement", async t => {
  const f = await fixture(t);
  const initial = new Ledger(f.file);
  const old = initial.sync(dualFixture(), "D", "7");
  initial.close();
  const db = new DatabaseSync(f.file);
  t.after(() => db.close());
  db.exec("BEGIN IMMEDIATE");
  assert.equal((await f.call("sync", input())).status, 503);
  assert.equal(f.reads, 0);
  db.exec("ROLLBACK");
  const req = input();
  await f.call("sync", req);
  db.exec(`CREATE TRIGGER no_space BEFORE UPDATE OF status ON cost_tasks
      WHEN NEW.status='saved' BEGIN SELECT RAISE(ABORT,'private storage error'); END`);
  f.source.resolve();
  const failed = await f.wait(req);
  assert.match(failed.error.message, /保存失败/);
  assert.equal((await f.call("history")).history.length, 1);
  assert.deepEqual((await f.call("report/" + old.id)).report, JSON.parse(JSON.stringify(old)));
  db.exec("DROP TRIGGER no_space");
  const original = HostedLedger.prototype.publish;
  t.mock.method(HostedLedger.prototype, "publish", function (...args) {
    original.apply(this, args);
    throw new Error("commit outcome unclear");
  });
  const retry = input();
  await f.call("sync", retry);
  const receipt = await f.wait(retry);
  assert.ok(receipt.reportId);
  assert.equal((await f.call("sync", retry)).reportId, receipt.reportId);
  assert.equal(f.reads, 2);
  assert.equal((await f.call("history")).history.length, 2);
  db.prepare("UPDATE cost_tasks SET ended=0 WHERE status='saved'").run();
  f.restart();
  assert.equal((await f.call(progress(retry))).reportId, receipt.reportId);
});

test("cost receipts • process loss leaves a guarded task, late publication cannot overwrite a terminal state", async t => {
  const f = await fixture(t);
  const req = input();
  const ledger = new HostedLedger(f.file);
  const task = ledger.register(req.requestId, "sync", "digest").task;
  assert.throws(() => ledger.publish({ ...task, owner: randomUUID() }, () => true, () => assert.fail()));
  f.restart();
  assert.equal((await f.call(progress(req))).progress.checking, true);
  assert.equal((await f.call("sync", input())).status, 409);
  ledger.fail(task, "维护中断");
  assert.throws(() => ledger.publish(task, () => true, () => assert.fail()));
  assert.equal(ledger.list().length, 0);
  assert.equal(f.reads, 0);
  ledger.close();
});

test("cost receipts • interrupted schema upgrade, read-only ledger and real SQLITE_FULL", async t => {
  const f = await fixture(t);
  const initial = new Ledger(f.file);
  const original = initial.sync(dualFixture(), "D", "7");
  initial.close();
  // Exit with an uncommitted schema extension on a private file.
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import { DatabaseSync } from "node:sqlite";
    const db = new DatabaseSync(process.argv[1]);
    db.exec("BEGIN IMMEDIATE; CREATE TABLE cost_tasks (partial TEXT)");
    process.exit(0);
  `, f.file]);
  const db = new HostedLedger(f.file);
  t.after(() => db.close());
  const task = db.register(randomUUID(), "sync", "digest").task;
  const readonly = new HostedLedger(f.file, true);
  try {
    assert.throws(() => readonly.fail(task, "no write"), /readonly/i);
    assert.equal(readonly.find(task.id).status, "running");
  } finally { readonly.close(); }
  const count = db.db.prepare("PRAGMA page_count").get().page_count;
  db.db.exec("PRAGMA max_page_count=" + count);
  assert.throws(() => db.publish(task, () => true, () => {
    db.db.exec("INSERT INTO history(id,style,body) VALUES('full','D',hex(zeroblob(1048576)))");
  }), error => error.errcode === 13); // SQLITE_FULL
  assert.equal(db.find(task.id).status, "running");
  assert.equal(db.list().length, 1);
  assert.deepEqual(db.get(original.id), JSON.parse(JSON.stringify(original)));
  assert.equal(db.fail(task, "未保存"), true);
});

test("cost receipts • paired backup SQLite integrity and isolated restore", {
  skip: process.env.COST_TEST_PAIRED !== "1",
}, async t => {
  const f = await fixture(t);
  const ledger = new HostedLedger(f.file);
  const task = ledger.register(randomUUID(), "sync", "test").task;
  const report = ledger.publish(task, () => true, () => ledger.sync(dualFixture(), "D", "7"));
  ledger.close();
  const root = join(f.home, "isolated");
  mkdirSync(join(root, "cost", "history"), { recursive: true });
  const data = join(root, "cost", "history", "ledger.sqlite");
  const source = new DatabaseSync(f.file, { readOnly: true });
  try { await backup(source, data); } finally { source.close(); }
  execFileSync("python3", ["-B", "-c", `
from pathlib import Path
import sys
sys.path.insert(0, 'ops/edge')
import paired
base=Path(sys.argv[1])
dest=base.parent / "restore"
paired.sqlite_check(base)
paired.copy(base, dest, ['cost/history'])
assert paired.files(base, ['cost/history']) == paired.files(dest, ['cost/history'])
paired.sqlite_check(dest)
`, root]);
  const copy = new HostedLedger(join(f.home, "restore", "cost", "history", "ledger.sqlite"), true);
  try {
    assert.deepEqual(copy.verified(copy.find(task.id)), JSON.parse(JSON.stringify(report)));
  } finally { copy.close(); }
});

test("cost locks • independent web processes and rollout share PostgreSQL admission", {
  skip: process.env.COST_TEST_PRIVATE_PG !== "1", timeout: 35000,
}, async t => {
  // Private socket, empty cluster, no inherited PG client settings or production data.
  const root = mkdtempSync(join(tmpdir(), "cost-pg-"));
  const data = join(root, "data"), folder = join(root, "zhixu");
  mkdirSync(folder);
  const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "pipe", env: { PATH: process.env.PATH, LC_ALL: "C" } });
  run("initdb", "-D", data, "-U", "bootstrap", "--no-locale", "--encoding=UTF8", "--auth-local=trust", "--auth-host=reject");
  run("pg_ctl", "-D", data, "-o", "-c listen_addresses='' -k " + root, "-l", join(root, "pg.log"), "-w", "start");
  const cfg = { host: root, user: "bootstrap", database: "postgres", port: 5432, max: 3, connectionTimeoutMillis: 2000 };
  const admin = new pg.Pool(cfg);
  const pool = new pg.Pool({ ...cfg, user: "quote_trial", application_name: "cost_test" });
  t.after(async () => {
    await pool.end();
    await admin.end();
    run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop");
    rmSync(root, { recursive: true, force: true });
  });
  await admin.query("CREATE ROLE quote_trial LOGIN NOSUPERUSER");
  const lock = await execution(pool);
  try {
    await lock.verify();
    await assert.rejects(execution(pool), /正在同步/);
    await assert.rejects(withCostMaintenance(pool, folder, async () => {}, { waitMs: 0 }), /正在同步/);
    assert.equal((await pool.query("select 1")).rowCount, 1);
    await admin.query("select pg_terminate_backend(pid) from pg_stat_activity where application_name='cost_test' and pid in (select pid from pg_locks where locktype='advisory' and granted)");
    await delay(50);
    await assert.rejects(lock.verify());
  } finally { lock.close(); }
  const f = await fixture(t, pool);
  const req = input();
  const both = await Promise.all([f.call("sync", req), f.call("sync", req)]);
  assert.deepEqual(both.map(r => r.status), [202, 202]);
  for (let i = 0; !f.reads && i < 100; i++) await delay(10);
  assert.equal(f.reads, 1);
  await admin.query("select pg_terminate_backend(pid) from pg_locks where locktype='advisory' and granted");
  await delay(50);
  f.source.resolve();
  await f.route.drain();
  assert.equal((await f.call(progress(req))).status, 422);
  assert.equal((await f.call("history")).history.length, 0);
  const file = join(folder, "a".repeat(64) + ".sqlite");
  const ledger = new HostedLedger(file);
  const pending = ledger.register(randomUUID(), "sync", "test").task;
  ledger.close();
  const confirm = { confirmedOrphan: pending.id };
  await assert.rejects(withCostMaintenance(pool, folder, async () => {}, confirm), /正在同步/);
  const db = new DatabaseSync(file);
  db.prepare("UPDATE cost_tasks SET started=?").run(Date.now() - drainWindow - 1000);
  db.close();
  await assert.rejects(withCostMaintenance(pool, folder, async () => {}), /正在同步/);
  await withCostMaintenance(pool, folder, async verify => {
    await assert.rejects(execution(pool), /正在维护/);
    await verify();
  }, confirm);
  const after = new HostedLedger(file, true);
  assert.equal(after.find(pending.id).status, "failed");
  after.close();
  const next = await execution(pool);
  next.close();
});
