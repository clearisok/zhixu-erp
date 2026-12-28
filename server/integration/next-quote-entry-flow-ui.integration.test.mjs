import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next new plan saves base details and internal cost before setting an independent selling markup", { timeout: 120000 }, async t => {
  const prior = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = prior;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING");
  const repo = createQuoteRepository(f.pool);
  const quoteId = "SK-222";
  const summary = async () => {
    const result = await f.request("planner", "quotes/fx-event", { action: "v5.priceSummary", quoteId });
    return result.groups.filter(g => g.current);
  };
  const [original] = await summary();
  assert.equal(original.rows[0].confirmed, null);
  const name = "加内衬";
  const note = "春季样衣核价";
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, screen, errors }) => {
    const button = (text, root = "body") =>
      "[...document.querySelectorAll(" + JSON.stringify(root + " button") + ")].find(b => b.offsetWidth && !b.matches(':disabled') && " +
      "(b.getAttribute('aria-label') === " + JSON.stringify(text) + " || b.textContent.trim() === " + JSON.stringify(text) + "))";
    const click = async (text, root) => {
      const el = button(text, root);
      await until("!!" + el, text);
      await evaluate(el + ".click()");
    };
    const fill = async (selector, text) => {
      const input = "document.querySelector(" + JSON.stringify(selector) + ")";
      await until("!!" + input + "?.offsetWidth && !" + input + ".matches(':disabled')", selector);
      await evaluate(input + ".focus();" + input + ".select()");
      await command("Input.insertText", { text });
      await until(input + ".value===" + JSON.stringify(text), selector);
      await evaluate(input + ".blur()");
    };
    const resize = async width => {
      await command("Emulation.setDeviceMetricsOverride", {
        width, height: width === 390 ? 844 : 960, deviceScaleFactor: 1, mobile: width === 390,
      });
      await until("innerWidth===" + width, "viewport");
    };
    async function capture(step) {
      for (const width of [1440, 390]) {
        await resize(width);
        await evaluate("document.querySelector('.qe-flow').scrollIntoView({block:'center', behavior:'instant'})");
        await until("[...document.querySelectorAll('.qe-flow, .qe-amounts')].every(n => n.scrollWidth <= n.clientWidth + 1)",
          "entry controls fit " + width);
        await screen("entry-" + step + "-" + width);
      }
      await resize(1440);
    }
    const active = "document.querySelector('.qe-flow [aria-current=step]')?.textContent";
    const pricing = "document.querySelector('.qe-amounts, .ws-pricing, input[aria-label=报价加成率]')";
    const sync = "document.querySelector('.plan-save')";
    async function onlyThisPlanOr(done) {
      await until("!!" + sync + " || (" + done + ")", "save or select cost scope");
      if (await evaluate("!!" + sync)) {
        assert.ok(await evaluate(sync + ".innerText.includes('只改')"));
        assert.equal(await evaluate("document.querySelectorAll('.plan-save input:checked').length"), 0);
        await click("保存", ".plan-save");
        await until("!" + sync, "save current plan only");
      }
      await until(done, "save completed");
    }
    await resize(1440);
    await login("planner");
    await visit("/quote-center/detail?id=" + quoteId);
    try {
      await until("!!document.querySelector('fieldset.qc-editor-surface:enabled')", "editable quote");
      if (!await evaluate("!!" + button("创建价格版本"))) await click("更多报价操作");
      await click("创建价格版本");
      await fill(".qc-modal input[placeholder=请填写价格版本名称]", "春季加内衬");
      await fill(".qc-modal input[placeholder=请输入数量]", "1200");
      await fill(".qc-modal input[aria-label=方案简称]", name);
      await click("确认创建", ".qc-modal");
      await until(active + "?.includes('基础资料') && document.querySelector('.qe-track strong')?.textContent==='加内衬'", "new plan");
      assert.ok(await evaluate("document.querySelector('.qe-flow nav button:last-child').disabled"), "cannot skip cost");
      assert.equal(await evaluate("!!" + pricing), false);
      await fill("#quote-section-base-info input[placeholder=请输入简短报价说明]", note);
      await capture("base");
      await click("下一步，填写成本", ".qe-flow");
      await until(active + "?.includes('填写成本')", "cost step");
      const saved = (await repo.getById(quoteId)).quote;
      const revision = saved.revisions.find(r => r.revisionId === saved.defaultRevisionId);
      assert.equal(revision.baseInfo.note, note);
      const added = revision.priceVersions.find(p => p.shortName === name);
      assert.ok(added && added.id !== original.priceVersionId);
      assert.equal(await evaluate("!!" + pricing), false);
      await fill("#quote-section-labor .qc-labor-fields label:first-child input", "2.65");
      await fill(".qe-cost-input input[aria-label=成本加成率]", "7");
      const liveTotal = await evaluate("document.querySelector('.qe-cost-input b').textContent");
      await capture("cost");
      await click("保存成本，填写报价", ".qe-flow");
      await onlyThisPlanOr(active + "?.includes('填写报价') && !!document.querySelector('.qe-amounts')");
      const current = groups => groups.find(g => g.priceVersionId === added.id);
      const costed = current(await summary());
      assert.equal(Number(costed.rows[0].labor), 2.65);
      const cost = costed.rows[0].estimateTotal;
      assert.ok(cost > original.rows[0].estimateTotal);
      assert.equal("¥" + cost.toFixed(2), liveTotal);
      const costText = "document.querySelector('.qe-amounts div b')?.textContent";
      await until(costText + "===" + JSON.stringify("¥" + cost.toFixed(2)), "saved cost in pricing");
      await fill(".qe-amounts input[aria-label=报价加成率]", "18");
      assert.equal(await evaluate(costText), "¥" + cost.toFixed(2));
      await capture("price");
      await click("保存草稿");
      await onlyThisPlanOr("[...document.querySelectorAll('button')].some(b => b.offsetWidth && b.textContent.trim()==='已最新')");
      const after = await summary();
      assert.equal(after.length, 2);
      const priced = current(after);
      assert.equal(priced.rows[0].markup, 18);
      assert.ok(Number(priced.rows[0].quoted) > Number(costed.rows[0].quoted));
      assert.equal(priced.rows[0].estimateTotal, cost);
      assert.equal(await evaluate("document.querySelector('.qe-sale').textContent.trim()"), "¥" + Number(priced.rows[0].quoted).toFixed(2) + " ↗");
      assert.equal(priced.estimateVersion, costed.estimateVersion);
      assert.deepEqual(after.find(g => g.priceVersionId === original.priceVersionId).rows[0], original.rows[0]);
      // A separate cost review does not bump the quote version.
      await click("填写成本", ".qe-flow");
      await until("!!document.querySelector('.qe-cost-review')", "reviewed costs");
      const ref = { quoteId, revisionId: revision.revisionId, priceVersionId: added.id };
      const review = await f.request("planner", "quotes/fx-event", { ...ref, action: "v5.planEstimate" });
      review.values.labor.value = "3.05";
      await f.request("planner", "quotes/fx-event", {
        ...ref, action: "v5.savePlanEstimate", priceId: review.priceId, expectedVersion: review.version,
        estimateVersion: review.estimateVersion, requestId: randomUUID(), values: review.values, useSource: false,
      });
      await click("保存成本，填写报价", ".qe-flow");
      await until("document.querySelector('.qe-warning')?.textContent.includes('成本已更新') && !!document.querySelector('.qe-cost-review')", "concurrent cost review");
      assert.equal(await evaluate("!!document.querySelector('.qe-amounts')"), false);
      await click("保存成本，填写报价", ".qe-flow");
      await until("!!document.querySelector('.qe-amounts')", "review accepted");
      assert.deepEqual(errors, []);
    } catch (error) {
      await screen("entry-failure");
      t.diagnostic(await evaluate("document.body.innerText.slice(-650)"));
      throw error;
    }
  });
});
