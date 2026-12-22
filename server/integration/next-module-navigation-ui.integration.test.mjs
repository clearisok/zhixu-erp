import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

const management = [
  ["报价中心", "/quote-center", ".wb-quote"],
  ["订单中心", "/order-center", ".wb-orders"],
  ["物料追踪", "/materials", ".wn-tabs"],
  ["生产排单", "/production-scheduling", ".wb-row h2"],
  ["出运批次", "/transit", ".wn-tabs"],
  ["关账中心", "/closing-center", ".sc-annual-totals"],
  ["款式档案", "/styles", ".wn-heading"],
];
const modules = ["跟单台", "订单流程", ...management.map(([label]) => label)];
const sidebar = ".ops-sidebar nav[aria-label=主导航] > button";
const drawer = ".ops-touch-navigation section:first-child > button";

test(
  "Next keeps order stages in one module and opens management pages directly",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    // Local fixture only. Exercise the full menu and then roles with fewer grants.
    await f.pool.query(
      "INSERT INTO app_role_permissions VALUES ('drill-finance','style_progress.read')",
    );
    await withDeskBrowser(
      t,
      f,
      async ({
        command,
        evaluate,
        login,
        visit,
        until,
        has,
        screen,
        errors,
      }) => {
        const capture = async (name) => {
          // Capture the settled selection, after the previous sidebar highlight fades.
          await evaluate(
            "Promise.all(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished.catch(()=>{}))).then(()=>true)",
          );
          await screen(name);
        };
        const labels = (selector) =>
          evaluate(
            `[...document.querySelectorAll('${selector} b')].map(b=>b.textContent)`,
          );
        const click = async (selector, label) => {
          const target = `[...document.querySelectorAll('${selector}')].find(b=>b.getClientRects().length && b.querySelector('b')?.textContent==='${label}')`;
          await until("!!" + target, label);
          await evaluate(target + ".click()");
        };
        const current = async (label) => {
          assert.deepEqual(await labels(sidebar + "[aria-current=page]"), [
            label,
          ]);
        };
        await login("finance");
        for (const width of [1440, 390]) {
          const mobile = width === 390;
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: mobile ? 844 : 1000,
            deviceScaleFactor: 1,
            mobile,
          });
          const open = async (label) => {
            if (mobile) {
              await evaluate(
                "document.querySelector('[aria-label=打开主导航]').click()",
              );
              await until(
                "!!document.querySelector('.ops-touch-navigation')",
                "mobile drawer",
              );
              assert.deepEqual(await labels(drawer), modules);
              if (label === "报价中心") {
                assert.deepEqual(await labels(drawer + "[aria-current=page]"), [
                  "订单流程",
                ]);
                await capture("drawer-" + width);
              }
            }
            await click(mobile ? drawer : sidebar, label);
            await until(
              "!document.querySelector('.ops-touch-navigation')",
              "drawer closed",
            );
          };
          await visit("/workbench");
          await until("!!document.querySelector('.wf-list')", "follow-up home");
          assert.deepEqual(await labels(sidebar), modules);
          await current("跟单台");
          await open("订单流程");
          await until(
            "!!document.querySelector('.v5[data-space=orders]')",
            "default order workflow",
          );
          await current("订单流程");
          assert.equal(await evaluate("location.search"), "?space=orders");
          assert.deepEqual(
            await evaluate(
              "[...document.querySelectorAll('#v5-workflow-steps button')].map(b=>b.textContent)",
            ),
            [
              "报价试算",
              "订单履约",
              "采购协同",
              "生产排单",
              "物流调度",
              "经营核算",
            ],
          );
          await evaluate(
            "document.querySelector('#v5-workflow-steps button').click()",
          );
          await until(
            "!!document.querySelector('.v5-profit')",
            "quote simulation",
          );
          await current("订单流程");
          await capture("workflow-" + width);
          for (const [label, path, content] of management) {
            await open(label);
            await until(
              `location.pathname==='${path}' && !!document.querySelector('${content}')`,
              label,
            );
            await current(label);
            assert.equal(
              await evaluate(
                "!!document.querySelector('.v5-nav') || new URLSearchParams(location.search).has('space')",
              ),
              false,
            );
            await capture(path.slice(1) + "-" + width);
          }
          await evaluate(
            "document.querySelector('[aria-label=全局搜索]').click()",
          );
          await until(
            "!!document.querySelector('#wf-results [role=option]')",
            "module search",
          );
          assert.deepEqual(await labels("#wf-results [role=option]"), modules);
          await click("#wf-results [role=option]", "报价中心");
          await until(
            "location.pathname==='/quote-center' && !!document.querySelector('.wb-quote')",
            "search to management",
          );
          if (!mobile) {
            await evaluate(
              "document.querySelector('.ops-sidebar-toggle').click()",
            );
            await until(
              "!!document.querySelector('[data-sidebar-state=collapsed]')",
              "collapsed menu",
            );
            await open("订单中心");
            await until(
              "location.pathname==='/order-center' && !!document.querySelector('.wb-orders')",
              "collapsed direct link",
            );
            await current("订单中心");
            await capture("collapsed-" + width);
          }
        }
        await command("Emulation.clearDeviceMetricsOverride");
        await f.pool.query(
          "DELETE FROM app_role_permissions WHERE role_id='drill-finance' AND permission_key<>'quote.view'",
        );
        await login("finance");
        await visit("/workbench");
        await until(
          "!!document.querySelector('[aria-label=订单流程]')",
          "quote-only navigation",
        );
        assert.deepEqual(await labels(sidebar), [
          "跟单台",
          "订单流程",
          "报价中心",
          "款式档案",
        ]);
        await click(sidebar, "订单流程");
        await until(
          "!!document.querySelector('.v5[data-space=pricing]')",
          "quote-only workflow",
        );
        assert.equal(
          await evaluate(
            "document.querySelectorAll('#v5-workflow-steps button').length",
          ),
          1,
        );
        await f.pool.query(
          "DELETE FROM app_role_permissions WHERE role_id='drill-finance'",
        );
        await visit("/workbench?space=orders");
        await has("当前账号无权访问此工作区");
        assert.deepEqual(await labels(sidebar), ["跟单台"]);
        await login("buyer");
        await visit("/materials");
        await has("新增需求");
        await evaluate(
          "[...document.querySelectorAll('.ops-page-actions button')].find(b=>b.textContent.includes('新增需求')).click()",
        );
        await until(
          "!!document.querySelector('input[name=name]')",
          "new demand",
        );
        await evaluate(`(()=>{
      const el = document.querySelector('input[name=name]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'未保存样料');
      el.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
        await click(sidebar, "订单中心");
        await has("请先完成当前操作");
        assert.equal(await evaluate("location.pathname"), "/materials");
        assert.equal(
          await evaluate("document.querySelector('input[name=name]').value"),
          "未保存样料",
        );
        assert.deepEqual(errors, []);
      },
    );
  },
);
