import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Accounts, Vault, type Owner } from "../personal-ainuoke/accounts.js";
import { accountServer } from "../personal-ainuoke/daemon.js";
import { accountPort } from "../personal-ainuoke/route.js";
import {
  parseChange,
  type AccountView,
  type AccountResponse,
} from "../personal-ainuoke/contract.js";

function ok(v: AccountResponse): AccountView {
  assert.ok(!("error" in v));
  return v;
}
async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "wo-account-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(dir, randomBytes(32));
  await vault.checkKey();
  const a = randomUUID(),
    b = randomUUID(),
    active = new Set<string>(),
    calls: string[] = [];
  let now = 10000000000;
  const owner: Owner = {
    async status(id) {
      return active.has(id) ? "connected" : "idle";
    },
    async drop(id) {
      active.delete(id);
    },
    async login(id, user, password) {
      calls.push(id);
      active.delete(id);
      if (password === "fail") return "rejected";
      active.add(id);
      return "connected";
    },
  };
  const newService = () => new Accounts(vault, owner, () => now);
  const service = newService();
  const view = async (id = a) => ok(await service.run(id, { action: "view" }));
  const save = async (id = a, password = "sample-only") =>
    service.run(id, {
      action: "save",
      username: "demo-user",
      password,
      consent: true,
      revision: (await view(id)).revision,
    });
  return {
    dir,
    vault,
    a,
    b,
    owner,
    service,
    newService,
    view,
    save,
    calls,
    active,
    advance: (ms = 9000) => (now += ms),
  };
}

test("only verified records are stored and bound to the actor, site and key", async (t) => {
  const f = await setup(t);
  const saved = ok(await f.save());
  assert.equal(saved.account, "d••••r");
  assert.equal(saved.connected, true);
  assert.equal((await f.view(f.b)).state, "empty");
  assert.deepEqual(
    await f.service.run(f.b, { action: "forget", revision: saved.revision }),
    { error: "conflict" },
  );
  const file = join(
    f.dir,
    (await readdir(f.dir)).find((s) => s.endsWith(".enc"))!,
  );
  const data = await readFile(file);
  assert.ok(!data.includes("sample-only") && !data.includes("demo-user"));
  await assert.rejects(new Vault(f.dir, randomBytes(32)).checkKey());
  await f.save(f.b);
  const other = join(
    f.dir,
    (await readdir(f.dir)).find(
      (s) => s.endsWith(".enc") && join(f.dir, s) !== file,
    )!,
  );
  await writeFile(other, data);
  assert.deepEqual(await f.service.run(f.b, { action: "auto" }), {
    error: "unavailable",
  });
  assert.equal(f.calls.length, 2);
});
test(
  "a toolbox opened while auto login is pending sees only its own final status",
  { timeout: 12000 },
  async (t) => {
    const f = await setup(t);
    const saved = ok(await f.save());
    f.active.clear();
    f.advance();
    let ready!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const login = f.owner.login;
    f.owner.login = async (...args) => {
      ready();
      await pending;
      return login(...args);
    };
    const auto = f.service.run(f.a, { action: "auto" });
    await started;
    const status = () => f.service.run(f.a, { action: "view" });
    const views = [status(), status()];
    try {
      assert.equal((await f.view(f.b)).state, "empty");
      const edit = await f.service.run(f.a, {
        action: "pause",
        revision: saved.revision,
      });
      assert.deepEqual(edit, { error: "busy" });
    } finally {
      release();
    }
    const connected = ok(await auto);
    assert.ok(connected.connected);
    assert.notEqual(connected.revision, saved.revision);
    for (const result of await Promise.all(views))
      assert.deepEqual(result, connected);
    assert.equal(f.calls.length, 2);
    assert.ok(!JSON.stringify(await status()).includes("sample-only"));
    const pause = f.service.run(f.a, {
      action: "pause",
      revision: connected.revision,
    });
    assert.deepEqual(await status(), { error: "busy" });
    await pause;
    assert.equal((await f.view()).state, "paused");
  },
);
test("valid after eight hours, one login on expiry, rejection blocks across restart", async (t) => {
  const f = await setup(t);
  await f.save();
  f.advance(86400000);
  const auto = () => f.service.run(f.a, { action: "auto" });
  await auto();
  assert.equal(f.calls.length, 1);
  f.active.clear();
  await Promise.all([auto(), auto(), auto()]);
  assert.equal(f.calls.length, 2);
  f.advance();
  const failed = ok(await f.save(f.a, "fail"));
  assert.equal(failed.state, "blocked");
  assert.equal(failed.problem, "rejected");
  assert.equal((await f.vault.load(f.a)).profile?.password, "sample-only");
  const s = f.newService();
  f.advance();
  await s.run(f.a, { action: "auto" });
  assert.equal(f.calls.length, 3);
  const resumed = ok(
    await s.run(f.a, { action: "resume", revision: failed.revision }),
  );
  assert.equal(resumed.connected, true);
  const paused = ok(
    await s.run(f.a, { action: "pause", revision: resumed.revision }),
  );
  assert.equal(paused.state, "paused");
  assert.equal(f.active.size, 0);
  assert.deepEqual(
    await s.run(f.a, { action: "resume", revision: resumed.revision }),
    { error: "conflict" },
  );
  await s.run(f.a, { action: "forget", revision: paused.revision });
  assert.equal((await f.vault.load(f.a)).profile, null);
  assert.equal(
    ok(await f.newService().run(f.a, { action: "auto" })).state,
    "empty",
  );
  assert.equal(f.calls.length, 4);
});
test("bad first password is never kept, throttle survives a restart", async (t) => {
  const f = await setup(t);
  const failed = ok(await f.save(f.a, "fail"));
  assert.equal(failed.state, "empty");
  assert.equal((await f.vault.load(f.a)).profile, null);
  assert.deepEqual(
    await f
      .newService()
      .run(f.a, {
        action: "save",
        revision: failed.revision,
        username: "demo-user",
        password: "sample",
        consent: true,
      }),
    { error: "limit" },
  );
  assert.equal(f.calls.length, 1);
});
test("reject attempted impersonation, target selection, wrong confirmation and token requests", () => {
  const cmd = {
    action: "save",
    revision: "a".repeat(64),
    username: "demo",
    password: "demo",
    consent: true,
  };
  assert.ok(parseChange(cmd));
  for (const extra of [
    { consent: false },
    { userId: randomUUID() },
    { origin: "somewhere" },
    { action: "auto" },
    { action: "token" },
    { username: " " },
    { password: "" },
  ])
    assert.equal(parseChange({ ...cmd, ...extra }), null);
});
test("private socket returns only a masked view and closed status codes", async (t) => {
  const f = await setup(t);
  const path = join(f.dir, "sock");
  const server = accountServer((id, c) => f.service.run(id, c));
  await new Promise<void>((done) => server.listen(path, done));
  t.after(() => server.close());
  const call = accountPort(path);
  const empty = ok(await call(f.a, { action: "view" }));
  const view = ok(
    await call(f.a, {
      action: "save",
      revision: empty.revision,
      username: "demo-user",
      password: "sample-only",
      consent: true,
    }),
  );
  assert.equal(view.connected, true);
  assert.doesNotMatch(
    JSON.stringify(view),
    /demo-user|sample-only|password|token|sessionId/i,
  );
  assert.equal(ok(await call(f.b, { action: "view" })).state, "empty");
  assert.deepEqual(await call("../other", { action: "view" }), {
    error: "unavailable",
  });
});

