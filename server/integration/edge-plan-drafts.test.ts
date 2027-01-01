import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { relay, receive, validate } from "../edge/relay.js";
import { planSteps } from "../edge/plan-drafts.js";

function packet() {
  const row = {
    id: "41", ticket: 1, contract: "M1", declaration: "A1", item: "1", name: "Fabric",
    unit: "kg", qty: "1", bgQty: "1", declared: "25", base: "5.00", pay: "5.00", adjustment: "0.00",
  };
  return {
    action: "plan-draft", actor: randomUUID(), generation: randomUUID(), requestId: randomUUID(),
    plan: { count: 1, ids: ["41"], version: 1, reason: "", supplier: "Vendor", expected: "5.00",
      domestic: false, scope: [row] },
  };
}

test("only the closed personal draft operation is opt-in", (t) => {
  const prior = process.env.WEAVEOPS_PLAN_DRAFTS;
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_PLAN_DRAFTS;
    else process.env.WEAVEOPS_PLAN_DRAFTS = prior;
  });
  const cmd = packet();
  delete process.env.WEAVEOPS_PLAN_DRAFTS;
  assert.throws(() => validate("personal", cmd));
  process.env.WEAVEOPS_PLAN_DRAFTS = "1";
  assert.throws(() => validate("public", cmd));
  assert.equal(validate("personal", cmd), 180000);
  const source = { pp: "PP9900001", stamp: "c".repeat(64) };
  const original = (existing: object) => validate("personal", { ...cmd, plan: { ...cmd.plan, existing } });
  assert.equal(original(source), 180000);
  for (const change of [{ pp: "" }, { pp: 42 }, { stamp: "unknown" }, { generate: true }])
    assert.throws(() => original({ ...source, ...change }));
  const row = cmd.plan.scope[0];
  const sample = { ...row, id: "42", ticket: 2, declaration: "样衣", item: "", bgQty: "0", declared: "0" };
  const mixed = { ...cmd.plan, count: 2, expected: "10.00", ids: ["41", "42"],
    purposes: ["退税候选", "内销"], scope: [row, sample] };
  assert.equal(validate("personal", { ...cmd, plan: mixed }), 180000);
  for (const patch of [
    { purposes: null }, { purposes: ["退税候选"] }, { purposes: ["退税候选", "退税候选"] },
    { purposes: ["退税候选", "其他"] }, { domestic: true }, { scope: [sample, row] },
    ...[{ bgQty: "1" }, { declared: "1" }, { ticket: 3 }, { declaration: "A2" }]
      .map(mutate => ({ scope: [row, { ...sample, ...mutate }] })),
  ]) assert.throws(() => validate("personal", { ...cmd, plan: { ...mixed, ...patch } }));
  for (const bad of [
    { url: "http://example.invalid" }, { method: "POST" }, { action: "save" },
    { action: "upload" }, { action: "review" }, { requestId: "old" },
    { plan: { ...cmd.plan, formId: 6087488 } },
    { plan: { ...cmd.plan, ids: ["100"] } },
    { plan: { ...cmd.plan, scope: [{ ...cmd.plan.scope[0], dataList: [] }] } },
  ]) assert.throws(() => validate("personal", { ...cmd, ...bad }));
});

