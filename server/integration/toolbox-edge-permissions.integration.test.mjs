import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { join } from "node:path";
import test from "node:test";
import { sendJson } from "../http/responses.ts";
import { edgeToolUsers, toolOperation } from "../personal-ainuoke/tool-port.ts";
import { PersonalTools } from "../personal-ainuoke/tools.ts";
import { nextToolbox } from "../toolbox.ts";
import { createToolSite } from "../toolbox-site.ts";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { isolatedTools, missing, source, writeExamples } from "./toolbox-personal-fixture.mjs";

const batch = "batches/" + "d".repeat(32);
const submit = batch + "/submit";
const draft = "review/draft";
const uploadHeader = { "x-tool-upload": "1" };
const reviewHeader = { "x-tool-review": "1" };
const env = (upload, review) => ({
  WEAVEOPS_NEXT_TOOLBOX: "1",
  WEAVEOPS_EDGE_ONLY: "1",
  WEAVEOPS_TOOLBOX_WRITES: "0",
  WEAVEOPS_TOOLBOX_ACTIONS: "upload,review,plan",
  WEAVEOPS_TOOLBOX_UPLOAD_USERS: upload + "," + review,
  WEAVEOPS_TOOLBOX_RECONCILE_USERS: upload + "," + review,
  WEAVEOPS_EDGE_UPLOADS: "1",
  WEAVEOPS_EDGE_REVIEW_DRAFTS: "1",
  WEAVEOPS_EDGE_UPLOAD_USERS: upload,
  WEAVEOPS_EDGE_REVIEW_USERS: review,
});

test("edge upload and review require independent grants and never enable plan or legacy writes", () => {
  const a = randomUUID(), b = randomUUID();
  const config = env(a, b);
  const site = { intranet: true, writes: false };
  const policy = nextToolbox(config, site);
  assert.deepEqual([...policy.edgeUploadUsers], [a]);
  assert.deepEqual([...policy.edgeReviewUsers], [b]);
  assert.equal(policy.planDraftUsers, undefined);
  assert.equal(policy.allPlanUsers, undefined);
  const withPP = nextToolbox({ ...config, WEAVEOPS_PLAN_DRAFTS: "1" }, site);
  assert.equal(withPP.allPlanUsers, true);
  assert.deepEqual([...withPP.edgeUploadUsers], [a]);
  assert.deepEqual([...withPP.edgeReviewUsers], [b]);
  assert.equal(withPP.edgeAutoUploadUsers.size, 0);
  assert.equal(policy.edgeAutoUploadUsers.size, 0);
  assert.deepEqual(edgeToolUsers({ ...config, WEAVEOPS_EDGE_ONLY: "0" }), {});
  assert.deepEqual(edgeToolUsers({ ...config, WEAVEOPS_TOOLBOX_WRITES: "1" }), {});
  assert.deepEqual(edgeToolUsers({ ...config, WEAVEOPS_TOOLBOX_WRITES: undefined }), {});
  assert.equal(edgeToolUsers({ ...config, WEAVEOPS_EDGE_UPLOADS: "0" }).edgeUploadUsers, undefined);
  assert.equal(edgeToolUsers({ ...config, WEAVEOPS_EDGE_REVIEW_DRAFTS: "true" }).edgeReviewUsers, undefined);
  assert.equal(edgeToolUsers({ ...config, WEAVEOPS_EDGE_UPLOAD_USERS: "*" }).edgeUploadUsers.size, 0);
  assert.equal(edgeToolUsers({ ...config, WEAVEOPS_EDGE_REVIEW_USERS: undefined }).edgeReviewUsers.size, 0);
  assert.equal(nextToolbox(config, { ...site, intranet: false }).edgeUploadUsers, undefined);
  assert.equal(nextToolbox(config, { ...site, writes: true }).edgeReviewUsers, undefined);
  for (const path of ["batches", submit, batch + "/contract-review", batch + "/invoice-review/submit"])
    assert.equal(toolOperation("POST", path).edgeWrite, "upload");
  assert.equal(toolOperation("POST", draft).edgeWrite, "review");
  for (const path of [
    "lookup", "instructions", "jobs/" + "f".repeat(32), "review", "review/recalculate",
    "plan-draft", "plan-check", "plan-existing", "plan-readback", batch + "/recheck", batch + "/invoice-review/check",
    batch + "/files/" + "f".repeat(32) + "?offset=0", submit + "?extra=1",
  ]) assert.equal(toolOperation("POST", path)?.edgeWrite, undefined);
  for (const path of ["batches", submit, batch + "/contract-review", draft]) assert.equal(toolOperation("GET", path)?.edgeWrite, undefined);
});

