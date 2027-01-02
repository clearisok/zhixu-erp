import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { factoryDate } from "../../features/production-scheduling/line-board-display.ts";
import { readOrderProductionPlans } from "../production-scheduling/service.ts";
import { previewProductionExecution, executeProductionExecution } from "../production-scheduling/execution-service.ts";
import { closingFixture } from "./closing-fixture.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";

test("Next board recovers lost replies and only retries an unknown original command explicitly", { timeout: 90000 }, async t => {
  const f = await closingFixture(t, false, true, { staticDirectory: resolve("dist/client") });
  const order = await f.order(false);
  const assignmentId = await f.assignment(order.id, null);
  const date = factoryDate();
  const state = await readOrderProductionPlans(f.pool, f.editor.actor, order.id);
  const preview = await previewProductionExecution(f.pool, f.editor.actor, {
    action: "record_execution", orderId: order.id, assignmentId,
    expectedAssignmentVersion: state.assignments[0].version, expectedExecutionVersion: 0,
    expectedPlanVersion: state.order.planVersion, reason: "", replan: null,
    data: { status: "in_progress", completedQuantity: "0", actualStartDate: date, actualCompletedDate: null },
  });
  const started = await executeProductionExecution(f.pool, f.editor.actor, {
    requestId: randomUUID(), intent: preview.intent, previewHash: preview.previewHash,
  });
  assert.equal(started.status, "applied");
  const endpoint = f.base + "/api/v1/production-scheduling/lines";
  const headers = { Cookie: f.editor.cookie, Origin: f.base, "X-Zhixu-Request": "1", "Content-Type": "application/json" };
  const read = async () => (await fetch(endpoint, { headers })).json();
  const workspace = await read();
  const id = workspace.live.slots[0].id;
  const result = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify({
    mode: "feedback", input: { id, date, action: "progress", completed: 28, output: 28, overtime: new Date(date).getUTCDay() === 0 },
    requestId: randomUUID(), revision: workspace.revision, source: workspace.source,
  }) });
  assert.equal(result.status, 200, (await result.json()).error?.code);
  const writes = [];
  f.server.on("request", req => {
    if (req.method === "POST" && req.url.endsWith("/production-scheduling/lines")) writes.push(req.url);
  });
  await withDeskBrowser(t, { origin: f.base, login: async () => f.editor.cookie }, async ({command, login, visit, evaluate, until, has, errors, screen}) => {
    await command("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
    await login("editor");
    await command("Page.addScriptToEvaluateOnNewDocument", {source: `{
      const original = window.fetch;
      window.fetch = async (url, init) => {
        if (init?.method!=="POST" || !String(url).endsWith("/production-scheduling/lines")) return original(url, init);
        window.sentBody = init.body;
        const when = window.disconnect;
        delete window.disconnect;
        if (!when) return original(url, init);
        if (when === "after") await (await original(url,init)).text();
        throw Error("simulated lost connection");
      };
    }`});
    await visit("/production-scheduling");
    const button = name => '[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===' + JSON.stringify(name) + ')';
    const click = async name => {
      await until(button(name) + '?.disabled===false', name);
      await evaluate(button(name) + '.click()');
    };
    await has("开始排单");
    await has("月度加工记录");
    await evaluate('window.disconnect="after"');
    await click("开始排单");
    await has("核对原请求");
    await visit("/production-scheduling");
    await has("核对原请求");
    await has("排单中");
    assert.equal(await evaluate(button("放弃修改") + "?.disabled"), true);
    assert.equal(await evaluate("Boolean(" + button("重试原请求") + ")"), false);
    await screen("board-pending");
    await click("核对原请求");
    await until('!document.body.innerText.includes("核对原请求")', "resolved");
    assert.equal(writes.length, 1);

    await click("放弃修改");
    await evaluate('window.disconnect="before"');
    await click("放弃草稿");
    await has("核对原请求");
    const original = await evaluate("window.sentBody");
    await visit("/production-scheduling");
    await has("核对原请求");
    await click("核对原请求");
    await has("重试原请求");
    assert.equal(writes.length, 1);
    await click("重试原请求");
    await has("开始排单");
    assert.equal(await evaluate("window.sentBody"), original);
    assert.equal(writes.length, 2);
    await click("生产反馈");
    await click("确认下线");
    await evaluate(`(()=>{
      const input = document.querySelector("#lf-actual");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "28");
      input.dispatchEvent(new Event("input", {bubbles:true}));
    })()`);
    await has("原排量 30 件 · 实产 28 件 · 结束差额 2 件");
    assert.doesNotMatch(await evaluate('document.querySelector(".line-feedback").innerText'), /短装|跟单确认/);
    await screen("board-finish");
    await evaluate('window.disconnect="after"');
    await click("完成下线");
    await has("核对原请求");
    await click("核对原请求");
    await until('!document.body.innerText.includes("核对原请求")', "verified feedback");
    const ended = (await read()).live.slots.find(line => line.id === id);
    assert.equal(ended.completed, 28);
    assert.equal(ended.endDifference, 2);
    assert.equal(writes.length, 3);
    assert.deepEqual(errors, []);
  });
});
