import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";
import { isolatedTools, missing, source, writeExamples } from "./toolbox-personal-fixture.mjs";

const options = { skip: missing, timeout: 120000 };

async function setup(t, manualEdge = false, withDraft = false) {
  const f = await startFulfillment(t);
  const tools = await isolatedTools(t, manualEdge ? {
    edgeUploadUsers: new Set([(await f.request("finance", "auth/me")).user.id]),
    ...(withDraft ? { edgeReviewUsers: new Set([(await f.request("finance", "auth/me")).user.id]) } : {}),
    transport: "toolbox-edge-fixture.py",
  } : { writes: true });
  writeExamples(tools.base);
  const policy = {
    site: createToolSite(source, "public", tools.socket, manualEdge ? "intranet-simulation" : "write"),
    ...(manualEdge ? { edgeUploadUsers: new Set() } : {}),
    ...(withDraft ? { edgeReviewUsers: new Set() } : {}),
    audience: { upload: new Set(), reconcile: new Set() },
    enabled: new Set(["upload", "plan", "review"]),
  };
  const origin = await f.serve(
    "enabled",
    { ...(await syntheticEdition(f.pool)), personalAccount: tools.port },
    policy,
  );
  async function employee(role, name) {
    const id = (await f.request(role, "auth/me")).user.id;
    for (const group of Object.values(policy.audience)) group.add(id);
    const view = () => tools.port(id, { action: "view" });
    const bind = async (username) => {
      tools.advance();
      const result = await tools.port(id, {
        action: "save",
        username,
        password: randomUUID(),
        consent: true,
        revision: (await view()).revision,
      });
      assert.equal(result.connected, true, JSON.stringify([result.error, result.problem, role]));
      return result.revision;
    };
    let revision = await bind(name);
    const cookie = await f.login(role, origin);
    async function task(path, data, expected = 200, extra = {}) {
      const file = Buffer.isBuffer(data);
      const form = data instanceof FormData;
      const r = await fetch(origin + "/api/v1/toolbox/tasks/" + path, {
        method: data ? "POST" : "GET",
        headers: {
          Cookie: cookie,
          Origin: origin,
          "X-Zhixu-Request": "1",
          "X-Zhixu-Current-User": id,
          "X-Tool-Revision": revision,
          ...(!form && data
            ? { "Content-Type": file ? "application/octet-stream" : "application/json" }
            : {}),
          ...extra,
        },
        body: file || form ? data : data && JSON.stringify(data),
        signal: AbortSignal.timeout(22000),
      });
      const text = await r.text();
      assert.doesNotMatch(text, /test-sample|sample-one|sample-two|jwtToken|sessionId/);
      const payload = JSON.parse(text);
      if (Array.isArray(expected)) {
        assert.ok(expected.includes(r.status), path + " " + JSON.stringify(payload.error));
        return { status: r.status, payload };
      }
      assert.equal(r.status, expected, path + " " + JSON.stringify(payload.error));
      return payload;
    }
    const sample = (fileName) => readFile(join(tools.base, fileName));
    async function review() {
      const form = new FormData();
      form.set(
        "files",
        new Blob([await sample("review.pdf")], { type: "application/pdf" }),
        "review.pdf",
      );
      const r = await task("review", form);
      assert.ok(
        r.complete && r.draft?.allowed,
        JSON.stringify([r.warnings, r.draft?.reason, r.invoices?.[0]?.reason, r.totals]),
      );
      return { id: r.id, confirmation: r.draft.confirmation };
    }
    async function upload(fileName, mode = "check") {
      const raw = await sample(fileName);
      const data = {
        request_id: randomUUID(),
        kind: "auto",
        mode,
        exclusive: mode === "auto",
        files: [{ name: fileName, size: raw.length }],
      };
      const b = await task("batches", data);
      assert.equal((await task("batches", data)).id, b.id);
      const path = "batches/" + b.id;
      await task(path + "/files/" + b.files[0].id + "?offset=0", raw);
      return path;
    }
    const dir = join(tools.storage, id);
    async function events() {
      const text = await readFile(join(dir, "offline-events"), "utf8").catch((e) => {
        if (e.code === "ENOENT") return "";
        throw e;
      });
      return text.trim().split("\n").filter(Boolean);
    }
    return {
      id,
      task,
      review,
      upload,
      events,
      file: (path) =>
        fetch(origin + "/api/v1/toolbox/tasks/" + path, {
          headers: { Cookie: cookie },
          signal: AbortSignal.timeout(15000),
        }),
      writes: async () => (await events()).filter((event) => !event.endsWith("profile")),
      scenario: async (name) =>
        name
          ? writeFile(join(dir, "offline-scenario"), name)
          : unlink(join(dir, "offline-scenario")),
      replace: async (other) => {
        const old = revision;
        revision = await bind(other);
        return old;
      },
      pause: async () => {
        assert.equal((await tools.port(id, { action: "pause", revision })).state, "paused");
      },
      wait: async (path, states) => {
        let doc;
        for (let i = 0; i < 100; i++) {
          const batch = await task(path + "?files=1");
          doc = batch.documents?.[0];
          if (doc && states.includes(doc.state)) return doc;
          if (["failed", "uncertain", "review", "issue"].includes(doc?.state)) break;
          await pause(160);
        }
        assert.fail("document status: " + JSON.stringify([doc?.state, doc?.note, doc?.can_review]));
      },
    };
  }
  return { policy, tools, employee };
}