test("private account service rejects mixed, stale and out-of-scope grants before dispatch", async (t) => {
  const storage = await mkdtemp(join(tmpdir(), "wo-rights-"));
  t.after(() => rm(storage, { recursive: true, force: true }));
  const a = randomUUID(), b = randomUUID();
  const tools = new PersonalTools({
    root: join(storage, "source"), python: join(storage, "unused"), storage,
    readOnly: true, planDrafts: true, ...edgeToolUsers(env(a, b)),
  });
  const probe = async (actor, path, headers, port = tools) => {
    const response = { setHeader() {}, end() {} };
    await port.serve({
      method: "POST", url: "/tasks/" + path, headers: { "x-tool-actor": actor, ...headers },
    }, response, async () => ({ state: "enabled", connected: false }));
    return response.statusCode;
  };
  const managed = new PersonalTools({
    root: join(storage,"source"), python: join(storage,"unused"), storage,
    readOnly:true, ...edgeToolUsers(env(a,b)), grantSocket:join(storage,"absent.sock"),
  });
  const token = { "x-tool-grant":randomUUID() };
  // Never downgrade on a missing authority, stale release or injected header.
  assert.equal(await probe(a, submit, uploadHeader, managed), 403);
  assert.equal(await probe(a, submit, {...uploadHeader,...token}, managed), 403);
  assert.equal(await probe(b, draft, {...reviewHeader,...token}, managed), 403);
  assert.equal(await probe(a, "batches", {...uploadHeader,...token}, managed), 403);
  assert.equal(await probe(a, submit, {...uploadHeader,...token}), 403);
  assert.equal(await probe(a, submit, uploadHeader), 409);
  assert.equal(await probe(b, draft, reviewHeader), 409);
  assert.equal(await probe(b, submit, uploadHeader), 403);
  assert.equal(await probe(b, batch + "/contract-review", uploadHeader), 403);
  assert.equal(await probe(a, draft, reviewHeader), 403);
  assert.equal(await probe(b, "review", reviewHeader), 403);
  assert.equal(await probe(a, draft, uploadHeader), 403);
  assert.equal(await probe(a, submit, { ...uploadHeader, ...reviewHeader }), 403);
  assert.equal(await probe(a, submit, { ...uploadHeader, "x-tool-writes": "1" }), 403);
  assert.equal(await probe(a, submit, { ...uploadHeader, "x-plan-drafts": "1" }), 403);
  assert.equal(await probe(a, submit, { ...uploadHeader, "x-plan-readback": "1" }), 403);
  assert.equal(await probe(a, submit, { ...uploadHeader, "x-plan-existing": "1" }), 403);
  assert.equal(await probe(b, draft, { ...reviewHeader, "x-plan-existing": "1" }), 403);
  const existing = { "content-type": "application/json", "x-plan-existing": "1", "x-plan-rule": "{}" };
  assert.equal(await probe(a, "plan-existing", existing), 409);
  assert.equal(await probe(a, "plan-existing", { ...existing, ...uploadHeader }), 403);
  assert.equal(await probe(b, "plan-existing", { ...existing, ...reviewHeader }), 403);
  assert.equal(await probe(a, "batches", uploadHeader), 403);
  assert.equal(await probe(a, submit, { "x-tool-upload": "1, 1" }), 403);
});

