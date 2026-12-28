import assert from "node:assert/strict";
import test from "node:test";
import { nextToolbox } from "../toolbox.ts";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("toolbox · default off, per-group grants and fixed destinations on each navigation", async (t) => {
  const f = await startFulfillment(t);
  const who = async (job) => (await f.request(job, "auth/me")).user.id;
  const buyer = await who("buyer"),
    finance = await who("finance");
  assert.equal(nextToolbox({}), undefined);
  assert.equal((await fetch(f.origin + "/api/v1/toolbox")).status, 204);
  const target = "https://assistant.example.invalid";
  const policy = nextToolbox({
    WEAVEOPS_NEXT_TOOLBOX: "1",
    WEAVEOPS_TOOLBOX_UPLOAD_USERS: buyer,
    WEAVEOPS_TOOLBOX_RECONCILE_USERS: finance,
    WEAVEOPS_TOOLBOX_ACTIONS: "upload,plan,review",
    WEAVEOPS_TOOLBOX_ORIGIN: target,
  });
  const origin = await f.serve("enabled", undefined, policy);
  const directory = (job) => f.request(job, "toolbox", undefined, 200, origin);
  const upload = await f.login("buyer", origin),
    billing = await f.login("finance", origin);
  const open = (id, cookie, headers = {}, method = "GET") =>
    fetch(origin + "/api/v1/toolbox/open/" + id, {
      method,
      redirect: "manual",
      headers: { ...(cookie && { cookie }), ...headers },
    });
  assert.deepEqual(await directory("buyer"), {
    userId: buyer,
    entries: [{ id: "upload", state: "available" }],
  });
  assert.deepEqual((await directory("finance")).entries, [
    { id: "plan", state: "available" },
    { id: "review", state: "available" },
  ]);
  assert.deepEqual((await directory("planner")).entries, []);
  assert.equal((await open("upload")).status, 401);
  assert.equal((await open("upload", billing)).status, 403);
  assert.equal((await open("review", upload)).status, 403);
  assert.equal((await open("upload", upload, { purpose: "prefetch" })).status, 403);
  assert.equal((await open("upload", upload, {}, "POST")).status, 405);
  for (const id of ["other", "upload?next=https://example.invalid", "%75pload", "upload/"]) {
    const r = await open(id, upload);
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("location"), null);
  }
  for (const [id, cookie] of [
    ["upload", upload],
    ["plan", billing],
    ["review", billing],
  ]) {
    const r = await open(id, cookie);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), target + "/#" + id);
    assert.equal(r.headers.get("referrer-policy"), "no-referrer");
    assert.match(r.headers.get("cache-control"), /no-store/);
    assert.equal(await r.text(), "");
  }
  policy.enabled.delete("plan");
  assert.equal((await open("plan", billing)).status, 503);
  assert.equal((await open("review", billing)).status, 302);
  for (const origin of [
    undefined,
    "https://127.0.0.1:8443",
    "http://sample.invalid",
    target + "/redirect",
    target + "?redirect",
    target + "#untrusted",
    "https://name@sample.invalid",
  ]) {
    policy.origin = origin;
    assert.equal((await directory("buyer")).entries[0].state, "unconfigured");
    assert.equal((await open("upload", upload)).status, 503);
  }
  policy.origin = target;
  policy.audience.upload.delete(buyer);
  assert.equal((await open("upload", upload)).status, 403);
  assert.deepEqual((await directory("buyer")).entries, []);
  const missingSite = nextToolbox({
    WEAVEOPS_NEXT_TOOLBOX: "1",
    WEAVEOPS_TOOLBOX_SITE: "1",
    WEAVEOPS_TOOLBOX_ORIGIN: target,
    WEAVEOPS_TOOLBOX_UPLOAD_USERS: buyer,
    WEAVEOPS_TOOLBOX_ACTIONS: "upload",
  });
  assert.equal(missingSite.origin, undefined);
  assert.equal(missingSite.site, null);
  const unready = await f.serve("enabled", undefined, missingSite);
  assert.deepEqual((await f.request("buyer", "toolbox", undefined, 200, unready)).entries, [
    { id: "upload", site: true, state: "unconfigured" },
  ]);
  for (const path of ["/api/v1/toolbox/open/upload", "/toolbox/upload"]) {
    const res = await fetch(unready + path, { headers: { cookie: upload }, redirect: "manual" });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("location"), null);
    assert.match(await res.text(), /返回 WeaveOps/);
  }
  await f.pool.query(
    "UPDATE app_sessions SET revoked_at=now() WHERE user_id=(SELECT id FROM app_users WHERE public_id=$1)",
    [finance],
  );
  assert.equal((await open("review", billing)).status, 401);
});