function confirmed(doc) {
  const { id, revision, number } = doc;
  return { confirmed: true, exclusive: true, reviewed: true, jobs: [{ id, revision, number }] };
}

test("manual intranet upload never drains old batches or duplicates a confirmed document", options, async (t) => {
  const { employee, policy, tools } = await setup(t, true);
  const a = await employee("finance", "sample-one");
  const paths = [await a.upload("contract.pdf"), await a.upload("invoice.pdf")];
  const old = await Promise.all(paths.map(path => a.wait(path, ["checked", "ready"])));
  await a.task(paths[0] + "/submit", confirmed(old[0]), 403);
  policy.edgeUploadUsers.add(a.id);
  await a.replace("sample-two");
  await a.task("review/draft", {}, 403, { "X-Tool-Review": "1" });
  await a.task("batches", { mode: "auto" }, 403, { "X-Tool-Upload": "1" });
  await assert.rejects(readFile(join(tools.storage, a.id, "review-grant")), { code: "ENOENT" });
  for (const [i, path] of paths.entries()) {
    await a.task(path + "/submit", confirmed(old[i]), 409);
    assert.equal((await a.task(path + "/recheck", {})).queued, 1);
  }
  const fresh = await Promise.all(paths.map(path => a.wait(path, ["checked", "ready"])));
  assert.deepEqual(await a.writes(), []);
  for (const [i, path] of paths.entries()) {
    assert.notEqual(fresh[i].revision, old[i].revision);
    const submit = path + "/submit";
    const data = confirmed(fresh[i]);
    await a.task(submit, { ...data, confirmed: false }, 409);
    await a.task(submit, { ...data, exclusive: false }, 409);
    const pair = await Promise.all([1, 2].map(() => a.task(submit, data, [200, 409])));
    assert.deepEqual(pair.map(x => x.status).sort(), [200, 409]);
    await a.wait(path, ["done"]);
    await a.task(submit, data, 409);
    assert.equal((await a.task(path + "/recheck", {})).queued, 0);
  }
  assert.deepEqual(await a.writes(), [
    "2 contract-file", "2 contract-confirm", "2 invoice-file", "2 invoice-save", "2 invoice-after-save",
  ]);
});

test(
  "reconciliation uses the original payment form, saves only a draft, verifies it and consumes one preview",
  options,
  async (t) => {
    const { employee, policy } = await setup(t);
    const a = await employee("finance", "sample-one");
    const b = await employee("buyer", "sample-two");
    const body = await a.review();
    assert.deepEqual(await a.writes(), []);
    await b.task("review/draft", body, 409);
    await a.task("review/draft", { ...body, confirmation: "stale" }, 409);
    policy.audience.reconcile.delete(a.id);
    await a.task("review/draft", body, 403);
    policy.audience.reconcile.add(a.id);
    policy.site.writes = false;
    await a.task("review/draft", body, 403, { "X-Tool-Writes": "1" });
    policy.site.writes = true;
    assert.deepEqual(await a.writes(), []);
    const attempts = await Promise.all([1, 2].map(() => a.task("review/draft", body, [200, 409])));
    assert.deepEqual(attempts.map((x) => x.status).sort(), [200, 409]);
    const receipt = attempts.find((x) => x.status === 200).payload;
    assert.equal(receipt.state, "verified", receipt.message);
    assert.equal(receipt.status, "草拟");
    assert.equal(receipt.payment, "电汇");
    assert.equal(receipt.header, "30.00");
    assert.equal(receipt.expected, "30.00");
    assert.equal(receipt.rows, 3);
    assert.match(receipt.pp, /^PP[0-9]{7}$/);
    await a.task("review/draft", body, 409);
    assert.deepEqual(await a.writes(), ["1 draft-create", "1 draft-save", "1 draft-after-save"]);
    assert.deepEqual(await b.writes(), []);
  },
);