test("real tool pages and task headers follow the employee and original tool permissions", { skip: missing }, async (t) => {
  const f = await startFulfillment(t);
  const a = (await f.request("buyer", "auth/me")).user.id;
  const b = (await f.request("finance", "auth/me")).user.id;
  const root = await mkdtemp(join(tmpdir(), "wo-grant-"));
  const socket = join(root, "account.sock");
  // Observe exactly what the website sent, without any upstream connection.
  const service = createServer((req, res) => {
    req.resume();
    sendJson(res, 200, Object.fromEntries(Object.entries(req.headers).filter(([key]) =>
      ["x-tool-upload", "x-tool-review", "x-tool-writes", "x-plan-drafts", "x-plan-existing"].includes(key))));
  });
  t.after(async () => {
    await new Promise((done) => service.close(done));
    await rm(root, { recursive: true, force: true });
  });
  await new Promise((ok, fail) => service.once("error", fail).listen(socket, ok));
  const site = createToolSite(source, "public", socket, "intranet-simulation");
  assert.equal(site.writes, false);
  const policy = nextToolbox(env(a, b), site);
  const origin = await f.serve("enabled", undefined, policy);
  const cookies = new Map([[a, await f.login("buyer", origin)], [b, await f.login("finance", origin)]]);
  const page = async (actor, path) => (await fetch(origin + "/toolbox/" + path, {
    headers: { cookie: cookies.get(actor) },
  })).text();
  const post = async (actor, path, expected = 200) => {
    const res = await fetch(origin + "/api/v1/toolbox/tasks/" + path, {
      method: "POST", body: "{}",
      headers: {
        origin, cookie: cookies.get(actor), "content-type": "application/json",
        "X-Zhixu-Request": "1", "X-Zhixu-Current-User": actor,
        ...uploadHeader, ...reviewHeader, "X-Tool-Writes": "1", "X-Plan-Drafts": "1", "X-Plan-Existing": "1",
      },
    });
    assert.equal(res.status, expected);
    return res.json();
  };
  for (const actor of [a,b]) {
    const markup = await page(actor, "reconcile");
    assert.match(markup, /data-payment="true"/);
    assert.match(markup, /data-upload-writes="false" data-review-writes="false"/);
    assert.doesNotMatch(markup, /id="review(?:Form|Draft|Uploaded)"/);
    assert.deepEqual(await post(actor, "payment/check"), {});
    assert.deepEqual(await post(actor, "payment/download"), {});
  }
  for (const path of ["upload", "reconcile/invoices"]) {
    const buyer = await page(a, path);
    assert.match(buyer, /本机验收 · 模拟艾诺科/);
    assert.match(buyer, /data-upload-writes="true" data-review-writes="false"/);
    assert.match(await page(b, path), /data-upload-writes="false" data-review-writes="true"/);
  }
  assert.deepEqual(await post(a, "batches"), {});
  policy.edgeAutoUploadUsers.add(a);
  assert.deepEqual(await post(a, "batches"), uploadHeader);
  policy.edgeAutoUploadUsers.delete(a);
  assert.deepEqual(await post(a, submit), uploadHeader);
  assert.deepEqual(await post(b, draft), reviewHeader);
  assert.deepEqual(await post(b, "batches"), {});
  assert.deepEqual(await post(a, "lookup"), {});
  assert.deepEqual(await post(b, "review/recalculate"), {});
  assert.deepEqual(await post(b, "review/uploaded"), {});
  assert.deepEqual(await post(a, "review/uploaded"), {});
  assert.equal(toolOperation("GET", "review/uploaded?before=50")?.fromUploads, true);
  for (const path of ["review/uploaded?before=-1", "review/uploaded?user=x", "review/uploaded?before=1&before=2"])
    assert.equal(toolOperation("GET", path), undefined);
  policy.audience.upload.delete(b);
  await post(b, "review/uploaded", 403);
  assert.doesNotMatch(await page(b,"reconcile/invoices"), /id="reviewUploaded"/);
  assert.doesNotMatch(await page(b,"reconcile"), /id="paymentUpload"/);
  // Opening invoice planning to everyone must not unlock receipt selection.
  policy.allPlanUsers = true;
  policy.audience.reconcile.delete(b);
  await post(b, "review/uploaded", 403);
  await post(b, draft, 403);
  assert.doesNotMatch(await page(b, "plan"), /id="(?:reviewUploaded|pickUploaded)"/);
  policy.audience.reconcile.add(b);
  await post(b, "review/uploaded", 403);
  policy.allPlanUsers = false;
  policy.audience.upload.add(b);
  await post(b, submit, 403);
  await post(a, draft, 403);
  policy.edgeUploadUsers.delete(a);
  await post(a, submit, 403);
  policy.audience.reconcile.delete(b);
  await post(b, draft, 403);
});

function personalTask(socketPath, actor, revision, path, body, headers = {}) {
  const raw = Buffer.isBuffer(body);
  const data = raw ? body : body ? Buffer.from(JSON.stringify(body)) : undefined;
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath, path: "/tasks/" + path, method: data ? "POST" : "GET",
      headers: {
        "X-Tool-Actor": actor, "X-Tool-Revision": revision, ...headers,
        ...(data ? {
          "Content-Type": raw ? "application/octet-stream" : "application/json",
          "Content-Length": data.length,
        } : {}),
      },
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { text += chunk; });
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode, text }));
    });
    req.on("error", reject);
    req.end(data);
  });
}

