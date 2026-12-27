import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next page controls, personal quote preferences, confirmed amounts, archive and restore", { timeout: 120000 }, async t => {
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-finance','quote.create'),('drill-finance','style_progress.read'),('drill-buyer','quote.view')");
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
    const resize = async width => {
      await command("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 700 });
      await until("innerWidth===" + width, "viewport");
    };
    const wait = selector => until("!!document.querySelector(" + JSON.stringify(selector) + ")", selector);
    const click = async (selector, name) => {
      const el = "[...document.querySelectorAll(" + JSON.stringify(selector) + ")].find(b=>b.offsetWidth && " +
        (name ? "b.innerText.includes(" + JSON.stringify(name) + ")" : "true") + ")";
      await until("!!" + el, name || selector);
      await evaluate(el + ".click()");
    };
    const board = ".ops-page-views .wb-tabs";
    const gear = ".ops-page-actions button[aria-label=报价中心设置]";
    const more = ".ops-page-actions button[aria-label=更多报价操作]";
    const file = ".wn-file-buttons button:first-child";
    const approved = "[...document.querySelectorAll('.wb-quote')].find(b=>b.innerText.includes('FX-670'))";
    const detail = ".wn-filing-row button[aria-label]";
    const save = ".qc-modal footer button";
    await resize(1440);
    await login("finance");
    await visit("/quote-center");
    await wait(".wb-quote");
    await click(".wb-quote", "FX-670");
    await has("单件成本");
    await until("document.querySelector('.wb-inspector h2').textContent==='FX-670'", "selection");
    await until("document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.naturalWidth>0)", "quote thumbnails");
    await screen("quote-1440");
    const amounts = await evaluate("[...document.querySelectorAll('.wn-unit-prices strong')].map(x=>x.innerText)");
    assert.match(amounts[0], /^¥\d+\.\d{2}$/);
    assert.notEqual(amounts[1], amounts[2]);
    assert.equal(amounts[2], "¥29.00");
    assert.ok(await evaluate(approved + ".innerText.includes('¥29.00')"));
    const rects = await evaluate(JSON.stringify([".ops-topbar-heading", board, gear, more, ".wn-compare", ".ops-page-actions > .qc-button-primary"]) +
      ".map(s=>document.querySelector(s).getBoundingClientRect().toJSON())");
    for (const [i, rect] of rects.entries()) {
      assert.ok(rect.width > 0 && rect.right <= 1440);
      if (i) assert.ok(rect.left >= rects[i-1].right && rect.top < rects[0].bottom);
    }
    await click(gear);
    await wait(".wn-pref-grid");
    await screen("settings-1440");
    await click(".wn-pref-grid input[value=detail]");
    await click(save,"取消");
    await visit("/quote-center");
    await wait(".wb-quote");
    await click(gear);
    await wait(".wn-pref-grid input[value=board]");
    // The shared modal sets initial focus in the next animation frame.
    // Let it finish before sending a real arrow key to the radio group.
    await until("document.querySelector('.wn-quote-settings header button') === document.activeElement", "settings initial focus");
    await evaluate("document.querySelector('.wn-pref-grid input[value=board]').focus()");
    assert.equal(await evaluate("document.activeElement.matches('.wn-pref-grid input[value=board]:checked')"), true);
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
    await until("document.querySelector('.wn-pref-grid input[value=detail]').checked", "keyboard default view");
    await click(save,"保存");
    await visit("/order-center");
    await wait(board);
    await wait(".wb-orders");
    assert.equal(await evaluate("document.querySelector('.ops-page-views').innerText.includes('方案工作台')"), false);
    await screen("order-1440");
    await visit("/workbench");
    await wait(".ops-page-views .wf-switch");
    await click(".wf-switch button", "报价");
    await screen("desk-1440");
    await visit("/production-scheduling");
    await click(".ops-page-views .ps-view-tabs button", "未排订单");
    await wait(".ps-unscheduled-pool");
    await visit("/closing-center");
    await wait(".ops-page-actions #sc-year");
    await resize(390);
    await screen("closing-390");
    await resize(1440);
    await visit("/quote-center");
    await wait(detail);
    await screen("detail-1440");
    await click(board + " button","方案工作台");
    await click(".wb-quote","FX-670");
    await click(file,"归档报价");
    await has("仅从你的跟进列表移出");
    await click(save,"归档");
    await until("!!document.querySelector('.wb-quote') && !" + approved, "hidden in active");
    await click(more);
    await click(".qc-list-more-menu button","查看已归档");
    await until("document.querySelectorAll('.wb-quote').length===1 && !!" + approved, "archived FX-670");
    await screen("archive-1440");
    await click(".wn-file-buttons button", "打开报价");
    await wait("button[aria-label=返回报价中心]");
    await click("button[aria-label=返回报价中心]");
    await until("document.querySelectorAll('.wb-quote').length===1 && !!" + approved, "return from editor");
    assert.equal(await evaluate("document.querySelector('[aria-label=报价范围]').value"),"archived");
    await click(board + " button","明细表");
    await wait(detail);
    await click(detail);
    await click(save,"恢复跟进");
    await has("暂无归档报价");
    await visit("/quote-center?view=board");
    await until("!!" + approved, "explicit board and restored item");
    await click(".wn-compare");
    await has("本页全选");
    await visit("/quote-center");
    await wait(detail);
    await click(board + " button","方案工作台");
    await wait(".wb-quote");
    for (const width of [1024, 768, 390, 320]) {
      await resize(width);
      await screen("quote-" + width);
      if (width === 390) {
        assert.ok(await evaluate(`(() => {
          const rect = s => document.querySelector(s).getBoundingClientRect();
          const heading = rect(".ops-topbar-heading");
          const actions = rect(".ops-page-actions");
          return heading.right <= actions.left && heading.top < actions.bottom &&
            rect(".ops-page-views").top >= heading.bottom && actions.top < heading.bottom;
        })()`));
      }
      assert.ok(await evaluate("document.querySelector('.ops-topbar').scrollWidth<=innerWidth+1"));
      assert.ok(await evaluate("document.querySelector('.ops-page-views').offsetWidth>0"));
    }
    await resize(390);
    await click(more);
    await click(".qc-list-more-menu button", "款式报价对比");
    await has("本页全选");
    await visit("/quote-center");
    await wait(detail);
    await click(gear);
    await wait(".wn-pref-grid");
    await screen("settings-390");
    await login("buyer");
    await visit("/quote-center");
    await wait(".wb-quote");
    assert.equal(await evaluate("document.querySelector('.wn-unit-prices').innerText.includes('单件成本')"), false);
    await screen("restricted-390");
    assert.deepEqual(errors, []);
  });
});