test(
  "manual contract and opt-in automatic invoice write and verify using only the respective employee",
  options,
  async (t) => {
    const { employee, policy } = await setup(t);
    const a = await employee("finance", "sample-one");
    const b = await employee("buyer", "sample-two");
    const batch = await a.upload("contract.pdf");
    const doc = await a.wait(batch, ["checked"]);
    assert.equal(doc.can_review, true);
    const data = confirmed(doc);
    const submit = batch + "/submit";
    assert.deepEqual(await a.writes(), []);
    await a.task(submit, { ...data, exclusive: false }, 409);
    await a.task(submit, { ...data, confirmed: false }, 409);
    policy.site.writes = false;
    await a.task(submit, data, 403, { "X-Tool-Writes": "1" });
    await b.task("batches", { mode: "auto" }, 403);
    policy.site.writes = true;
    policy.audience.upload.delete(a.id);
    await a.task(submit, data, 403);
    policy.audience.upload.add(a.id);
    assert.deepEqual(await a.writes(), []);
    const pair = await Promise.all([1, 2].map(() => a.task(submit, data, [200, 409])));
    assert.deepEqual(pair.map((x) => x.status).sort(), [200, 409]);
    assert.equal(pair.find((x) => x.status === 200).payload.queued, 1);
    await a.task(submit, data, 409);
    await a.wait(batch, ["done"]);
    assert.deepEqual(await a.writes(), ["1 contract-file", "1 contract-confirm"]);
    assert.equal((await b.task("batches")).total, 0);
    const invoice = await b.upload("invoice.pdf", "auto");
    await b.wait(invoice, ["done"]);
    assert.deepEqual(await b.writes(), [
      "2 invoice-file",
      "2 invoice-save",
      "2 invoice-after-save",
    ]);
    assert.equal((await b.task(invoice + "/recheck", {})).queued, 0);
  },
);

test(
  "uncertain invoice save or draft generation is never replayed, even with a second preview",
  options,
  async (t) => {
    const { employee } = await setup(t);
    const a = await employee("finance", "sample-one");
    const b = await employee("buyer", "sample-two");
    const first = await a.review(),
      second = await a.review();
    await a.scenario("generation timeout");
    const receipt = await a.task("review/draft", first);
    assert.equal(receipt.state, "uncertain");
    assert.match(receipt.pp, /^PP[0-9]{7}$/);
    await a.task("review/draft", first, 409);
    await a.task("review/draft", second, 409);
    assert.deepEqual(await a.writes(), ["1 draft-create"]);
    await b.scenario("save_timeout");
    const path = await b.upload("invoice.pdf", "auto");
    const doc = await b.wait(path, ["uncertain"]);
    await b.task(path + "/submit", confirmed(doc), 409);
    await b.task(path + "/recheck", {});
    await b.wait(path, ["uncertain", "done", "exists"]);
    assert.deepEqual(await b.writes(), ["2 invoice-file", "2 invoice-save"]);
  },
);

test(
  "replacing an account invalidates checked documents, old confirmations and stale tabs",
  options,
  async (t) => {
    const { employee } = await setup(t);
    const a = await employee("finance", "sample-one");
    const body = await a.review();
    const batch = await a.upload("invoice.pdf");
    const doc = await a.wait(batch, ["ready"]);
    const before = await a.replace("sample-two");
    await a.task("review/draft", body, 409, { "X-Tool-Revision": before });
    await a.task("review/draft", body, 409);
    await a.task(batch + "/submit", confirmed(doc), 409);
    assert.deepEqual(await a.writes(), []);
    assert.equal((await a.task(batch + "/recheck", {})).queued, 1);
    const next = await a.wait(batch, ["ready"]);
    assert.notEqual(next.revision, doc.revision);
    const { jobs } = await a.task(batch + "/selection");
    assert.equal(jobs.length, 1);
    await a.task(batch + "/submit", { confirmed: true, exclusive: true, jobs });
    await a.wait(batch, ["done"]);
    assert.deepEqual(await a.writes(), [
      "2 invoice-file",
      "2 invoice-save",
      "2 invoice-after-save",
    ]);
  },
);

