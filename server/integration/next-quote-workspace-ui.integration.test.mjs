import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next page controls, personal quote preferences, confirmed amounts, archive and restore", { timeout: 120000 }, async t => {
  const prior = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = prior;
  });
  const f = await startFulfillment(t, { withUi: true });
  // The two revisions share a quote date, but V2 was created just after midnight in Shanghai.
  await f.pool.query(`UPDATE quote_center_revisions
    SET metadata=jsonb_set(metadata, '{createdAt}', to_jsonb('2026-12-18T16:05:00Z'::text))
    WHERE quote_id='PT-042' AND id='PT-042-v2'`);
  await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-finance','quote.create'),('drill-finance','estimate.view'),('drill-finance','quote.revision.view'),('drill-finance','style_progress.read'),('drill-buyer','quote.view'),('drill-follow','quote.view'),('drill-follow','quote.cost.view')");
  const limited = await f.request("buyer", "quotes/fx-event", { action: "v5.overview", quoteId: "PT-042" });
  assert.deepEqual(limited.revisionDates, { "PT-042-v2": "2026-12-19" }, "no historical dates without revision access");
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
    const file = ".wb-inspector .qc-button-text";
    const approved = "[...document.querySelectorAll('.wb-quote')].find(b=>b.innerText.includes('FX-670'))";
    const detail = ".wn-filing-row button[aria-label]";
    const save = ".qc-modal footer button";
    await resize(1440);
    await login("finance");
    await visit("/quote-center");
    await wait(".wb-quote");
    await click(".wb-quote", "FX-670");
    await has("成本价");
    await until("document.querySelector('.wb-inspector h2').textContent==='FX-670'", "selection");
    await until("document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.complete && i.naturalWidth>0)", "quote thumbnails");
    await until("document.querySelector('.wb-feature img')?.naturalWidth>0", "selected quote image");
    assert.ok(await evaluate("[...document.querySelectorAll('.wp-grid tbody td > strong, .wp-grid td > b')].every(n=>parseFloat(getComputedStyle(n).fontSize)>=14)"));
    await screen("quote-1440");
    const amounts = await evaluate("[...document.querySelectorAll('.wp-grid tbody tr:first-child td strong')].map(x=>x.innerText)");
    const summary = await f.request("finance", "quotes/fx-event", { action: "v5.priceSummary", quoteId: "FX-670" });
    const currentPrice = summary.groups[0].rows[0];
    assert.deepEqual(amounts.slice(0,3), [
      "¥" + currentPrice.estimateTotal.toFixed(2), "¥" + Number(currentPrice.quoted).toFixed(2), "¥29.00",
    ]);
    assert.ok(await evaluate("document.querySelector('.wp-grid [data-label=单件差额]').innerText.includes(" +
      JSON.stringify(Math.abs(29 - currentPrice.estimateTotal).toFixed(2)) + ")"));
    const quickCost = await evaluate("[...document.querySelectorAll('.wp-prices .wn-quote-estimate')].map(el=>el.innerText)");
    assert.equal(quickCost.length, 2);
    assert.match(quickCost[0], /加成前单件成本/);
    assert.match(quickCost[1], /估算成本（含加成）.*来源.*各方案内估/s);
    assert.ok(quickCost[1].includes("¥" + currentPrice.estimateTotal.toFixed(2)));
    assert.equal(await evaluate("document.querySelector('.wp-grid').innerText.includes('单件成本')"), false);
    assert.ok(await evaluate(approved + ".innerText.includes('¥29.00')"));
    await click(".wb-quote", "PT-042");
    await until("document.querySelectorAll('.wp-grid tbody tr').length===2 && document.querySelectorAll('.wp-tools h3').length===1", "only the two current plans");
    await until("document.querySelector('.wb-feature img')?.naturalWidth>0", "current revision image");
    await screen("current-revision");
    assert.equal(await evaluate("[...document.querySelectorAll('.wp-grid [data-label=单件差额]')].every(cell=>cell.innerText.trim()==='—')"),true);
    await click(".wp-tabs button", "全部记录");
    await wait("select[aria-label=筛选修订]");
    await until("document.querySelectorAll('.wp-records tr[data-selected]').length===4", "two revisions and two plans");
    assert.equal(await evaluate("document.querySelector('.wp-prices').innerText.includes('维护目标价')"), false);
    const history = ".wp-records tr[data-selected]:last-child button";
    await evaluate("document.querySelector('" + history + "').focus()");
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await until("document.querySelector('" + history + "').ariaPressed==='true'", "keyboard selection");
    const chosen = await evaluate("document.querySelector('" + history + "').ariaLabel");
    await screen("multi-revision");
    await click(".wn-file-buttons button", "版本与价格");
    await wait(".fx5-page [data-focus=true]");
    await until("document.querySelectorAll('.lv-revisions button').length===2 && document.querySelector('.lv-identity img')?.naturalWidth>0", "grouped revisions and image");
    const revisionWidths = await evaluate("[...document.querySelectorAll('.lv-revisions button')].map(b=>b.offsetWidth)");
    assert.equal(revisionWidths[0], revisionWidths[1], "the current badge does not widen one revision tab");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.lv-revisions button time')].map(d=>d.innerText)"),
      ["2026-12-19", "2026-12-18"], "revision creation dates use Shanghai days, independent of the quote date");
    await click(".lv-revisions button:first-child");
    await until("document.querySelector('.lv-revisions button:first-child').ariaPressed==='true' && document.querySelectorAll('.lv-plan').length===2", "current revision shows only its plans");
    await screen("grouped-revisions");
    await resize(320);
    await until(`[...document.querySelectorAll('.lv-revisions button')].every(b=>{
      const day = b.querySelector('time').getBoundingClientRect();
      const name = b.querySelector('.lv-revision-name').getBoundingClientRect();
      const tab = b.getBoundingClientRect();
      return day.top >= name.bottom && day.bottom <= tab.bottom && day.left >= tab.left && day.right <= tab.right;
    })`, "revision dates fit below labels on a narrow screen");
    await screen("grouped-revisions-320");
    await resize(1440);
    await click("button[aria-label=返回报价中心]");
    await until("document.querySelector('.wp-records button[aria-pressed=true]')?.ariaLabel===" + JSON.stringify(chosen), "price selection restored");
    await click(".wb-quote", "FX-670");
    await until("document.querySelector('.wp-grid')?.innerText.includes('29.00')", "return to original quote");
    assert.match(amounts[1], /^¥\d+\.\d{2}$/);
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
    await click(".wn-file-buttons button", "版本与价格");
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
      await wait(".wp-grid");
      await until("document.querySelector('.wb-feature img')?.naturalWidth>0", "responsive style image");
      assert.ok(await evaluate("parseFloat(getComputedStyle(document.querySelector('.wp-grid td > strong')).fontSize)>=14"));
      await screen("quote-" + width);
      assert.ok(await evaluate("document.querySelector('.wp-grid').scrollWidth<=document.querySelector('.wp-grid').clientWidth+1"));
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
    await login("follow");
    await visit("/quote-center?view=board");
    await click(".wb-quote", "DR-992");
    await wait(".wp-grid");
    await click(".wp-tabs button", "全部记录");
    await wait(".wp-records button[aria-label*=加厚款]");
    await click(".wp-records button[aria-label*=加厚款]");
    await until("document.querySelector('.wp-records button[aria-label*=加厚款]').ariaPressed==='true'", "cost only");
    assert.doesNotMatch(await evaluate("document.querySelector('.wb-inspector').innerText"), /成本价|客户确认|成衣报价|维护目标价/);
    await click(".wn-file-buttons button", "版本与价格");
    await wait(".fx5-page .lv-plan[data-focus=true]");
    assert.ok(await evaluate("document.querySelector('.fx5-page .lv-plan[data-focus=true]').innerText.includes('加厚款')"));
    const deletion = "[...document.querySelectorAll('button')].find(b=>b.innerText==='删除报价')";
    assert.equal(await evaluate("!!" + deletion), false);
    await login("buyer");
    await visit("/quote-center");
    await wait(".wb-quote");
    assert.equal(await evaluate("document.querySelector('.wb-inspector').innerText.includes('成本价')"), false);
    assert.equal(await evaluate("!!document.querySelector('.wp-prices')"), false);
    await screen("restricted-390");
    await f.pool.query("INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING");
    await login("planner");
    await resize(1440);
    await visit("/quote-center/detail?id=DR-992&prices=1");
    await until("!!" + deletion, "deletion state available");
    assert.ok(await evaluate(deletion + ".disabled"), "a linked or confirmed quote cannot be deleted");
    await click("button", "议价与改配");
    await click(".qo-orders input[type=checkbox]:enabled");
    const within = "s => {const el=document.querySelector(s);return el && el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1}";
    const fits = (name) => until(
      JSON.stringify([".qo-prices",".qo-prices .qc-modal-body",".qo-prices footer",name])+".every("+within+")",
      "order pricing controls fit within the dialog",
    );
    assert.ok(await evaluate("parseFloat(getComputedStyle(document.querySelector('.qo-orders td:nth-child(2)')).fontSize)>=14"));
    assert.ok(await evaluate("document.querySelector('.qo-rule select').offsetTop===document.querySelector('.qo-rule input').offsetTop"));
    await fits(".qo-orders");
    await screen("order-pricing");
    for (const width of [390,320]) {
      await resize(width);
      await fits(".qo-orders");
      assert.ok(await evaluate(`(() => {
        const box = document.querySelector('.qo-orders input[type=checkbox]');
        const number = document.querySelector('.qo-orders td strong');
        return box.getBoundingClientRect().right + 4 <= number.getBoundingClientRect().left
          && parseFloat(getComputedStyle(number).fontSize) >= 14;
      })()`), "mobile order number is legible and clear of the checkbox");
      if (width === 390) await screen("order-pricing-390");
    }
    await click(".qo-prices footer button", "预览调整");
    await wait(".qo-preview input");
    await fits(".qo-preview");
    await screen("order-pricing-preview-320");
    await click(".qo-tabs button","调价历史");
    await wait(".qo-prices [aria-label=订单调价历史]");
    await click(".qo-tabs button","关联订单");
    await wait(".qo-preview input");
    await click(".qo-prices footer button", "关闭");
    await resize(1440);
    await visit("/quote-center/detail?id=SK-222&prices=1&view=board");
    await until("!!" + deletion, "draft loaded");
    assert.equal(await evaluate(deletion + ".disabled"), false);
    await screen("draft-prices");
    await evaluate(deletion + ".click()");
    await has("确认删除整张报价");
    await screen("delete-quote");
    await click(".qc-modal footer button", "取消");
    await until("!document.querySelector('.qc-modal')", "cancel does not delete");
    await evaluate(deletion + ".click()");
    await click(".qc-modal footer button", "确认删除");
    await until("location.pathname==='/quote-center' && !!document.querySelector('.wb-quote')", "return after deletion");
    assert.equal(await evaluate("[...document.querySelectorAll('.wb-quote')].some(row=>row.innerText.includes('SK-222'))"), false);
    const deleted = await f.pool.query("SELECT metadata->>'deletedAt' AS deleted FROM quote_center_quotes WHERE id='SK-222'");
    assert.ok(deleted.rows[0].deleted);
    assert.deepEqual(errors, []);
  });
});
