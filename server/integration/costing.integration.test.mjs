import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createCosting } from "../cost/routes.ts";
import { createApp } from "../app.ts";
import { CostError } from "../cost/model.ts";
import { dualFixture } from "../../tests/fixtures/cost-dual.mjs";

const access = ["costing.calculate", "commercial.labor.view", "order.view"];

test("costing • authorize on entry and publication, isolate accounts and release the reader on failure", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "costing-"));
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers();
  let reads = 0;
  const identityAuthority = { mode: "session", resolve: async () => actor };
  let actor = null;
  const costing = createCosting(home, async (style, notify) => {
    reads++;
    assert.equal(style, "D");
    if (reads === 1) {
      notify({ done: 1, total: 4 });
      entered.resolve();
      await release.promise;
    }
    if (reads === 2) throw new CostError("不完整");
    return dualFixture();
  });
  const server = createServer(
    createApp({
      pool: {},
      identityAuthority,
      costing,
      allowedOrigins: ["http://localhost"],
    }),
  );
  t.after(async () => {
    release.resolve();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await rm(home, { force: true, recursive: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const call = async (path, body, user = "a", origin = "http://localhost") =>
    fetch(
      "http://127.0.0.1:" + server.address().port + "/api/v1/costing/" + path,
      {
        headers: {
          "x-zhixu-request": "1",
          "x-costing-user": user,
          origin,
          "content-type": "application/json",
        },
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      },
    );
  const params = { style: " d ", exchangeRate: "6.5" };
  const sync = () => call("sync", params);
  const history = async (user) =>
    (await (await call("history", undefined, user)).json()).history;
  assert.equal((await sync()).status, 401);
  actor = { userId: "a", permissions: access };
  identityAuthority.mode = "local-single-user";
  assert.equal((await sync()).status, 401);
  identityAuthority.mode = "session";
  for (const key of access) {
    actor.permissions = access.filter((k) => k !== key);
    assert.equal((await sync()).status, 403);
  }
  actor.permissions = access;
  assert.equal((await call("history", undefined, "b")).status, 403);
  assert.equal(
    (await call("sync", params, "a", "https://other.invalid")).status,
    403,
  );
  for (const fields of [
    { style: "$" },
    { exchangeRate: "0" },
    { reader: "other" },
  ])
    assert.equal((await call("sync", { ...params, ...fields })).status, 422);
  assert.equal(reads, 0);
  const pending = sync();
  await entered.promise;
  assert.equal((await sync()).status, 409);
  assert.deepEqual((await (await call("progress")).json()).progress, {
    done: 1,
    total: 4,
  });
  actor.userId = "b";
  assert.equal(
    (await (await call("progress", undefined, "b")).json()).progress,
    null,
  );
  actor.userId = "a";
  actor.permissions = [];
  release.resolve();
  assert.equal((await pending).status, 403);
  actor.permissions = access;
  assert.deepEqual(await history(), []);
  assert.equal((await sync()).status, 422);
  assert.deepEqual(await history(), []);
  const result = await sync();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const { report, progress } = await result.json();
  assert.equal(progress, null);
  assert.equal(report.exchangeRate, "6.5");
  assert.equal(report.contracts.length, 4);
  const { id } = report;
  const review = await call("report/" + id);
  assert.deepEqual((await review.json()).report, report);
  const sheet = await call("export/" + id);
  assert.equal(sheet.status, 200);
  assert.match(sheet.headers.get("content-type"), /spreadsheetml/);
  const change = { id, exchangeRate: "7" };
  actor.userId = "b";
  assert.deepEqual(await history("b"), []);
  for (const path of ["report/", "export/"])
    assert.equal((await call(path + id, undefined, "b")).status, 422);
  assert.equal((await call("rate", change, "b")).status, 422);
  actor.userId = "a";
  assert.equal((await call("rate", change)).status, 200);
  assert.equal((await call("rate", change)).status, 422);
  assert.equal((await history()).length, 2);
  assert.equal(reads, 3);
});

test("hosted costing • isolated receipts, session recheck, retry and factory query recovery", { timeout: 15_000 }, async t => {
  const home = await mkdtemp(join(tmpdir(), "cost-hosted-"));
  let source = Promise.withResolvers();
  const sessions = new Map([["original", "a"], ["second", "a"], ["other", "b"]]);
  const server = createServer(createApp({
    pool: {},
    allowedOrigins: ["http://localhost"],
    identityAuthority: {
      mode: "session",
      async resolve(request) {
        const userId = sessions.get(request.headers.cookie);
        return userId ? { userId, permissions: access } : null;
      },
    },
    costing: createCosting(home, async (style, notify) => {
      assert.equal(style, "D-A");
      notify({ done: 1, total: 4 });
      return await source.promise;
    }, true),
  }));
  t.after(async () => {
    source.resolve(dualFixture());
    server.closeAllConnections();
    await new Promise(done => server.close(done));
    await rm(home, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const call = (path, cookie = "second", actor = sessions.get(cookie)) =>
    fetch("http://127.0.0.1:" + server.address().port + "/api/v1/costing/" + path, {
      headers: {
        cookie,
        "x-zhixu-request": "1",
        "x-costing-user": actor,
        "content-type": "application/json",
        origin: "http://localhost",
      },
      ...(path === "sync" ? { method: "POST", body: JSON.stringify({ style: " d-a ", exchangeRate: "6.5" }) } : {}),
    });
  async function start(cookie) {
    source = Promise.withResolvers();
    const response = await call("sync", cookie);
    assert.equal(response.status, 202);
    const { progress } = await response.json();
    assert.equal(progress.query, "D-A");
    assert.deepEqual((await (await call("history")).json()).progress, progress);
    return "progress/" + progress.jobId;
  }
  const inactive = await start("original");
  assert.equal((await call("sync")).status, 409);
  assert.equal((await call(inactive, "other")).status, 404);
  assert.equal((await call(inactive, "other", "a")).status, 403);
  assert.equal((await (await call(inactive)).json()).progress.done, 1);
  sessions.delete("original");
  source.resolve(dualFixture());
  assert.equal((await call(inactive)).status, 422);
  assert.deepEqual((await (await call("history")).json()).history, []);

  const failed = await start();
  source.reject(new Error("private failure"));
  const failure = await call(failed);
  assert.equal(failure.status, 422);
  assert.doesNotMatch(await failure.text(), /private failure/);
  const success = await start();
  source.resolve(dualFixture());
  const receipt = await (await call(success)).json();
  assert.equal(receipt.progress, null);
  const { report } = await (await call("report/" + receipt.reportId)).json();
  assert.equal(report.exchangeRate, "6.5");
  assert.equal((await call(success, "other")).status, 404);
  const retry = await start();
  source.reject(new CostError("只读连接超时"));
  assert.equal((await (await call(retry)).json()).error.message, "只读连接超时");
  assert.deepEqual(await (await call(success)).json(), receipt);
  assert.equal((await (await call("history")).json()).history.length, 1);
});