test(
  "a multi-document PDF renders and downloads per contract only for its owner",
  options,
  async (t) => {
    const { employee } = await setup(t);
    const a = await employee("finance", "sample-one");
    const b = await employee("buyer", "sample-two");
    const batch = await a.upload("split.pdf");
    let rows = [];
    for (let i = 0; i < 100; i++) {
      rows = (await a.task(batch)).documents;
      if (rows?.length === 2 && rows.every((row) => row.number)) break;
      await pause(120);
    }
    assert.deepEqual(rows.map((row) => row.number).sort(), ["F26000012", "M2600011"]);
    const parts = [];
    for (const row of rows) {
      const path = "jobs/" + row.id + "/part";
      const part = await a.file(path);
      assert.equal(part.status, 200);
      assert.match(part.headers.get("content-type"), /^application\/pdf/);
      assert.match(part.headers.get("cache-control"), /no-store/);
      const bytes = Buffer.from(await part.arrayBuffer());
      assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
      parts.push(bytes);
      const other = await b.file(path);
      assert.notEqual(other.status, 200);
      await other.body?.cancel();
    }
    assert.ok(!parts[0].equals(parts[1]));
    assert.deepEqual(await a.writes(), []);
  },
);

test(
  "another employee's upload never queues a delayed draft and the next preview can retry",
  options,
  async (t) => {
    const { employee } = await setup(t);
    const a = await employee("finance", "sample-one");
    const b = await employee("buyer", "sample-two");
    const batch = await a.upload("contract.pdf");
    const doc = await a.wait(batch, ["checked"]);
    const body = await b.review();
    const count = (await a.events()).length;
    const before = await b.events();
    await a.scenario("hold-preflight");
    try {
      await a.task(batch + "/submit", confirmed(doc));
      for (let i = 0; i < 150 && (await a.events()).length === count; i++) await pause(25);
      assert.ok((await a.events()).length > count, "contract is undergoing final recheck");
      const denied = await b.task("review/draft", body);
      assert.equal(denied.state, "blocked");
      assert.match(denied.message, /未生成草稿/);
      assert.deepEqual(await b.events(), before);
    } finally {
      await a.scenario("");
    }
    await a.wait(batch, ["done"]);
    await b.task("review/draft", body, 409);
    assert.deepEqual(await b.writes(), []);
    const next = await b.review();
    assert.equal((await b.task("review/draft", next)).state, "verified");
    assert.deepEqual(await b.writes(), ["2 draft-create", "2 draft-save", "2 draft-after-save"]);
  },
);

test(
  "pausing during the upstream preflight blocks generation, even if login is restored",
  options,
  async (t) => {
    const { employee } = await setup(t);
    const a = await employee("finance", "sample-one");
    const body = await a.review();
    const count = (await a.events()).length;
    await a.scenario("hold-preflight");
    const pending = a.task("review/draft", body);
    try {
      for (let i = 0; i < 90 && (await a.events()).length === count; i++) await pause(25);
      assert.ok((await a.events()).length > count);
      await a.pause();
      await a.replace("sample-one");
    } finally {
      await a.scenario("");
    }
    assert.equal((await pending).state, "blocked");
    await a.task("review/draft", body, 409);
    assert.deepEqual(await a.writes(), []);
  },
);

test(
  "draft preflight and readback errors cannot appear as a verified receipt",
  options,
  async (t) => {
    const { employee } = await setup(t);
    const a = await employee("finance", "sample-one");
    const body = await a.review();
    await a.scenario("existing VAT");
    const rejected = await a.task("review/draft", body);
    assert.equal(rejected.state, "blocked");
    assert.deepEqual(await a.writes(), []);
    await a.scenario("");
    const again = await a.review();
    await a.scenario("wrong total");
    const wrong = await a.task("review/draft", again);
    assert.equal(wrong.state, "uncertain");
    assert.notEqual(wrong.header, "30.00");
    assert.deepEqual(await a.writes(), ["1 draft-create", "1 draft-save", "1 draft-after-save"]);
  },
);