test("restart restores only active opt-ins once, never renews on a timer or reuses a confirmation", async t => {
  const { recoveryQueue } = await import("../personal-ainuoke/recovery.js");
  const f = await setup(t);
  const first = ok(await f.save());
  const other = ok(await f.save(f.b));
  await f.service.run(f.b, { action: "pause", revision: other.revision });
  f.active.clear();
  f.advance();
  const service = f.newService();
  const users = [f.a, f.b, randomUUID()];
  let reader: string | null = null;
  let scans = 0;
  const queue = recoveryQueue(async () => reader, async id => {
    if (!id) scans++;
    return users.filter(actor => !id || actor === id);
  }, (id, c) => service.run(id, c));
  await queue.tick();
  assert.equal(scans, 0);
  reader = randomUUID();
  await Promise.all([queue.tick(), queue.tick(), queue.tick()]);
  const result = ok(await service.run(f.a, { action: "view" }));
  assert.notEqual(result.revision, first.revision);
  assert.equal(result.connected, true);
  assert.deepEqual(f.calls, [f.a, f.b, f.a]);
  assert.deepEqual(await service.run(f.a, { action: "connect", revision: first.revision }), { error: "conflict" });
  reader = null;
  await queue.tick();
  reader = randomUUID();
  await queue.tick();
  assert.equal(scans, 2);
  assert.equal(f.calls.length, 3); // valid connection reused
  f.advance();
  f.active.clear();
  await queue.tick();
  assert.equal(scans, 2);
  assert.equal(ok(await service.run(f.a, { action: "view" })).connected, false);
  const demand = () => service.run(f.a, { action: "connect", revision: result.revision });
  const all = await Promise.all([demand(), demand(), service.run(f.a, { action: "auto" })]);
  for (const view of all) assert.deepEqual(view, all[0]);
  assert.ok(ok(all[0]).connected);
  assert.equal(f.calls.length, 4);
  queue.stop();
  reader = randomUUID();
  await queue.tick();
  assert.equal(scans, 2);
});

