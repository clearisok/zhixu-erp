import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next inspector retains the selected price and ignores obsolete or failed responses", { timeout: 120000 }, async t => {
  const prior = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = prior;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING");
  const call = (action, data) => f.request("planner", "quotes/fx-event", { action: "v5." + action, ...data });
  for (const [i, shortReason] of ["汇率回落", "客户议价", "大货让利", "交期变更", "尾单补价", "汇率回升"].entries()) {
    const { items: [p] } = await call("search", { brandIds: ["brand0"], term: "FX-670" });
    const draft = {
      id: randomUUID(), version: 0, shortReason, reason: "", rate: ["6.6", "6.5", "6.4", "6.3", "6.2", "6.5"][i],
      startsOn: "2027-0" + Math.min(i + 1, 5) + "-01",
      lines: [{
        quoteId: p.quoteId, revisionId: p.revisionId, priceVersionId: p.priceVersionId,
        version: p.version, brandVersion: p.brandVersion, previousId: p.previous.id, originHash: p.originHash,
        delta: i === 5 ? "-0.3" : "0.2", confirmed: "28", confirmedOn: "2026-12-01", evidence: "TEST", ack: true,
      }],
    };
    const { fingerprint } = await call("preview", { draft });
    await call("publish", { draft, fingerprint, requestId: randomUUID(), selected: [] });
  }
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, screen, errors }) => {
    await login("planner");
    await command("Emulation.setDeviceMetricsOverride", { width: 1680, height: 1080, deviceScaleFactor: 1, mobile: false });
    await visit("/quote-center?view=board");
    const select = style => evaluate(`[...document.querySelectorAll(".wb-quote")].find(b=>b.innerText.includes("${style}")).click()`);
    const grid = "document.querySelector('.wp-grid')";
    const rows = "document.querySelectorAll('.wp-records tr[data-selected]').length";
    const toggle = "document.querySelector('.wp-records button[aria-expanded]')";
    const chosen = "document.querySelector('.wp-records tr[data-selected=true]')?.innerText";
    const history = "document.querySelector('.wp-records')";
    await until("!!" + grid, "initial selection");
    // Delay just the read for one style. Do not simulate authentication, prices or writes.
    await evaluate(`(() => {
      const original = window.fetch;
      window.fetch = async (...args) => {
        if (typeof args[1]?.body === "string" && args[1].body.includes("v5.priceSummary")) {
          const {quoteId} = JSON.parse(args[1].body);
          if (quoteId === "PT-042") {
            const response = await original(...args);
            await new Promise(r => { window.finishEarlier = r; });
            window.delivered = true;
            return response;
          }
          if (quoteId === "FX-670" && !window.tried) {
            window.tried = true;
            throw new TypeError("test network failure");
          }
        }
        return original(...args);
      };
    })()`);
    await select("PT-042");
    await until("!!window.finishEarlier", "hold the earlier read");
    await select("FX-670");
    const retry = "document.querySelector('.wb-inspector [role=alert] button')";
    await until("!!" + retry + " && !" + grid, "retry with no stale amounts");
    await evaluate(retry + ".click()");
    await until(grid + "?.innerText.includes('汇率回升')", "most recent adjustment");
    await evaluate("window.finishEarlier()");
    await until("!!window.delivered", "earlier response released");
    assert.equal(await evaluate(grid + ".querySelectorAll('tbody tr').length"), 1);
    assert.equal(await evaluate(rows), 0);
    await evaluate("document.querySelector('.wp-tabs button:last-child').click()");
    await until(rows + "===1", "grouped history starts collapsed");
    await evaluate(toggle + ".click()");
    await until(rows + "===7", "all six adjustments plus the original price");
    assert.ok(await evaluate(history + ".innerText.includes('同日已替代')"));
    await evaluate("document.querySelector('.wp-records button[aria-label*=客户议价]').click()");
    await until(chosen + "?.includes('客户议价')", "pick a historical price");
    await until("document.querySelector('.wb-feature img')?.naturalWidth>0 && document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.complete && i.naturalWidth>0)", "history thumbnails");
    assert.ok(await evaluate("parseFloat(getComputedStyle(document.querySelector('.wp-records tr[data-selected] td:nth-child(2)')).fontSize)>=14"));
    await screen("history");
    await evaluate(history + ".scrollTop = 85");
    const top = await evaluate(history + ".scrollTop");
    assert.ok(top > 0);
    await evaluate("document.querySelector('.wn-file-buttons button:first-child').click()");
    await until("!!document.querySelector('.fx5-page .lv-history li[data-focus=true]')", "price overview");
    assert.ok(await evaluate("document.querySelector('.fx5-page .lv-history li[data-focus=true]').innerText.includes('6.50')"));
    assert.equal(await evaluate("document.querySelectorAll('.lv-history li').length"), 7);
    assert.ok(await evaluate("document.querySelector('.lv-history li:last-child').innerText.includes('1 单在用')"));
    await until("document.querySelector('.lv-identity img')?.naturalWidth>0", "history overview image");
    await screen("history-overview");
    await evaluate("document.querySelector('button[aria-label=返回报价中心]').click()");
    await until(chosen + "?.includes('客户议价') && " + rows + "===7", "return to expanded history");
    assert.equal(await evaluate(history + ".scrollTop"), top);
    await evaluate(toggle + ".click()");
    await until(rows + "===1 && " + chosen + "?.includes('汇率回升')", "collapse returns to visible row");
    for (const state of ["completed", "cancelled"]) {
      await f.pool.query("UPDATE sales_orders SET lifecycle_state=$2,version=version+1 WHERE id=$1", [f.primary, state]);
      const overview = await call("overview", { quoteId: "FX-670" });
      const board = await call("priceSummary", { quoteId: "FX-670", includeOrders: true });
      assert.ok(overview.orders.some(o => o.id === f.primary));
      assert.deepEqual(overview.activeOrderIds, board.orders.map(o => o.id));
      assert.ok(!overview.activeOrderIds.includes(f.primary));
    }
    await visit("/quote-center/detail?id=FX-670&prices=1");
    await until("!!document.querySelector('.lv-order')", "historical order stays accessible");
    await evaluate("document.querySelector('.lv-summary button[aria-expanded]').click()");
    await until("document.querySelectorAll('.lv-history li').length===7", "review adopted historical price");
    assert.equal(await evaluate("document.querySelector('.lv-page').innerText.includes('单在用')"), false);
    assert.deepEqual(errors, []);
  });
});
