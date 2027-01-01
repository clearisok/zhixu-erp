import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test, type TestContext } from "node:test";
import { receive, relay, roleServer, validate } from "../edge/relay.js";
import { reviewSteps } from "../edge/review-drafts.js";

function enable(t: TestContext) {
  const prior = process.env.WEAVEOPS_EDGE_REVIEW_DRAFTS;
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_EDGE_REVIEW_DRAFTS;
    else process.env.WEAVEOPS_EDGE_REVIEW_DRAFTS = prior;
  });
  process.env.WEAVEOPS_EDGE_REVIEW_DRAFTS = "1";
}

function command() {
  return {
    action: "review-draft", actor: randomUUID(), generation: randomUUID(), requestId: randomUUID(),
    payload: {
      supplier: "Vendor", numbers: ["11111111"], operator: "a".repeat(64), domestic: true,
      expected: "30.00", scope: [{ id: "41", digest: "b".repeat(64), adjustment: "-1.00", pay: "30.00" }],
    },
  };
}

test("reconciled VAT draft is opt-in and accepts only identified source fingerprints", t => {
  enable(t);
  const cmd = command();
  assert.equal(validate("personal", cmd), 180000);
  assert.throws(() => validate("public", cmd));
  for (const change of [
    { numbers: [] }, { numbers: ["11111111", "11111111"] }, { numbers: ["1"] },
    { scope: [{ ...cmd.payload.scope[0], method: "POST" }] }, { scope: [] },
    { expected: "30.01" }, { domestic: "true" }, { url: "http://example.invalid" },
    { scope: [...cmd.payload.scope, ...cmd.payload.scope], expected: "60.00" },
  ]) assert.throws(() => validate("personal", { ...cmd, payload: { ...cmd.payload, ...change } }));
  delete process.env.WEAVEOPS_EDGE_REVIEW_DRAFTS;
  assert.throws(() => validate("personal", cmd));
});

test("either endpoint can refuse a disabled write before dispatch without losing the login", {
  timeout: 5000,
}, async t => {
  enable(t);
  const prior = process.env.WEAVEOPS_EDGE_UPLOADS;
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_EDGE_UPLOADS;
    else process.env.WEAVEOPS_EDGE_UPLOADS = prior;
  });
  const host = relay("personal", async () => {}, async () => {});
  t.after(host.cancel);
  const cmd = command();
  const { actor, generation } = cmd;
  const signal = new AbortController().signal;
  const login = host.offer({ action: "login", actor, generation, username: "one", password: "sample" }, signal);
  const connected = await host.poll(1000);
  assert(connected);
  await host.reply({ id: connected.id, result: { status: "connected" } });
  await login;
  const pdf = Buffer.from("%PDF-synthetic");
  const upload = { ...cmd, action: "upload", payload: {
    kind: "contract", number: "F26000012", recordsHash: "c".repeat(64),
    sha: createHash("sha256").update(pdf).digest("hex"), pdf: pdf.toString("base64"),
  } };
  const noFile = { state: "rejected", attachment: "", proofs: [], confirmed: false };
  const noDraft = { state: "rejected", pp: "", message: "内网尚未开放对账建单。" };
  const dir = await mkdtemp(join(tmpdir(), "r-"));
  const name = process.platform === "win32" ? "\\\\.\\pipe\\next-" + randomUUID() : join(dir, "r");
  const server = roleServer(host);
  t.after(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  server.listen(name);
  await once(server, "listening");
  async function localCall(input: object) {
    const client = connect(name);
    const chunks: Buffer[] = [];
    client.on("data", chunk => chunks.push(chunk));
    const closed = once(client, "close");
    // Pad with legal JSON whitespace to exceed the read-only 64 KiB limit.
    client.end(JSON.stringify(input) + " ".repeat(96 * 1024));
    await closed;
    return JSON.parse(Buffer.concat(chunks).toString());
  }
  for (const [flag, input, refused, blocked] of [
    ["WEAVEOPS_EDGE_REVIEW_DRAFTS", cmd, noDraft, { ...noDraft, state: "blocked", located: "" }],
    ["WEAVEOPS_EDGE_UPLOADS", upload, noFile, noFile],
  ] as const) {
    process.env[flag] = "0";
    assert.deepEqual(await host.offer(input, signal), refused);
    assert.deepEqual(await localCall(input), refused);
    assert.equal(await host.poll(0), null);
    process.env[flag] = "1";
    const offer = host.offer({ ...input, requestId: randomUUID() }, signal);
    const job = await host.poll(1000);
    assert(job);
    // The intranet installation may not have enabled the same capability.
    process.env[flag] = "0";
    await receive(async (path, data) => {
      if (path === "/poll") return { job, keep: host.keep() };
      assert.equal(path, "/reply");
      assert.deepEqual(data, { id: job.id, result: blocked });
      return host.reply({ id: job.id, result: blocked });
    }, "personal", 0, async () => {}, async () => assert.fail("worker dispatched"),
    async keep => assert.deepEqual(keep, [generation]));
    assert.deepEqual(await offer, blocked);
    assert.deepEqual(host.keep(), [generation]);
  }
});