test("each mutation is job-bound, sequential and revoked immediately on drop", { timeout: 5000 }, async (t) => {
  const prior = process.env.WEAVEOPS_PLAN_DRAFTS;
  process.env.WEAVEOPS_PLAN_DRAFTS = "1";
  let granted = true;
  const host = relay("personal", async () => {}, async () => assert(granted));
  const signal = new AbortController().signal;
  const cmd = packet();
  const { actor, generation } = cmd;
  t.after(() => {
    host.cancel();
    if (prior === undefined) delete process.env.WEAVEOPS_PLAN_DRAFTS;
    else process.env.WEAVEOPS_PLAN_DRAFTS = prior;
  });
  assert.deepEqual(await host.offer(cmd, signal), { status: "idle", error: "expired" });
  const login = host.offer({ actor, generation, action: "login", username: "one", password: "sample" }, signal);
  const job = await host.poll(1000);
  assert(job);
  await host.reply({ id: job.id, result: { status: "connected" } });
  await login;
  granted = false;
  assert.equal((await host.offer(cmd, signal) as { state: string }).state, "rejected");
  granted = true;
  const early = host.offer({ ...cmd, requestId: randomUUID() }, signal);
  const beforeWrites = await host.poll(1000);
  assert(beforeWrites);
  assert.equal((await host.offer(cmd,signal) as {state:string}).state,"rejected");
  await host.reply({ id: beforeWrites.id, result: { state: "draft", pp: "PP9900001", message: "OK" } });
  assert.deepEqual(await early, { error: "unavailable" });
  const inFlight = host.offer(cmd, signal);
  const result = { state: "draft", pp: "PP9990001", message: "OK" };
  await receive(async (path, data) => {
    if (path === "/poll") return { job: await host.poll(1000), keep: host.keep() };
    assert.equal(path, "/reply");
    return host.reply(data as { id: string; result: unknown });
  }, "personal", 1000, async () => {}, async ({ id }) => {
    await assert.rejects(host.permit({ id: job.id, step: "generate" }));
    await assert.rejects(host.permit({ id, step: "save" }));
    await assert.rejects(host.permit({ id, step: "generate" }));
    for (const step of ["read", "read", "read", "read", "generate", "read", "read", "save", "finish", "read", "read"]) {
      assert.deepEqual(await host.permit({ id, step }), { allowed: true, id, step });
      if (step !== "read") await assert.rejects(host.permit({ id, step }));
    }
    await assert.rejects(host.permit({ id, step: "submit" }));
    return result;
  }, async (keep) => assert.deepEqual(keep, [generation]));
  assert.deepEqual(await inFlight, result);
  const aborted = host.offer({ ...cmd, requestId: randomUUID() }, signal);
  const pending = await host.poll(1000);
  assert(pending);
  for (const step of ["read", "read", "read", "read", "generate", "read", "read"])
    await host.permit({ id: pending.id, step });
  granted = false;
  await assert.rejects(host.permit({ id: pending.id, step: "save" }));
  granted = true;
  await host.offer({ actor, generation, action: "drop" }, signal);
  assert.deepEqual(await aborted, { error: "expired" });
  await assert.rejects(host.permit({ id: pending.id, step: "save" }));
  assert.deepEqual(await host.reply({ id: pending.id, result }), { accepted: false });
});

test("the private relay runs the pinned PP engine offline through the Python permit pipe", {
  timeout: 15000,
  skip: !process.env.WO_ASSIST_ROOT || !process.env.WO_ASSIST_PYTHON,
}, async (t) => {
  const prior = process.env.WEAVEOPS_PLAN_DRAFTS;
  process.env.WEAVEOPS_PLAN_DRAFTS = "1";
  const host = relay("personal", async () => {}, async () => {});
  const signal = new AbortController().signal;
  const child = spawn(process.env.WO_ASSIST_PYTHON!,
    ["-B", "server/integration/edge-plan-check.py", "--worker"], { stdio: "pipe" });
  child.stderr.resume();
  t.after(() => {
    child.stdin.end();
    host.cancel();
    if (prior === undefined) delete process.env.WEAVEOPS_PLAN_DRAFTS;
    else process.env.WEAVEOPS_PLAN_DRAFTS = prior;
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const line = async () => JSON.parse((await lines.next()).value!);
  const cmd = await line();
  const login = host.offer({ actor: cmd.actor, generation: cmd.generation, action: "login",
    username: "one", password: "sample" }, signal);
  const job = await host.poll(1000);
  assert(job);
  await host.reply({ id: job.id, result: { status: "connected" } });
  await login;
  const pending = host.offer(cmd, signal);
  const steps: string[] = [];
  await receive(async (path, data) => {
    if (path === "/poll") return { job: await host.poll(1000), keep: host.keep() };
    assert.equal(path, "/reply");
    return host.reply(data as { id: string; result: unknown });
  }, "personal", 1000, async () => {}, async (job) => {
    child.stdin.write(JSON.stringify(job) + "\n");
    for (;;) {
      const reply = await line();
      if (!reply.permit) return reply;
      const step = reply.permit;
      steps.push(step);
      const { allowed } = await host.permit({ id: job.id, step });
      child.stdin.write(JSON.stringify({ allowed }) + "\n");
    }
  }, async (keep) => {
    child.stdin.write(JSON.stringify({ keep }) + "\n");
    assert.deepEqual(await line(), { ok: true });
  });
  assert.deepEqual(steps.filter((step) => step !== "read"), ["generate", "save", "finish"]);
  assert.deepEqual(await pending, { state: "draft", pp: "PP9900001", message: "已保存并回查付款单草稿。" });
});

test("manual PP permits reads, one ordinary save and verification, never generation", () => {
  const pp = "PP9900001";
  const task = planSteps(pp);
  const receipt = { state: "draft", pp, message: "" };
  assert.throws(() => task.permit("save"));
  for (let i = 0; i < 5; i++) task.permit("read");
  assert.throws(() => task.permit("generate"));
  assert.equal(task.accepts(receipt), true); // Verified and already balanced.
  assert.equal(task.accepts({ ...receipt, pp: "PP9900002" }), false);
  task.permit("save");
  assert.throws(() => task.permit("save"));
  task.permit("finish");
  assert.equal(task.accepts(receipt), false);
  task.permit("read");
  task.permit("read");
  assert.equal(task.accepts(receipt), true);
  assert.throws(() => task.permit("generate"));
});
