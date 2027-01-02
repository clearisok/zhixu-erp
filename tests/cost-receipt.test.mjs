import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CostHttp, follow, retryDelay } from "../features/cost-tool/receipt.ts";

const http = (status, code, retry = "") =>
  new CostHttp(new Response("", { status, headers: { "Retry-After": retry } }), code, "safe");
const signal = new AbortController().signal;
const noop = () => {};

test("cost recovery • only transient GETs back off and respect Retry-After", () => {
  for (const error of [TypeError(), new DOMException("timeout", "TimeoutError"), http(408), http(429), http(502)]) {
    for (let i = 0; i < 4; i++) {
      const ms = retryDelay(error, i);
      assert.ok(ms >= 1000 * 2 ** i && ms < 1000 * 2 ** i + 200);
    }
    assert.equal(retryDelay(error, 4), undefined);
  }
  assert.ok(retryDelay(http(429, "busy", "8"), 0) >= 8000);
  assert.ok(retryDelay(http(503, "busy", new Date(Date.now() + 20000).toUTCString()), 0) >= 18000);
  for (const err of [http(403), http(404), http(409), http(422), http(503, "costing_report_unavailable"), SyntaxError()])
    assert.equal(retryDelay(err, 0), undefined);
});

test("cost recovery • a history neighbour or malformed success cannot replace the requested report", async () => {
  const id = randomUUID(), reportId = randomUUID(), other = randomUUID();
  const result = { jobId: id, report: { id: reportId, version: 2 }, history: [{ id: other }, { id: reportId }] };
  const get = async (path, _signal, key) => {
    if (path === "/progress/" + id) return { jobId: id, reportId };
    assert.equal(path, "/report/" + reportId);
    assert.equal(key, id);
    return result;
  };
  assert.equal((await follow({ id }, signal, get, noop)).result.report.id, reportId);
  for (const invalid of [{ ...result, jobId: other }, { ...result, report: { ...result.report, id: other } },
    { ...result, report: { ...result.report, version: 1 } }, { ...result, history: [] }]) {
    const next = await follow({ id, reportId }, signal, async () => invalid, noop);
    assert.equal(next.paused, "unavailable");
    assert.equal(next.reportId, reportId);
    assert.equal(next.result, undefined);
  }
  const uncertain = await follow({ id }, signal, async () => { throw http(404, "costing_unknown"); }, noop);
  assert.equal(uncertain.paused, "unknown");
  const delayed = await follow({ id }, signal, async () => { throw http(503, "busy", "600"); }, noop);
  assert.equal(delayed.paused, "offline");
});