test("recovery rechecks logout, throttles before dispatch and never retries ambiguous attempts", async t => {
  const { recoveryQueue, guardRecovery } = await import("../personal-ainuoke/recovery.js");
  const f = await setup(t);
  const saved = ok(await f.save());
  f.active.clear();
  let now = 0, boot = "service-A", allowed = true, available = true;
  const ready = async () => available ? boot : null;
  const service = f.newService();
  const run = guardRecovery((id, cmd) => service.run(id, cmd), ready, async () => allowed);
  const queue = recoveryQueue(ready, async id => allowed || !id ? [f.a] : [], run, () => now);
  await queue.tick();
  assert.equal(f.calls.length, 1); // within 8s, even across service restart
  now += 61000;
  f.advance(now);
  allowed = false;
  await queue.tick();
  assert.deepEqual(await run(f.a, { action: "auto" }), { error: "unavailable" });
  allowed = true;
  available = false;
  assert.deepEqual(await run(f.a, { action: "connect", revision: saved.revision }), { error: "unavailable" });
  assert.equal(f.calls.length, 1);
  available = true;
  await queue.tick();
  assert.equal(f.calls.length, 1);
  boot = "service-B";
  f.owner.login = async id => { f.calls.push(id); throw Error("unknown result"); };
  await queue.tick();
  now += 61000;
  f.advance(now);
  await queue.tick();
  boot = "service-C";
  await queue.tick();
  assert.equal(f.calls.length, 2);
  assert.equal(ok(await run(f.a, { action: "view" })).state, "blocked");
});

test("the edge-only account client never silently uses a local daemon", async t => {
  const f = await setup(t);
  const saved = ok(await f.save());
  f.advance();
  f.active.clear();
  for (const edge of [false, true]) {
    const path = join(f.dir, edge ? "edge" : "local");
    const server = accountServer((id, c) => f.service.run(id, c), undefined, edge);
    await new Promise<void>(done => server.listen(path, done));
    t.after(() => server.close());
    const run = accountPort(path, true);
    assert.equal(ok(await run(f.a, { action: "view" })).connected, false);
    if (!edge) {
      assert.deepEqual(await run(f.a, { action: "auto" }), { error: "unavailable" });
      assert.deepEqual(await run(f.a, { action: "connect", revision: saved.revision }), { error: "unavailable" });
      assert.equal(f.calls.length, 1);
    } else {
      assert.equal(ok(await run(f.a, { action: "auto" })).connected, true);
      assert.equal(f.calls.length, 2);
    }
  }
});

test("private restart marker requires a recent available personal reader, never a public success", async () => {
  const { receive, relay } = await import("../edge/relay.js");
  const { setTimeout: sleep } = await import("node:timers/promises");
  const { recoveryMarker } = await import("../edge/continuity.js");
  const now = Date.now(), recovery = randomUUID(), boot = randomUUID();
  const record = { binding: "one", now, personal: true, recovery, status: "offline", times: [null, null, null] };
  assert.equal(recoveryMarker(record, "one", now), recovery);
  assert.equal(recoveryMarker(record, "one", now + 500, now + 1), null);
  for (const overrides of [{ personal: false }, { recovery: null }, { recovery: "invalid" },
    { status: "paused" }, { now: now - 15000 }, { now: now + 1 }]) {
    assert.equal(recoveryMarker({ ...record, ...overrides }, "one", now), null);
  }
  assert.throws(() => recoveryMarker(record, "two", now));
  const r = relay("personal", async () => {});
  assert.equal(r.available(), false);
  await receive(async (path, body) => {
    assert.equal(path, "/poll");
    assert.deepEqual(body, { wait: 1000, boot });
    const pending = r.poll(1000);
    await sleep(5);
    assert.equal(r.available(), true);
    r.cancel();
    return { job: await pending, keep: [] };
  }, "personal", 1000, async () => {}, async () => assert.fail(), async () => {}, boot);
  assert.equal(r.available(), false);
});

test("recovery cannot exceed five attempts per account or ten per process", async t => {
  const f = await setup(t);
  await f.save();
  for (let n = 1; n < 5; n++) {
    f.advance();
    f.active.clear();
    assert.ok(ok(await f.service.run(f.a, { action: "auto" })).connected);
  }
  f.active.clear();
  f.advance();
  assert.deepEqual(await f.newService().run(f.a, { action: "auto" }), { error: "limit" });
  for (let n = 0; n < 5; n++) assert.ok(ok(await f.save(randomUUID())).connected);
  assert.deepEqual(await f.save(f.b), { error: "limit" });
  assert.equal(f.calls.length, 10);
  f.advance(600_001);
  assert.ok(ok(await f.service.run(f.a, { action: "auto" })).connected);
});

test("busy before dispatch retains consent, rate charges and explicit pauses", async t => {
  const f = await setup(t);
  await f.save();
  f.active.clear();
  f.advance();
  f.owner.login = async () => "busy";
  assert.deepEqual(await f.service.run(f.a, { action: "auto" }), { error: "busy" });
  assert.equal((await f.view()).state, "enabled");
  assert.deepEqual(await f.service.run(f.a, { action: "auto" }), { error: "limit" });
  const paused = ok(await f.service.run(f.a, { action: "pause", revision: (await f.view()).revision }));
  f.advance();
  assert.deepEqual(await f.service.run(f.a, { action: "resume", revision: paused.revision }), { error: "busy" });
  assert.equal((await f.view()).state, "paused");
});
