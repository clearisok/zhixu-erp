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
    const rows = "document.querySelectorAll('.wp-grid tr[data-selected]').length";
    const toggle = "document.querySelector('.wp-grid button[aria-expanded]')";
    const chosen = "document.querySelector('.wp-selected small')?.innerText";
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
    await until(chosen + "?.includes('汇率回升')", "most recent adjustment");
    await evaluate("window.finishEarlier()");
    await until("!!window.delivered", "earlier response released");
    assert.equal(await evaluate(rows), 1);
    await evaluate(toggle + ".click()");
    await until(rows + "===7", "all six adjustments plus the original price");
    assert.ok(await evaluate(grid + ".innerText.includes('同日已替代')"));
    await evaluate("document.querySelector('.wp-grid button[aria-label*=客户议价]').click()");
    await until(chosen + "?.includes('客户议价')", "pick a historical price");
    await screen("history");
    await evaluate(grid + ".scrollTop = 85");
    const top = await evaluate(grid + ".scrollTop");
    assert.ok(top > 0);
    await evaluate("document.querySelector('.wn-file-buttons button:last-child').click()");
    await until("!!document.querySelector('.fx5-page tr[data-selected=true]')", "price overview");
    assert.ok(await evaluate("document.querySelector('.fx5-page tr[data-selected=true]').innerText.includes('6.50')"));
    await evaluate("document.querySelector('button[aria-label=返回报价中心]').click()");
    await until(chosen + "?.includes('客户议价') && " + rows + "===7", "return to expanded history");
    assert.equal(await evaluate(grid + ".scrollTop"), top);
    await evaluate(toggle + ".click()");
    await until(rows + "===1 && " + chosen + "?.includes('汇率回升')", "collapse returns to visible row");
    assert.deepEqual(errors, []);
  });
});
