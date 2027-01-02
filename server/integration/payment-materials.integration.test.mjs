import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { readFile, writeFile, rm } from "node:fs/promises";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { isolatedTools, missing, source } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";

const pp = "PP00000001";

async function setup(t) {
  const f = await startFulfillment(t);
  const actor = (await f.request("finance", "auth/me")).user.id;
  const buyer = (await f.request("buyer", "auth/me")).user.id;
  const accounts = new Set([actor]);
  const tools = await isolatedTools(t, {
    edgeUploadUsers: new Set(), edgeReviewUsers: new Set(), transport: "toolbox-edge-fixture.py",
  });
  const policy = {
    site: createToolSite(source, "public", tools.socket, "intranet-simulation"),
    audience: { upload: new Set(), reconcile: accounts },
    enabled: new Set(["review"]),
  };
  const origin = await f.serve("enabled", { ...(await syntheticEdition(f.pool)), personalAccount: tools.port }, policy);
  const cookie = await f.login("finance", origin);
  const other = await f.login("buyer", origin);
  async function bind(id, username) {
    tools.advance();
    const rec = await tools.port(id, {
      action: "save", username, password: randomUUID(), consent: true,
      revision: (await tools.port(id, {action:"view"})).revision,
    });
    assert.ok(rec.connected);
    return rec.revision;
  }
  const revision = await bind(actor, "sample-one");
  const scenario = join(tools.storage, actor, "offline-scenario");
  const fault = async value => value ? writeFile(scenario, value) : rm(scenario, {force:true});
  const events = () => readFile(join(tools.storage, actor, "offline-events"), "utf8");
  async function request(path, body, status = 200, extra = {}) {
    const res = await fetch(origin + "/api/v1/toolbox/tasks/payment/" + path, {
      method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(35000),
      headers: {
        cookie, origin, "x-zhixu-request": "1", "x-zhixu-current-user": actor,
        "x-tool-revision": revision, "content-type": "application/json", ...extra,
      },
    });
    if (res.headers.get("content-type") === "application/octet-stream") {
      assert.equal(res.status, 200);
      assert.equal(status, 200);
      assert.match(res.headers.get("cache-control"), /no-store/);
      return Buffer.from(await res.arrayBuffer());
    }
    const text = await res.text();
    assert.equal(res.status, status, path + " " + text.slice(0, 480));
    assert.doesNotMatch(text, /example.invalid|test-sample|sample-one|sample-two|uploadFiles|jwtToken|sessionId|filePath/);
    return JSON.parse(text);
  }
  const check = (number = pp, status, extra) => request("check", {pp:number}, status, extra);
  return { actor, buyer, other, accounts, fault, events, bind, request, check, policy, pool:f.pool };
}

function pair(buffer, number) {
  assert.ok(Buffer.isBuffer(buffer));
  let offset = 4 + buffer.readUInt32BE();
  const header = JSON.parse(buffer.subarray(4, offset).toString());
  assert.equal(header.pp, number);
  assert.deepEqual(header.parts.map(p => [p.kind,p.pages]), [["a5",4],["a4",4]]);
  const result = header.parts.map(p => {
    const data = buffer.subarray(offset, offset += p.bytes);
    assert.equal(data.length, p.bytes);
    assert.equal(data.subarray(0, 5).toString(), "%PDF-");
    assert.equal(createHash("sha256").update(data).digest("hex"), p.sha256);
    return data;
  });
  assert.equal(offset, buffer.length);
  return result;
}

test("payment materials · exact PP, actual allocations and two complete independent documents",
  { skip: missing, timeout: 120000 }, async t => {
    const {check, request, events} = await setup(t);
    const result = await check();
    assert.equal(result.complete, true, JSON.stringify(result));
    assert.equal(result.subtotal, "60.00");
    assert.equal(result.invoiceCount, 2);
    assert.equal(result.contractCount, 2);
    assert.deepEqual(result.lines.map(r => [r.source,r.contract,r.numbers,r.paid]), [
      ["101","M0000001",["00001234"],"9.50"],
      ["102","M0000001",["00001234"],"20.50"],
      ["103","F00000002",["00000000000000005678"],"30.00"],
    ]);
    const data = { pp, snapshot: result.snapshot };
    pair(await request("download", data), pp);
    await request("download", data, 409);
    assert.doesNotMatch(await events(), /save|draft|upload|unexpected/);
  });

