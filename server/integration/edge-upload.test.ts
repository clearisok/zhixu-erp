import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { test, type TestContext } from "node:test";
import { relay, validate } from "../edge/relay.js";
import { uploadSteps } from "../edge/upload.js";

function enable(t: TestContext) {
  const before = process.env.WEAVEOPS_EDGE_UPLOADS;
  t.after(() => {
    if (before === undefined) delete process.env.WEAVEOPS_EDGE_UPLOADS;
    else process.env.WEAVEOPS_EDGE_UPLOADS = before;
  });
  process.env.WEAVEOPS_EDGE_UPLOADS = "1";
}

function packet() {
  const raw = Buffer.from("%PDF-synthetic");
  return {
    actor: randomUUID(), generation: randomUUID(), requestId: randomUUID(), action: "upload",
    payload: {
      kind: "contract", number: "F26000012", recordsHash: "a".repeat(64),
      pdf: raw.toString("base64"), sha: createHash("sha256").update(raw).digest("hex"),
    },
  };
}

test("only a scoped, opted-in employee can relay an intact PDF", t => {
  enable(t);
  const cmd = packet();
  assert.equal(validate("personal", cmd), 180000);
  assert.throws(() => validate("public", cmd));
  assert.throws(() => validate("personal", { ...cmd, target: "other" }));
  const item = { qty: "1", total: "2", name: "Fabric", unit: "m" };
  const invoice = {
    ...cmd.payload, number: "12345678", kind: "invoice", supplier: "Example", buyer: "Test", singleReview: false,
    total: "2", ids: ["2"], items: [item], choices: [{ id: "2", fields: ["qty", "total"] }], group: false,
  };
  assert.equal(validate("personal", { ...cmd, payload: invoice }), 180000);
  assert.equal(validate("personal", { ...cmd, payload: { ...invoice, buyer: "", singleReview: true } }), 180000);
  for (const change of [
    { number: "M2" }, { sha: "f".repeat(64) }, { pdf: cmd.payload.pdf + " " },
    { path: "x" }, { headers: {} }, { form: {} }, { mode: "replace" },
  ]) assert.throws(() => validate("personal", { ...cmd, payload: { ...cmd.payload, ...change } }));
  for (const change of [
    { buyer: "" }, { singleReview: 1 }, { singleReview: true, group: true },
    { ids: ["2", "2"] }, { choices: [{ id: "1", fields: ["name", "unit"] }] },
    { items: [{ ...item, formId: 1 }] }, { items: [{ ...item, total: "0" }] },
    { choices: [{ id: "2", fields: ["name", "name"] }] }, { choices: [], group: true },
  ]) assert.throws(() => validate("personal", { ...cmd, payload: { ...invoice, ...change } }));
  delete process.env.WEAVEOPS_EDGE_UPLOADS;
  assert.throws(() => validate("personal", cmd));
});

test("removed-file review is a closed, personal M-contract envelope", t => {
  enable(t);
  const cmd = packet();
  const payload = { ...cmd.payload, number: "M2600102", removedReview: "b".repeat(64) };
  assert.equal(validate("personal", { ...cmd, payload }), 180000);
  assert.throws(() => validate("public", { ...cmd, payload }));
  for (const change of [
    { number: "F26000012" }, { removedReview: true }, { removedReview: "" },
    { kind: "invoice" }, { bypass: true }, { mode: "auto" },
  ]) assert.throws(() => validate("personal", { ...cmd, payload: { ...payload, ...change } }));
});

test("a contract permits one upload and only a readback-bound confirmation", () => {
  const state = uploadSteps(packet());
  const result = { state: "verified", proofs: ["a".repeat(64)], attachment: "91", confirmed: false };
  assert.throws(() => state.permit("file"));
  for (const s of ["read", "read", "read", "read", "file"]) state.permit(s);
  assert.throws(() => state.permit("file"));
  assert.throws(() => state.permit("confirm"));
  assert.equal(state.accepts(result), false);
  state.permit("read");
  state.permit("read");
  assert.equal(state.accepts(result), true);
  state.permit("confirm");
  assert.throws(() => state.permit("confirm"));
  assert.equal(state.accepts(result), false);
  state.permit("read");
  state.permit("read");
  assert.equal(state.accepts({ ...result, confirmed: true }), true);
  assert.equal(state.accepts({ ...result, confirmed: true, path: "other" }), false);
});

test("stop revokes only the selected request before or during upload, retaining login", async t => {
  enable(t);
  const host = relay("personal", async () => {}, async grant => assert.equal(grant, "allow-uploads"));
  t.after(host.cancel);
  const cmd = packet();
  const { actor, generation } = cmd;
  const signal = new AbortController().signal;
  const login = host.offer({ actor, generation, action: "login", username: "sample", password: "offline" }, signal);
  const connected = await host.poll(1000);
  assert(connected);
  await host.reply({ id: connected.id, result: { status: "connected" } });
  await login;
  const cancel = { actor, generation, action: "cancel-upload", requestId: cmd.requestId };
  assert.throws(() => validate("public", cancel));
  assert.throws(() => validate("personal", { ...cancel, payload: {} }));
  const pending = host.offer(cmd, signal);
  const job = await host.poll(1000);
  assert(job);
  await host.offer({ ...cancel, generation: randomUUID() }, signal);
  const blocked = await host.offer({ ...cmd, requestId: randomUUID() }, signal);
  assert.deepEqual(blocked, { state: "rejected", proofs: [], attachment: "", confirmed: false });
  const later = randomUUID();
  await host.offer({ ...cancel, requestId: later }, signal);
  for (const step of ["read", "read", "read", "read", "file", "read", "read"])
    await host.permit({ id: job.id, step });
  await host.offer(cancel, signal);
  assert.deepEqual(await pending, { error: "unavailable" });
  await assert.rejects(host.permit({ id: job.id, step: "confirm" }));
  assert.deepEqual(await host.offer({ ...cmd, requestId: later }, signal), { error: "unavailable" });
  assert.deepEqual(host.keep(), [generation]);
});

test("the relay authorizes the pinned invoice engine and private queue, with no network", {
  timeout: 15000,
  skip: !process.env.WO_ASSIST_ROOT || !process.env.WO_ASSIST_PYTHON,
}, async t => {
  enable(t);
  const host = relay("personal", async () => {}, async grant => assert.equal(grant, "allow-uploads"));
  const child = spawn(process.env.WO_ASSIST_PYTHON!,
    ["-B", "server/integration/edge-upload-check.py", "--worker"], { stdio: "pipe" });
  const finished = once(child, "close");
  t.after(() => {
    child.stdin.end();
    if (child.exitCode === null) child.kill();
    host.cancel();
  });
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const line = async () => JSON.parse((await lines.next()).value!);
  const cmd = await line();
  const signal = new AbortController().signal;
  const login = host.offer({ actor: cmd.actor, generation: cmd.generation, action: "login",
    username: "sample", password: "offline" }, signal);
  const connected = await host.poll(1000);
  assert(connected);
  await host.reply({ id: connected.id, result: { status: "connected" } });
  await login;
  const pending = host.offer(cmd, signal);
  const job = await host.poll(1000);
  assert(job);
  child.stdin.write(JSON.stringify(job.input) + "\n");
  const mutations: string[] = [];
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
  const result = await pending as Record<string, unknown>;
  child.stdin.write(JSON.stringify(result) + "\n");
  assert.equal(result.state, "verified");
  assert.deepEqual(mutations, ["file", "save", "finish"]);
  assert.equal((await finished)[0], 0);
});
