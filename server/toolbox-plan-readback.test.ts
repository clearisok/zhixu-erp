import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { readJsonBody } from "./http/request.js";
import { sendJson } from "./http/responses.js";
import { toolOperation } from "./personal-ainuoke/tool-port.js";
import { readPayment } from "./toolbox-plan-draft.js";
import { recordsRoute } from "./toolbox-plan-records.js";
import { defaultPlanRule } from "./toolbox-plan-rules.js";

test("readback is scoped to a record and is not a public tool operation", () => {
  const base = "/api/v1/toolbox/plan-records";
  const id = randomUUID();
  const path = base + "/" + id + "/readback";
  assert.deepEqual(recordsRoute(path), { before: undefined, id, action: "/readback" });
  for (const raw of [base + "/readback", path + "?pp=PP1000000", path + "/draft", path + "/"])
    assert.equal(recordsRoute(raw), null);
  for (const method of ["POST", "GET"]) assert.equal(toolOperation(method, "plan-readback"), undefined);
});

test("readback RPC sends no capability or request ID and rejects malformed evidence", {
  skip: process.platform === "win32",
}, async (t) => {
  const actor = randomUUID(), revision = "a".repeat(64), pp = "PP1000000";
  const plan = {
    supplier: "Vendor", expected: "9.00", version: 0, reason: "", domestic: false,
    count: 1, ids: ["1"], scope: [{ id: "1", base: "10.00", adjustment: "-1.00", pay: "9.00" }],
  };
  const blank = {
    draft: true, rows: 1, linked: 1, mismatched: 1, payment: "empty",
    header: null, total: "10.00", adjustment: "0.00",
  };
  let answer: Record<string, unknown> = blank;
  const dir = await mkdtemp("/tmp/wo-pp-");
  const socket = join(dir, "read.sock");
  const server = createServer(async (req, res) => {
    assert.equal(req.url, "/tasks/plan-readback");
    assert.equal(req.method, "POST");
    assert.equal(req.headers["x-tool-actor"], actor);
    assert.equal(req.headers["x-tool-revision"], revision);
    assert.equal(req.headers["x-plan-rule"], JSON.stringify(defaultPlanRule));
    assert.equal(req.headers["x-plan-readback"], "1");
    for (const k of ["x-plan-check", "x-plan-drafts", "x-tool-writes"]) assert.equal(req.headers[k], undefined);
    assert.deepEqual(await readJsonBody(req), { plan, pp });
    sendJson(res, 200, answer);
  });
  t.after(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  const query = () => readPayment(socket, actor, revision, defaultPlanRule, plan, pp);
  assert.deepEqual(await query(), blank);
  for (const bad of [
    { linked: 2 }, { rows: 0 }, { mismatched: -1 }, { mismatched: 2 }, { linked: 0.5 },
    { draft: 1 }, { total: 10 }, { payment: "wire transfer" }, { header: "9.001" },
    { adjustment: "-1.00\nuntrusted" }, { note: "upstream text" },
  ]) {
    answer = { ...blank, ...bad };
    await assert.rejects(query(), { status: 503, code: "plan_readback_unavailable" });
  }
});