test("payment materials · strict variable-length identifier, access and account boundaries",
  { skip: missing, timeout: 120000 }, async t => {
    const { actor, buyer, other, accounts, bind, check, request, fault } = await setup(t);
    for (const number of ["PP0000001", "PP000000001", "PP00000000000000000001", "PP7"]) {
      const result = await check(number);
      assert.equal(result.header.pp, number);
      assert.equal(result.complete, true, JSON.stringify(result.issues));
    }
    for (const number of ["", "PP", "pp0123456", "PP１", "PP123x", pp+"\n", pp+","+pp, "PP"+"2".repeat(79), 123])
      await check(number, 400);
    await request("check", { pp, url:"https://example.invalid" }, 400);
    await request("check", { pp, fileId:31 }, 400);
    await check(pp, 409, {"x-zhixu-current-user":buyer});
    await check(pp, 403, {cookie:other, "x-zhixu-current-user":buyer});
    await check(pp, 401, {cookie:""});
    const data = {pp, snapshot:(await check()).snapshot};
    await request("download", data, 409, {"x-zhixu-current-user":buyer});
    await request("download", {...data,pp:pp+"9"}, 409);
    accounts.add(buyer);
    const otherHeaders = {cookie:other, "x-zhixu-current-user":buyer,
      "x-tool-revision":await bind(buyer, "sample-two")};
    data.snapshot = (await check()).snapshot;
    await request("download", data, 409, otherHeaders);
    await check(pp, 422, otherHeaders);
    accounts.delete(actor);
    await request("download", data, 403);
    accounts.add(actor);
    for (const scenario of ["denied", "near", "mixed", "other user", "wrong parent", "wrong template",
      "partial", "duplicate", "fail", "unstable"]) {
      await fault(scenario);
      const result = await check(pp, 422);
      assert.equal(result.snapshot, undefined, scenario);
    }
    await fault("");
    data.snapshot = (await check()).snapshot;
    const revision = await bind(actor, "sample-one");
    await request("download", data, 409, {"x-tool-revision":revision});
    await check(pp, 409);
    await fault("expired");
    await check(pp, 409, {"x-tool-revision":revision});
  });

test("payment materials · show each missing original and refuse incomplete or changed evidence",
  { skip: missing, timeout: 120000 }, async t => {
    const { fault, check, request, events } = await setup(t);
    for (const [scenario, reason] of [
      ["missing", /实际附件为空/], ["no number", /尚无实际增值税发票号/],
      ["lost link", /缺少报关发票号或项号/], ["wrong contract", /合同主单/],
      ["bad payment", /付款金额缺失/], ["bad allocation", /分配金额/],
      ["ambiguous", /无法确定逐行分配/], ["draft", /审批完成/],
      ["swapped", /实票原件不可读/], ["corrupt", /实票原件不可读/],
      ["wrong number", /表单或附件/], ["wrong quantity", /票面数量/],
      ["foreign form link", /表单或附件/], ["foreign form pp", /表单或附件/],
      ["other printed contract", /付款申请单/], ["other page", /付款申请单/], ["version", /同一票号存在不同版本/],
      ["foreign", /合同原件无法读取/], ["empty", /合同原件无法读取/],
      ["conflicting scan", /同名合同附件存在不同版本/], ["foreign allocation", /表单或附件/],
      ["direct conflict", /随单原件/], ["bad name", /合同主单/], ["wrong size", /合同原件无法读取/],
      ["untrusted path", /表单或附件/], ["other file", /合同主单/],
    ]) {
      await fault(scenario);
      const result = await check();
      assert.equal(result.complete, false, scenario);
      assert.equal(result.snapshot, undefined, scenario);
      assert.match(JSON.stringify(result.issues), reason, scenario + " " + JSON.stringify(result.issues));
      if (scenario === "missing") {
        assert.deepEqual(result.issues.find(i => i.ref === "M0000001").lines,[1,2]);
        assert.deepEqual(result.issues.find(i => i.reason.includes("开票表单无实际附件")).lines,[2]);
        for (const n of [1,2,3])
          assert.ok(result.issues.some(i => ["declaration","invoice"].includes(i.kind) && i.lines.includes(n)));
      }
    }
    for (const scenario of ["duplicate scan", "direct copy", "large"]) {
      await fault(scenario);
      const ready = await check();
      pair(await request("download", {pp, snapshot:ready.snapshot}), pp);
    }
    for (const scenario of ["redistributed", "changed form", "replaced", "missing", "fail"]) {
      await fault("");
      const data = {pp, snapshot:(await check()).snapshot};
      await fault(scenario);
      await request("download", data, scenario === "fail" ? 422 : 409);
      await request("download", data, 409);
    }
    assert.doesNotMatch(await events(), /save|draft|upload|unexpected/);
  });

test("payment materials · revoke or rotate an employee grant before releasing check or download",
  { skip: missing, timeout: 60000 }, async t => {
    const {pool, policy, actor, accounts, check, request, fault, events} = await setup(t);
    accounts.clear();
    policy.managedGrants = { enabled:{ upload:true, review:true }, legacy:{ upload:new Set(), review:new Set() } };
    await pool.query(`INSERT INTO toolbox_user_grants(user_id,manual_upload,review_draft)
      SELECT id,false,true FROM app_users WHERE public_id=$1`, [actor]);
    const grant = value => pool.query(`UPDATE toolbox_user_grants SET review_draft=$2, revision=gen_random_uuid()
      WHERE user_id=(SELECT id FROM app_users WHERE public_id=$1)`, [actor, value]);
    const first = await check();
    assert.ok(first.complete);
    await grant(false);
    await grant(true);
    await request("download", { pp, snapshot:first.snapshot }, 409);
    for (const operation of ["check", "download"]) {
      const data = operation === "download" ? {pp, snapshot:(await check()).snapshot} : {pp};
      const before = await events();
      await fault("hold");
      const inFlight = request(operation, data, 409);
      for (let n = 0; n < 80 && await events() === before; n++) await delay(40);
      assert.notEqual(await events(), before);
      await grant(false);
      await fault("");
      const result = await inFlight;
      assert.equal(result.header, undefined);
      assert.equal(result.snapshot, undefined);
      await check(pp, 403);
      await grant(true);
    }
  });