test("reconnecting the same user expires single and batch contract confirmation until rechecked", {
  skip: missing, timeout: 45000,
}, async (t) => {
  const actor = randomUUID();
  const tools = await isolatedTools(t, {
    edgeUploadUsers: new Set([actor]), transport: "toolbox-edge-fixture.py",
  });
  writeExamples(tools.base);
  const bind = async () => {
    tools.advance();
    const rec = await tools.port(actor, {
      action: "save", username: "sample-one", password: randomUUID(), consent: true,
      revision: (await tools.port(actor, { action: "view" })).revision,
    });
    assert.ok(rec.connected);
    return rec.revision;
  };
  let revision = await bind();
  async function call(path, body, status = 200, headers = {}) {
    const r = await personalTask(tools.socket, actor, revision, path, body, headers);
    const reply = JSON.parse(r.text);
    assert.equal(r.status, status, path + " " + (reply.error || ""));
    return reply;
  }
  async function uploadSample(name) {
    const data = await readFile(join(tools.base, name));
    const batch = await call("batches", {
      request_id: randomUUID(), kind: "auto", mode: "check", exclusive: false,
      files: [{ name, size: data.length }],
    });
    const path = "batches/" + batch.id;
    await call(path + "/files/" + batch.files[0].id + "?offset=0", data);
    return path;
  }
  async function checked(path, states = ["ready", "checked"]) {
    for (let i = 0; i < 100; i++) {
      const [doc] = (await call(path + "?files=1")).documents ?? [];
      if (states.includes(doc?.state)) return { id: doc.id, revision: doc.revision, number: doc.number };
      await wait(120);
    }
    assert.fail("check did not settle");
  }
  const writes = async () => (await readFile(join(tools.storage, actor, "offline-events"), "utf8"))
    .trim().split("\n").filter(s => s && !s.endsWith("profile"));
  const confirm = entry => ({ confirmed: true, exclusive: true, reviewed: true, jobs: [entry] });
  const path = await uploadSample("contract.pdf");
  const other = await uploadSample("invoice.pdf");
  const first = await checked(path), invoice = await checked(other);
  const job = "jobs/" + first.id;
  assert.equal((await call(job)).batch_review, true);
  await call(job, { op: "check", revision: first.revision, number: first.number, reviewed: true });
  const doc = await checked(path, ["ready"]);
  assert.deepEqual((await call(path + "/selection")).jobs.map(item => item.id), [doc.id]);

  const previous = revision;
  revision = await bind();
  const report = await call(path + "?files=1");
  assert.equal(report.documents[0].state, "review");
  assert.equal(report.counts.ready ?? 0, 0);
  assert.match(report.documents[0].note, /核对已过期/);
  assert.equal((await call(path + "?view=ready")).documents.length, 0);
  const original = await call(job);
  assert.equal(original.batch_review, false);
  assert.equal(original.batch_ready, false);
  assert.equal(original.can_upload || original.with_confirmation || original.single_trial, false);
  assert.equal(original.info.api, undefined);
  assert.match(original.note, /加入核对队列/);
  assert.deepEqual((await call(path + "/selection")).jobs, []);
  const expired = await call(path + "/submit", confirm(doc), 409, uploadHeader);
  assert.match(expired.error, /核对结果已过期/);

  // Neither the old tab nor a repeated click can refresh or confirm a newer revision.
  const recheck = { op: "check", revision: doc.revision, number: doc.number };
  await call(job, recheck, 409, { "X-Tool-Revision": previous });
  await call(job, recheck);
  await call(job, recheck, 409);
  const single = await checked(path);
  const current = await call(job);
  assert.equal(current.batch_review, true);
  assert.ok(current.info.api.matched);
  revision = await bind();
  assert.equal((await call(path + "?files=1")).documents[0].state, "review");
  assert.equal((await call(path + "/recheck", {})).queued, 1);
  const fresh = await checked(path);
  assert.notEqual(fresh.revision, single.revision);
  assert.notEqual(fresh.revision, doc.revision);
  assert.deepEqual(await checked(other), invoice);
  assert.equal((await call(job)).batch_review, true);
  await call(path + "/submit", confirm(doc), 409, uploadHeader);
  assert.deepEqual(await writes(), []);

  const stage = path + "/contract-review";
  const add = { ...fresh, action: "add" };
  const send = jobs => ({ confirmed: true, exclusive: true, reviewed: false, jobs });
  await call(path + "/submit", confirm(fresh), 409, uploadHeader);
  await call(stage, add, 403);
  await call(other + "/contract-review", add, 409, uploadHeader);
  await call(stage, { ...doc, action: "add" }, 409, uploadHeader);
  assert.deepEqual(await call(stage, add, 200, uploadHeader), { pending: true });
  await call(stage, add, 409, uploadHeader);
  const [old] = (await call(path + "/selection")).jobs;
  assert.ok(old.reviewId);
  assert.equal((await call(job)).reviewId, old.reviewId);
  assert.equal((await call(path + "?view=ready")).counts.ready, 1);
  await call(path + "/submit", send([fresh]), 409, uploadHeader);
  await call(path + "/submit", send([old, old]), 409, uploadHeader);
  await call(stage, { ...fresh, action: "remove", reviewId: old.reviewId }, 200, uploadHeader);
  assert.deepEqual((await call(path + "/selection")).jobs, []);
  await call(stage, add, 200, uploadHeader);
  await call(path + "/submit", send([old]), 409, uploadHeader);
  revision = await bind();
  assert.deepEqual((await call(path + "/selection")).jobs, []);
  assert.equal((await call(path + "/recheck", {})).queued, 1);
  const final = await checked(path);
  await call(stage, { ...final, action: "add" }, 200, uploadHeader);
  const selected = (await call(path + "/selection")).jobs;
  assert.equal(selected.length, 1);
  assert.notEqual(selected[0].reviewId, old.reviewId);
  await call(path + "/submit", { ...send(selected), confirmed: false }, 409, uploadHeader);
  assert.deepEqual(await writes(), []);
  assert.equal((await call(path + "/submit", send(selected), 200, uploadHeader)).queued, 1);
  await call(path + "/submit", send(selected), 409, uploadHeader);
  await checked(path, ["done"]);
  revision = await bind();
  assert.equal((await call(path + "?files=1")).documents[0].state, "done");
  assert.equal((await call(path + "/recheck", {})).queued, 0);
  await call(path + "/submit", confirm(fresh), 409, uploadHeader);
  assert.deepEqual(await writes(), ["1 contract-file", "1 contract-confirm"]);
});

