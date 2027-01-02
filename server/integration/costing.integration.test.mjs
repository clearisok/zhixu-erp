import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createCosting } from "../cost/routes.ts";
import { resolveCostLookup, searchCosts } from "../cost/search.ts";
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
  const search = async (q, who) =>
    (await (await call("search?q=" + encodeURIComponent(q), undefined, who)).json()).matches;
  assert.deepEqual(await search(" d ／ａ "), [
    { style: "D", factory: "D-A", factories: 3, quantity: 30 },
  ]);
  assert.equal((await search("D"))[0].quantity, 40);
  actor.userId = "b";
  assert.deepEqual(await search("D", "b"), []);
  assert.equal(reads, 3);
});

test("costing search • rank exact, prefix and infix without merging distinct business keys", () => {
  const directory = [
    { style: "XZAB", factory: "W-2", quantity: "15" },
    { style: "AB-3", factory: "W-1", quantity: null },
    { style: "A/B", factory: "A/B-1(12)", quantity: 4 },
    { style: "A/B", factory: "A/B-1(12)", quantity: "5" },
    { style: "AB", factory: "W-1", quantity: "3" },
  ];
  assert.deepEqual(searchCosts("ＡＢ", directory, [
    { style: "a/b", factory: "stale", quantity: 900 },
  ]), [
    { style: "AB", factories: 1, quantity: 3 },
    { style: "A/B", factories: 1, quantity: 9 },
    { style: "AB-3", factories: 1 },
    { style: "A/B", factory: "A/B-1(12)", factories: 1, quantity: 9 },
    { style: "XZAB", factories: 1, quantity: 15 },
  ]);
  assert.deepEqual(searchCosts(" a－b /1 ", directory, []), [
    { style: "A/B", factory: "A/B-1(12)", factories: 1, quantity: 9 },
  ]);
  assert.equal(searchCosts("w1", directory, []).length, 2);
  assert.deepEqual(searchCosts("---", directory, []), []);
  assert.equal(searchCosts("X", Array.from({length: 80}, (_, i) =>
    ({style: "X" + i, factory: "Y" + i})), []).length, 20);
  assert.throws(() => resolveCostLookup("X", [
    {style: "X", factory: "Y"}, {style: "Y", factory: "X"},
  ]), /无法唯一/);
});

test("costing search • admin-only, directory-first, no reader or history writes, exact group selection", async t => {
  const home = await mkdtemp(join(tmpdir(), "cost-search-"));
  let permissions = [];
  let reads = 0;
  let searches = 0;
  let revokeDuringSearch = false;
  const catalog = [
    { style: "D", factory: "D-A", quantity: 31, customer: "private" },
    { style: "D", factory: "D-3", quantity: 6 },
    { style: "D", factory: "D-4", quantity: 4 },
    { style: "X", factory: "D", quantity: 21 },
  ];
  const server = createServer(createApp({
    pool: {},
    allowedOrigins: ["http://localhost"],
    identityAuthority: {
      mode: "session",
      resolve: async () => permissions && { userId: "admin", permissions },
    },
    costing: createCosting(home, async style => {
      reads++;
      if (style === "T\\123")
        return JSON.parse(JSON.stringify(dualFixture()), (_, v) => v === "D" ? style : v);
      // The business key D also identifies another factory. D-A points
      // only to D, and the upstream still returns all its contracts.
      assert.equal(style, "D-A");
      return dualFixture();
    }, false, async () => {
      searches++;
      if (revokeDuringSearch) permissions = [];
      return catalog;
    }),
  }));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
    await rm(home, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const call = (path, body) => fetch(
    "http://127.0.0.1:" + server.address().port + "/api/v1/costing/" + path, {
      headers: {
        "x-costing-user": "admin",
        "x-zhixu-request": "1",
        origin: "http://localhost",
        "content-type": "application/json",
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
  const search = () => call("search?q=D");
  assert.equal((await search()).status, 403);
  permissions = null;
  assert.equal((await search()).status, 401);
  permissions = access;
  for (const suffix of ["q=a&q=b", "q=a&owner=b", "q=" + "x".repeat(101)])
    assert.equal((await call("search?" + suffix)).status, 400);
  assert.equal(searches, 0);
  const result = await search();
  assert.equal(result.headers.get("cache-control"), "no-store");
  const { matches } = await result.json();
  assert.deepEqual(matches[0], { style: "D", factories: 3, quantity: 41 });
  assert.doesNotMatch(JSON.stringify(matches), /private/);
  assert.equal(reads, 0);
  assert.deepEqual(await readdir(join(home, "zhixu")), []);
  revokeDuringSearch = true;
  assert.equal((await search()).status, 403);
  revokeDuringSearch = false;
  permissions = access;
  const sync = factory => call("sync", {style: "D", factory, exchangeRate: "6.5"});
  assert.equal((await sync("D-9")).status, 422);
  assert.equal((await (await call("history")).json()).history.length, 0);
  const { report } = await (await sync("D-3")).json();
  assert.equal(report.style, "D");
  assert.equal(report.contracts.length, 4);
  assert.deepEqual((await (await search()).json()).matches, matches);
  assert.equal(reads, 2);

  // A business code may use a backslash even if the factory does not.
  catalog.push(
    { style: "T/123", factory: "T/123-A", quantity: 10 },
    { style: "T\\123", factory: "D-A", quantity: 30 },
    { style: "T123", factory: "T123-B", quantity: 20 },
  );
  const hits = await (await call("search?q=t%5C123")).json();
  assert.equal(hits.matches[0].style, "T\\123");
  assert.equal(hits.matches[0].quantity, 30);
  const direct = await call("sync", {style: "t\\123", exchangeRate: "6.5"});
  assert.equal(direct.status, 200);
  const saved = await direct.json();
  assert.equal(saved.report.style, "T\\123");
  assert.equal(saved.report.contracts.length, 4);
  assert.equal((await call("sync", {style: "T\\123", factory: "T/123-A"})).status, 422);
  assert.equal((await (await call("history")).json()).history.length, 2);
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
  const call = (path, cookie = "second", actor = sessions.get(cookie), factory) =>
    fetch("http://127.0.0.1:" + server.address().port + "/api/v1/costing/" + path, {
      headers: {
        cookie,
        "x-zhixu-request": "1",
        "x-costing-user": actor,
        "content-type": "application/json",
        origin: "http://localhost",
      },
      ...(path === "sync" ? { method: "POST", body: JSON.stringify({ requestId: crypto.randomUUID(), style: " d-a ", factory, exchangeRate: "6.5" }) } : {}),
    });
  async function start(cookie, factory) {
    source = Promise.withResolvers();
    const response = await call("sync", cookie, undefined, factory);
    assert.equal(response.status, 202);
    const { progress } = await response.json();
    assert.equal(progress.query, "D-A");
    assert.equal(progress.factory, factory);
    // The 202 acknowledges admission. Progress may advance before the next GET.
    assert.deepEqual((await (await call("history")).json()).progress,
      { ...progress, done: 1, total: 4 });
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

  // A factory and business style can share an identical spelling.
  const failed = await start("second", "D-A");
  assert.equal((await (await call(failed)).json()).progress.factory, "D-A");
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