test("the independent generated number and post-save verification must both agree", t => {
  enable(t);
  const s = reviewSteps(command());
  const receipt = {
    state: "verified", message: "verified", status: "草拟", payment: "电汇", rows: 1,
    expected: "30.00", header: "30.00", pp: "PP9900001", located: "PP9900001",
  };
  assert.equal(s.accepts(receipt), false);
  assert.throws(() => s.permit("generate"));
  for (let i = 0; i < 8; i++) s.permit("read");
  s.permit("generate");
  assert.throws(() => s.permit("generate"));
  assert.throws(() => s.permit("save"));
  assert.equal(s.accepts({ state: "blocked", pp: "", located: "", message: "" }), false);
  for (const step of ["read", "read", "read", "save", "finish", "read"]) s.permit(step);
  assert.equal(s.accepts(receipt), false);
  s.permit("read");
  assert.equal(s.accepts(receipt), true);
  assert.throws(() => s.permit("submit"));
  for (const change of [
    { located: "" }, { pp: "PP9900002" }, { rows: 2 }, { header: "30.01" },
    { status: "已审核" }, { payment: "现金" }, { extra: "ignored" },
  ]) assert.equal(s.accepts({ ...receipt, ...change }), false);
});

test("the review-only relay permits one offline reconciled draft via the pinned engine", {
  timeout: 15000,
  skip: !process.env.WO_ASSIST_ROOT || !process.env.WO_ASSIST_PYTHON,
}, async t => {
  enable(t);
  const host = relay("personal", async () => {}, async grant => assert.equal(grant, "allow-review-drafts"));
  const child = spawn(process.env.WO_ASSIST_PYTHON!,
    ["-B", "server/integration/edge-review-check.py", "--worker"], { stdio: "pipe" });
  t.after(() => {
    child.stdin.end();
    host.cancel();
  });
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const line = async () => JSON.parse((await lines.next()).value!);
  const cmd = await line();
  const signal = new AbortController().signal;
  const login = host.offer({ action: "login", actor: cmd.actor, generation: cmd.generation,
    username: "one", password: "sample" }, signal);
  const loginJob = await host.poll(1000);
  assert(loginJob);
  await host.reply({ id: loginJob.id, result: { status: "connected" } });
  await login;
  const pending = host.offer(cmd, signal);
  const job = await host.poll(1000);
  assert(job);
  child.stdin.write(JSON.stringify(job) + "\n");
  const mutations = [];
  for (;;) {
    const reply = await line();
    if (!reply.permit) {
      await host.reply({ id: job.id, result: reply });
      break;
    }
    const step = reply.permit;
    if (step !== "read") mutations.push(step);
    const { allowed } = await host.permit({ id: job.id, step });
    child.stdin.write(JSON.stringify({ allowed }) + "\n");
  }
  assert.deepEqual(mutations, ["generate", "save", "finish"]);
  const reply = await pending as Record<string, unknown>;
  assert.equal(reply.state, "verified");
  assert.equal(reply.pp, "PP9900001");
  assert.equal(reply.located, reply.pp);
  assert.equal(reply.header, "27.00");
});
