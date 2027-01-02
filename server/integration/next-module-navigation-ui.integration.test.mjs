import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";

const management = [
  ["报价中心", "/quote-center", ".wb-quote"],
  ["订单中心", "/order-center", ".wb-orders"],
  ["物料追踪", "/materials", ".wn-tabs"],
  ["生产排单", "/production-scheduling", ".lb-board .lb-title h2"],
  ["出运批次", "/transit", ".wn-tabs"],
  ["关账中心", "/closing-center", ".sc-annual-totals"],
  ["款式档案", "/styles", ".wn-heading"],
];
const modules = ["跟单台", "订单流程", ...management.map(([label]) => label)];
const sidebar = ".ops-sidebar nav[aria-label=主导航] > button";
const drawer = ".ops-touch-navigation section:first-child > button";

// Capture the settled selection, after the previous sidebar highlight fades.
async function captureSelection(evaluate, screen, name) {
  await evaluate(
    "Promise.all(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished.catch(()=>{}))).then(()=>true)",
  );
  await screen(name);
}

test("menu selection paints the destination before its route arrives", { timeout: 90000 }, async (t) => {
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query(`INSERT INTO app_role_permissions VALUES
    ('drill-finance','style_progress.read'), ('drill-finance','style_progress.settings.edit')`);
  const edition = await syntheticEdition(f.pool);
  edition.gps.direct = true;
  const origin = await f.serve("enabled", edition);
  await withDeskBrowser(t, { ...f, origin }, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
    await command("Emulation.setDeviceMetricsOverride", {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
    });
    await login("finance");
    await visit("/workbench?source=manual");
    await until("!!document.querySelector('.wf-list')", "follow-up home");
    // Hold only the real route responses. Page code, reads and guards run normally.
    await evaluate(`{
      const original = window.fetch;
      window.held = {};
      window.fetch = async (...args) => {
        const path = new URL(args[0].url ?? args[0], location.href).pathname;
        const response = await original(...args);
        if (path.endsWith('.rsc')) await new Promise(release => { held[path] = release; });
        return response;
      };
    }`);
    const click = (label, selector = sidebar) => evaluate(
      `[...document.querySelectorAll('${selector}')].find(b =>
        (b.getAttribute('aria-label') ?? b.querySelector('b')?.textContent ?? b.textContent) === '${label}'
        && b.getClientRects().length).click()`,
    );
    const release = (path) => evaluate(`held['${path}.rsc'](); delete held['${path}.rsc']`);
    const pending = async (path, label, menu = label) => {
      await until(`!!held['${path}.rsc']`, label + " request");
      await evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
      assert.deepEqual(await evaluate(`({
        selected: [...document.querySelectorAll('.ops-sidebar nav button.active')].map(b => b.title),
        current: document.querySelector('.ops-sidebar nav [aria-current=page]')?.title ?? null,
        title: document.querySelector('.ops-topbar-title strong').textContent,
        loading: document.querySelector('.ops-workspace [role=status].qc-loading-state')?.innerText,
        stale: !!document.querySelector('.ops-route-progress, .ops-touch-navigation, .ops-topbar-back, .ops-page-actions > *, .ops-page-views > *, .wf-list, .wb-orders, .sp-progress-settings')
      })`), {
        selected: [menu], current: menu === label ? label : null,
        title: label, loading: "正在加载" + label + "…", stale: false,
      });
      await captureSelection(evaluate, screen, "pending-" + path.split("/").at(-1));
    };

    await click("报价中心");
    await pending("/quote-center", "报价中心");
    // A subsequent click still uses the original desk's direct-transit policy.
    await click("出运批次");
    await pending("/transit", "出运批次");
    await release("/transit");
    await has("INV-1");
    assert.equal(await evaluate("location.pathname + location.search"), "/transit");
    await click("订单中心");
    await pending("/order-center", "订单中心");
    await release("/order-center");
    await until("!!document.querySelector('.wb-orders')", "latest selection");
    await release("/quote-center");
    await captureSelection(evaluate, screen, "after-rapid-switch");
    assert.equal(await evaluate("location.pathname"), "/order-center");
    assert.equal(await evaluate("document.querySelector('.ops-sidebar nav [aria-current=page]').title"), "订单中心");

    await click("系统设置", ".ops-system-entry > button");
    await click("进度设置", "[role=menuitem]");
    await pending("/system-settings/progress-settings", "进度设置", "系统设置");
    await release("/system-settings/progress-settings");
    await until("!!document.querySelector('#trim-priority-keyword')", "editable settings");
    await evaluate(`{
      const input = document.querySelector('#trim-priority-keyword');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '未保存');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await click("物料追踪");
    await has("继续编辑");
    await click("继续编辑", "[role=dialog] button");
    assert.equal(await evaluate("document.querySelector('#trim-priority-keyword').value"), "未保存");
    assert.equal(await evaluate("document.querySelector('.ops-system-entry > button').classList.contains('active')"), true);
    assert.deepEqual(await evaluate("Object.keys(held)"), []);
    await click("物料追踪");
    await has("放弃并离开");
    await click("放弃并离开", "[role=dialog] button");
    await pending("/materials", "物料追踪");
    await release("/materials");
    await until("!!document.querySelector('.wn-tabs')", "materials loaded");

    await command("Emulation.setDeviceMetricsOverride", {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    const mobile = async label => {
      await until("!!document.querySelector('.ops-mobile-menu-trigger')?.offsetWidth", "mobile navigation ready");
      await click("打开主导航", ".ops-mobile-menu-trigger");
      await until("!!document.querySelector('.ops-touch-navigation')", "drawer");
      await click(label, drawer);
    };
    await mobile("跟单台");
    await until("!!held['/workbench.rsc']", "follow-up request");
    await release("/workbench");
    await until("!!document.querySelector('.wf-list')", "follow-up home");
    await mobile("订单流程");
    await pending("/workbench", "订单流程");
    await release("/workbench");
    await until("!!document.querySelector('.v5[data-space=orders]')", "order workflow");
    assert.equal(await evaluate("location.search"), "?space=orders");
    assert.deepEqual(errors, []);
  });
});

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
        const capture = (name) => captureSelection(evaluate, screen, name);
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
            if (path === "/production-scheduling") {
              assert.equal(await evaluate("document.querySelectorAll('.lb-group-body button.lb-group-row').length"), 2);
              await has("月度加工记录");
            }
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
