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
