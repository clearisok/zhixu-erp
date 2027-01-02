import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../app.ts";
import { createCosting } from "../cost/routes.ts";
import { dualFixture } from "../../tests/fixtures/cost-dual.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";

test("Next costing • lost 202, failed progress, exact report, history and unresolved admission",
  { timeout: 80000 }, async t => {
    const home = await mkdtemp(join(tmpdir(), "cost-recovery-"));
    const allowedOrigins = [];
    const actor = {
      userId: "test", username: "test", userName: "成本验收",
      permissions: ["order.view", "style_progress.read", "commercial.labor.view", "costing.calculate",
        "schedule.view", "closing.view", "quote.view"],
    };
    let reads = 0;
    const release = Promise.withResolvers();
    const route = createCosting(home, async style => {
      assert.equal(style, "D");
      if (++reads === 3) await release.promise;
      return dualFixture();
    }, true);
    let failHistory = false;
    const app = createApp({
      pool: {}, allowedOrigins, staticDirectory: resolve("dist/client"), costing: route,
      identityAuthority: { mode: "session", resolve: async () => actor },
    });
    const server = createServer((req, res) => {
      if (failHistory && req.url === "/api/v1/costing/history") {
        failHistory = false;
        res.writeHead(502).end("private intermediary");
        return;
      }
      app(req, res);
    });
    t.after(async () => {
      release.resolve();
      await route.drain();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      await rm(home, { recursive: true, force: true });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    allowedOrigins.push(origin);
    await withDeskBrowser(t, { origin }, async ({ visit, evaluate, command, has, until, screen, errors }) => {
      const size = width => command("Emulation.setDeviceMetricsOverride", {
        width, height: 850, deviceScaleFactor: 1, mobile: width < 600,
      });
      const click = selector => evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
      const input = async (selector, text) => {
        await evaluate("document.querySelector(" + JSON.stringify(selector) + ").select()");
        await command("Input.insertText", { text });
      };
      const ready = () => until("document.querySelector('#cost-query')?.disabled === false && !!document.querySelector('.cost-master')", "ready");
      const history = () => evaluate("fetch('/api/v1/costing/history',{headers:{'x-costing-user':'test'}}).then(r=>r.json())");
      const sync = ".cost-tools .solid";
      const retry = ".cost-note button";
      await size(1440);
      await visit("/costing");
      await has("输入业务款号");
      await input("#cost-query", "D");
      await input(".cost-fx input", "7");
      await click(sync);
      await ready();
      await has("10.1823");
      const first = (await history()).history[0];
      // Drop the *response* after actual registration, then model a proxy
      // serving HTML and an unavailable saved report. Track every POST.
      await evaluate(`(() => {
        const send = window.fetch.bind(window);
        window.posts = [];
        window.retrievals = [];
        window.blockReport = true;
        window.failProgress = true;
        window.fetch = async (url, init) => {
          if (typeof url !== "string" || !url.startsWith("/api/v1/costing/")) return send(url, init);
          if (init?.method === "POST") {
            window.posts.push(url.split("/").pop());
            if (window.noAdmission && url.endsWith("/sync")) throw TypeError("network unavailable");
            const response = await send(url, init);
            if (window.posts.length === 1) {
              window.accepted = await response.json();
              throw TypeError("network unavailable");
            }
            return response;
          }
          if (url.includes("/progress/") && window.failProgress) {
            window.failProgress = false;
            return new Response("private proxy page", {status: 502});
          }
          if (url.includes("/report/") && init.headers["x-costing-request"]) {
            window.retrievals.push([url.split("/").pop(), init.headers["x-costing-request"]]);
            if (window.blockReport) return new Response("private proxy page", {status: 503, headers:{"Retry-After":"600"}});
          }
          return send(url, init);
        };
      })()`);
      await click(sync);
      await has("正在核对本次结果");
      await screen("after");
      await has("已保存，暂时无法打开");
      const saved = await history();
      assert.equal(saved.history.length, 2);
      assert.equal(saved.history[1].id, first.id);
      assert.equal(saved.receipts[0].reportId, saved.history[0].id);
      assert.equal(await evaluate("window.accepted.jobId"), saved.receipts[0].id);
      assert.equal(await evaluate("document.body.innerText.includes('private proxy')"), false);
      assert.equal(await evaluate("document.querySelector('.cost-tools .solid').disabled && document.querySelector('.cost-fx input').disabled && document.querySelector('[aria-label=\"导出 Excel\"]').disabled"), true);
      assert.equal(await evaluate("sessionStorage.getItem('weaveops.cost.pending')"), saved.scope + "/" + saved.receipts[0].id);
      await size(390);
      await screen("mobile");
      await size(1440);
      await evaluate("window.blockReport = false");
      await click(retry);
      await ready();
      await screen("recovered");
      const expected = [saved.history[0].id, saved.receipts[0].id];
      assert.deepEqual(await evaluate("window.retrievals"), [expected, expected]);
      assert.deepEqual(await evaluate("window.posts"), ["sync"]);
      assert.equal(await evaluate("sessionStorage.getItem('weaveops.cost.pending')"), null);
      assert.equal(reads, 2);

      // No 202 and no receipt. Only a deliberate user action can fence the
      // late request. An uncertain admission must survive a full page reload.
      await evaluate("window.noAdmission = true");
      await click(sync);
      await has("核对是否受理");
      assert.deepEqual(await evaluate("window.posts"), ["sync", "sync"]);
      await visit("/costing");
      await has("核对是否受理");
      await click(retry);
      await has("请求未受理");
      assert.equal(reads, 2);
      assert.equal((await history()).history.length, 2);

      // Protect a deliberate older selection from a late background result.
      await click("[aria-label=历史记录]");
      await has("最近核算任务");
      await click(".cost-history > div .cost-record:last-child:not(details *)");
      await ready();
      await click(sync);
      await has("正在读取订单目录");
      await click("[aria-label=历史记录]");
      await has("最近核算任务");
      await click(".cost-history > div .cost-record:last-child:not(details *)");
      await has("历史版本");
      release.resolve();
      await has("本次结果已保存");
      await has("历史版本");
      await click(retry);
      await ready();
      assert.equal(await evaluate("document.body.innerText.includes('历史版本')"), false);
      await input(".cost-fx input", "7.2");
      await click(".cost-fx button");
      await has("调整汇率");
      const changed = await history();
      assert.equal(changed.history.length, 4);
      assert.equal(changed.history[0].syncedAt, changed.history[1].syncedAt);
      assert.equal(changed.receipts[0].action, "rate");
      assert.equal(reads, 3);
      failHistory = true;
      await visit("/costing");
      await has("暂时无法读取核算历史和任务进度");
      assert.equal(await evaluate("document.querySelector('.cost-tools .solid').disabled"), true);
      await evaluate(`(() => {
        const get = Storage.prototype.getItem;
        const set = Storage.prototype.setItem;
        for (const [key, fn] of [["getItem", get], ["setItem", set]]) {
          Storage.prototype[key] = function (k, ...args) {
            if (k === "weaveops.cost.pending") throw new DOMException("disabled", "SecurityError");
            return fn.call(this, k, ...args);
          };
        }
      })()`);
      await click(".cost-error button");
      await has("调整汇率");
      await click("[aria-label=历史记录]");
      await has("最近核算任务");
      await click(".cost-history summary");
      await click(".cost-history details button:last-child");
      await has("历史版本");
      assert.equal(await evaluate("document.querySelector('.cost-fx input').value"), "7");
      assert.equal(reads, 3);
      assert.deepEqual(errors, []);
    });
  });
