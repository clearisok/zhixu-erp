import assert from "node:assert/strict";
import test from "node:test";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next blank quote allows page changes without saving and requires a valid cost before pricing", { timeout: 100000 }, async t => {
  const prior = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = prior;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING");
  const repo = createQuoteRepository(f.pool);
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, screen, errors }) => {
    const click = async (label, selector = "button") => {
      const target = "[...document.querySelectorAll(" + JSON.stringify(selector) +
        ")].find(b=>b.offsetWidth&&!b.matches(':disabled')&&b.innerText.includes(" + JSON.stringify(label) + "))";
      await until("!!" + target, label);
      await evaluate(target + ".click()");
    };
    const fill = async (selector, text) => {
      const input = "document.querySelector(" + JSON.stringify(selector) + ")";
      await until("!!" + input + "?.offsetWidth && !" + input + ".matches(':disabled')", selector);
      await evaluate(input + ".focus();" + input + ".select()");
      await command("Input.insertText", { text });
      await until(input + ".value===" + JSON.stringify(text), selector);
      await evaluate(input + ".blur()");
    };
    const active = "document.querySelector('.qe-flow [aria-current=page]')?.textContent";
    const warning = "document.querySelector('.qe-warning')?.textContent";
    const switchPage = async label => {
      await click(label, ".qe-flow nav button");
      await until(active + "===" + JSON.stringify(label), "open " + label);
    };
    const checkUnpriced = async () => {
      await switchPage("报价");
      assert.equal(await evaluate("!!document.querySelector('input[aria-label=报价加成率]:enabled')"), false);
      assert.equal(await evaluate(`[...document.querySelectorAll('button:enabled')].some(b =>
        b.offsetWidth && b.innerText.trim()==='客户确认')`), false, "cannot confirm a quote before reviewing cost");
    };
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await login("planner");
    await visit("/quote-center?view=board");
    try {
      await click("新建报价");
      await until(active + "?.includes('基础资料')", "blank draft");
      const id = await evaluate("new URL(location.href).searchParams.get('id')");
      const blank = await repo.getById(id);
      assert.equal(blank.quote.revisions[0].baseInfo.quoteStyleNo, "");
      await checkUnpriced();
      await switchPage("成本");
      await switchPage("基础资料");
      await click("下一步，填写成本");
      await until("!!" + warning, "incomplete base warning");
      assert.ok(await evaluate(active + ".includes('基础资料')"));
      assert.equal(await evaluate("!!document.querySelector('.qe-amounts,.ws-pricing,#quote-section-labor input')"), false);
      assert.equal((await repo.getById(id)).version, blank.version);
      await screen("blank-required");
      await fill(".ws-facts input[placeholder^=例如]", "BL-001");
      await fill(".ws-facts input[placeholder=请输入款式名称]", "棉质短袖");
      await fill(".ws-facts input[aria-label=数量]", "1500");
      await click("请选择", ".ws-facts .qc-select-trigger");
      await click("青禾", "[role=option]");
      await click("请选择客户业务员", ".ws-facts .qc-select-trigger");
      await click("陈晴", "[role=option]");
      await until("document.querySelector('.ws-facts').innerText.includes('陈晴') && !document.querySelector('[role=listbox]')", "salesperson selected");
      await checkUnpriced();
      await switchPage("基础资料");
      assert.equal(await evaluate("document.querySelector('.ws-facts input[placeholder^=例如]').value"), "BL-001");
      assert.equal((await repo.getById(id)).version, blank.version, "page changes keep edits local");
      await click("下一步，填写成本");
      await until(active + "==='成本'", "cost after completing base");
      const base = (await repo.getById(id)).quote.revisions[0];
      assert.equal(base.baseInfo.quoteStyleNo, "BL-001");
      assert.equal(base.baseInfo.brandName, "青禾");
      assert.equal(base.baseInfo.salespersonName, "陈晴");
      assert.equal(Number(base.priceVersions[0].quantity), 1500);
      await click("保存成本，填写报价");
      await until(warning + "?.includes('工价')", "required labor");
      assert.equal(await evaluate("!!document.querySelector('.qe-amounts,.ws-pricing')"), false);
      assert.equal(await evaluate("document.querySelector('.ws-mix .qe-cost-total strong')?.innerText"), "—");
      assert.equal(await evaluate("document.querySelector('.qe-plan-name + button')?.innerText.trim()"), "成本设置");
      await screen("blank-cost");
      await fill("#quote-section-labor .qc-labor-fields label:first-child input", "2.75");
      await click("保存成本，填写报价");
      await until(active + "==='报价' && !!document.querySelector('.qe-amounts')", "quoting");
      await until("document.querySelector('.qe-amounts > div:first-child button:enabled')?.innerText.trim() === '配置成本'",
        "single plan cost action after the saved cost loads");
      await click("报价设置", ".qe-context button");
      await fill(".qc-pricing-settings-modal input[aria-label=报价加成率]", "15");
      await click("完成", ".qc-pricing-settings-modal button");
      await screen("blank-quote");
      await click("保存草稿");
      await until("document.body.innerText.includes('已最新')", "saved");
      const priced = (await repo.getById(id)).quote.revisions[0].priceVersions[0];
      assert.equal(Number(priced.labor.value), 2.75);
      assert.equal(Number(priced.pricingParameters.markupRate), 15);
      assert.deepEqual(errors, []);
    } catch (error) {
      await screen("blank-failure");
      t.diagnostic(await evaluate("document.body.innerText.slice(-880)"));
      throw error;
    }
  });
});
