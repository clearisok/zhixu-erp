import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test(
  "Next board confirms one plan, saves internal costs and resumes a staged adjustment across reload",
  { timeout: 150000 },
  async (t) => {
    const prior = process.env.WEAVEOPS_FX_LEDGER;
    process.env.WEAVEOPS_FX_LEDGER = "1";
    t.after(() => {
      if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
      else process.env.WEAVEOPS_FX_LEDGER = prior;
    });
    const f = await startFulfillment(t, { withUi: true });
    await f.pool.query(
      "INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING",
    );
    const quoteId = "SK-222";
    const summary = () =>
      f.request("planner", "quotes/fx-event", { action: "v5.priceSummary", quoteId, includeOrders: true });
    const initial = (await summary()).groups[0].rows[0];
    assert.equal(initial.confirmed, null);
    assert.ok(initial.estimateTotal > 0);
    await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
      const button = (name, root = "body") =>
        `[...document.querySelectorAll('${root} button')].find(b=>b.offsetWidth&&!b.disabled&&b.innerText.trim()===${JSON.stringify(name)})`;
      async function click(name, scope) {
        const target = button(name, scope);
        await until("!!" + target, name);
        await evaluate(target + ".click()");
      }
      async function fill(label, text) {
        const el = `document.querySelector('.qc-modal input[aria-label="${label}"]')`;
        await until("!!" + el, label);
        await evaluate(el + ".focus();" + el + ".select()");
        await command("Input.insertText", { text });
        await until(el + ".value===" + JSON.stringify(text), label);
      }
      async function select() {
        await visit("/quote-center?view=board");
        const plan = "[...document.querySelectorAll('.wb-quote')].find(b=>b.innerText.includes('SK-222'))";
        await until("!!" + plan, "list");
        await evaluate(plan + ".click()");
        await until(
          "document.querySelector('.wb-inspector h2')?.innerText.includes('SK-222') && !!document.querySelector('.wp-actions')",
          "skirt",
        );
      }
      const modalGone = async () => until("!document.querySelector('.qc-modal')", "command completed");
      await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
      await login("planner");
      await select();
      try {
        await click("确认价格");
        await fill("客户确认价（¥ / 件）", "10.00");
        await fill("确认依据", "试单核价");
        await screen("v3-low-price");
        await fill("客户确认价（¥ / 件）", "48.50");
        await screen("v3-confirm");
        await click("确认并留档");
        await modalGone();
        await has("调价试算");
        const verified = (await summary()).groups[0].rows[0];
        assert.equal(Number(verified.confirmed), 48.5);
        assert.equal(verified.frozenEstimate, initial.estimateTotal);
        const overview = await f.request("planner", "quotes/fx-event", { action: "v5.overview", quoteId });
        assert.equal(overview.prices.find((p) => p.price.id === verified.id)?.evidence, "试单核价");
        await click("成本明细");
        await fill("工价（USD / 件）", "2.60");
        await screen("v3-cost");
        await click("保存本方案");
        await modalGone();
        const edited = (await summary()).groups[0].rows[0];
        assert.equal(edited.frozenEstimate, verified.frozenEstimate);
        assert.ok(edited.estimateTotal > verified.estimateTotal);
        assert.equal(edited.quoted, initial.quoted);
        await has("调价试算");
        await click("调价试算");
        await click("客户议价");
        await fill("新客户确认价（¥ / 件）", "48.20");
        await screen("v3-negotiation");
        await click("汇率变化");
        await fill("调整后汇率 USD/CNY", "6.60");
        await click("发起调价");
        await fill("调价原因", "汇率回落");
        await screen("v3-adjust");
        await click("暂存待确认");
        await modalGone();
        const held = (await summary()).groups[0];
        assert.ok(held.pendingAdjustment);
        assert.equal(held.rows.length, 1);
        await select();
        await click("待确认调价");
        await fill("客户确认依据", "试单复核");
        await screen("v3-resume");
        await click("确认调价");
        await modalGone();
        await has("调价 1 次");
        const updated = (await summary()).groups[0];
        assert.equal(updated.rows.length, 2);
        assert.equal(Number(updated.rows[0].confirmed), 48.2);
        assert.equal(updated.rows[0].quoted, edited.quoted);
        assert.equal(updated.rows[0].frozenEstimate, updated.rows[0].estimateTotal);
        assert.ok(updated.rows[0].estimateTotal < edited.estimateTotal);
        assert.equal(updated.rows[1].frozenEstimate, initial.estimateTotal);
        assert.ok(!updated.pendingAdjustment);
        await until(
          "document.querySelector('.wb-quote img')?.naturalWidth>0 && document.querySelector('.wb-feature img')?.naturalWidth>0",
          "loaded style images",
        );
        await screen("v3-confirmed");
        await click("调价 1 次");
        await has("汇率回落");
        await screen("v3-history");
        assert.deepEqual(errors, []);
      } catch (error) {
        await screen("v3-failure");
        t.diagnostic(await evaluate("document.body.innerText.slice(-540)"));
        throw error;
      }
    });
  },
);