test("uploaded invoices across batches give one personal read-only preview before explicit confirmation", options, async t => {
  const { employee, policy } = await setup(t, true, true);
  const a = await employee("finance", "sample-one");
  const b = await employee("buyer", "sample-two");
  policy.edgeUploadUsers.add(a.id);
  const route = "review/uploaded";
  await a.scenario("paired invoices");
  for (const n of [1, 2]) {
    const path = await a.upload("linked-" + n + ".pdf");
    const doc = await a.wait(path, ["checked", "ready"]);
    assert.equal((await a.task(route)).items.length, n - 1);
    await a.task(route, {jobs:[{id:doc.id,revision:doc.revision}]}, 409);
    await a.task(path + "/submit", confirmed(doc));
    await a.wait(path, ["done"]);
  }
  const writes = await a.writes();
  assert.equal(writes.filter(x => x.endsWith("invoice-file")).length, 2);
  const { items } = await a.task(route);
  assert.equal(items.length, 2);
  const jobs = items.map(({id,revision})=>({id,revision}));
  assert.deepEqual((await b.task(route)).items, []);
  await b.task(route, {jobs}, 409);
  await a.task(route, {jobs:[jobs[0],jobs[0]]}, 400);
  await a.task(route, {jobs:[{...jobs[0],revision:0}]}, 409);
  await a.task(route, {jobs, path:"other"}, 400);
  policy.audience.upload.delete(a.id);
  await a.task(route, {jobs}, 403);
  policy.audience.upload.add(a.id);
  policy.audience.reconcile.delete(a.id);
  await a.task(route, null, 403);
  policy.audience.reconcile.add(a.id);
  const result = await a.task(route, {jobs});
  assert.ok(result.complete && result.draft?.allowed, JSON.stringify([result.warnings,result.draft?.reason,result.totals]));
  assert.equal(result.invoices.length, 2);
  const confirm = {id:result.id,confirmation:result.draft.confirmation};
  await a.task("review/draft",confirm,403);
  policy.edgeReviewUsers.add(a.id);
  await a.task("review/draft",{...confirm, confirmation:"stale"},409);
  assert.deepEqual(await a.writes(),writes);
  const receipt = await a.task("review/draft",confirm);
  assert.equal(receipt.state, "verified", receipt.message);
  await a.task("review/draft",confirm,409);
  const history = await a.task(route, {jobs});
  assert.equal(history.mode, "history");
  assert.equal(history.id, "");
  assert.ok(!history.draft?.allowed);
  assert.deepEqual(await a.writes(),[...writes,"1 draft-create","1 draft-save","1 draft-after-save"]);
});

test("linked review rejects a mixed supplier and changed original without sending either again", options, async t => {
  const { employee, policy, tools } = await setup(t, true);
  const a = await employee("finance", "sample-one");
  policy.edgeUploadUsers.add(a.id);
  for (const file of ["invoice.pdf", "linked-1.pdf"]) {
    if (file.startsWith("linked")) await a.scenario("paired invoices");
    const path = await a.upload(file);
    const doc = await a.wait(path, ["checked","ready"]);
    await a.task(path+"/submit",confirmed(doc));
    await a.wait(path, ["done"]);
  }
  const route = "review/uploaded";
  const {items} = await a.task(route);
  assert.equal(new Set(items.map(r => r.supplierKey)).size,2);
  const jobs = items.map(({id,revision}) => ({id,revision}));
  const writes = await a.writes();
  const problem = await a.task(route, {jobs}, 400);
  assert.match(problem.error, /同一供应商/);
  const { createHash } = await import("node:crypto");
  const raw = await readFile(join(tools.base, "linked-1.pdf"));
  const name = createHash("sha256").update(raw).digest("hex") + ".pdf";
  const file = join(tools.storage, a.id, "files", name);
  assert.ok(raw.equals(await readFile(file)));
  await writeFile(file, "isolated corruption");
  await a.task(route, {jobs:[jobs[0]]}, 409);
  assert.deepEqual(await a.writes(), writes);
});