test("manual edge worker refuses auto intake, mixed grants, stale tabs and legacy operations", {
  skip: missing, timeout: 45000,
}, async (t) => {
  const a = randomUUID(), b = randomUUID();
  const tools = await isolatedTools(t, {
    ...edgeToolUsers(env(a, b)), transport: "toolbox-edge-fixture.py",
  });
  async function bind(actor, username) {
    const saved = await tools.port(actor, {
      action: "save", username, password: randomUUID(), consent: true,
      revision: (await tools.port(actor, { action: "view" })).revision,
    });
    assert.equal(saved.connected, true);
    return saved.revision;
  }
  const ra = await bind(a, "sample-one");
  const rb = await bind(b, "sample-two");
  async function task(actor, revision, path, body, headers = {}) {
    return (await personalTask(tools.socket, actor, revision, path, body, headers)).status;
  }
  const batchInfo = () => ({
    request_id: randomUUID(), kind: "auto", mode: "auto", exclusive: true,
    files: [{ name: "synthetic.pdf", size: 300 }],
  });
  assert.equal(await task(b, rb, "batches", { ...batchInfo(), mode: "check", exclusive: false }), 200);
  assert.equal(await task(b, rb, "batches", batchInfo(), uploadHeader), 403);
  assert.equal(await task(a, ra, "batches", batchInfo(), { "x-tool-writes": "1" }), 403);
  assert.equal(await task(a, rb, submit, {}, uploadHeader), 409);
  assert.equal(await task(a, ra, "batches", batchInfo()), 403);
  assert.equal(await task(a, ra, "batches", batchInfo(), uploadHeader), 403);
  assert.equal(await task(a, ra, "batches", { ...batchInfo(), mode: "check", exclusive: false }), 200);
  for (const op of ["inspect_replacement", "replace_invoice", "repair", "upload_fabric"]) {
    assert.equal(await task(a, ra, "jobs/" + "a".repeat(32), { op }), 403);
  }
  assert.equal((await tools.port(a, { action: "pause", revision: ra })).state, "paused");
  assert.equal(await task(a, ra, submit, {}, uploadHeader), 409);
});
