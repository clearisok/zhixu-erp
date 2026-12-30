import assert from "node:assert/strict";
import test from "node:test";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next plan and revision dialogs reject long labels and persist short names to the preview", { timeout: 120000 }, async t => {
  const prior = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = prior;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query(`INSERT INTO app_role_permissions VALUES
    ('drill-finance','quote.edit'),('drill-finance','quote.price_version.create'),
    ('drill-finance','quote.revision.view'),('drill-finance','quote.revision.update'),
    ('drill-finance','quote.cost.edit'),('drill-finance','estimate.view')`);
  const repo = createQuoteRepository(f.pool);
  const id = "SK-222";
  const before = await repo.getById(id);
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
    const btn = label => `[...document.querySelectorAll('button')].find(b=>b.offsetWidth && !b.matches(':disabled') &&
      (b.getAttribute('aria-label')===${JSON.stringify(label)} || b.textContent.trim()===${JSON.stringify(label)}))`;
    const click = async label => {
      await until("!!" + btn(label), label);
      await evaluate(btn(label) + ".click()");
    };
    const fill = async (selector, text) => {
      const el = "document.querySelector(" + JSON.stringify(selector) + ")";
      await until("!!" + el, selector);
      await evaluate(el + ".focus();" + el + ".select()");
      await command("Input.insertText", { text });
      await until(el + ".value===" + JSON.stringify(text), selector);
    };
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await login("finance");
    await visit("/quote-center/detail?id=" + id);

    await until("document.querySelector('fieldset.qc-editor-surface')?.disabled===false", "editable");
    if (!await evaluate("!!" + btn("创建价格版本"))) await click("更多报价操作");
    await click("创建价格版本");
    await fill(".qc-modal input[placeholder=请填写价格版本名称]", "正面定制绣花方案");
    await fill(".qc-modal input[placeholder=请输入数量]", "1200");
    const planInput = "document.querySelector('input[aria-label=方案简称]')";
    assert.equal(await evaluate(planInput + ".value"), "");
    await evaluate(planInput + ".focus()");
    await command("Input.imeSetComposition", { text: "dahuopiliang", selectionStart: 12, selectionEnd: 12 });
    assert.equal(await evaluate("document.body.innerText.includes('最多 5 字')"), false);
    await command("Input.insertText", { text: "大货批量让利" });
    await click("确认创建");
    await has("最多 5 字 · 6 / 5");
    assert.equal((await repo.getById(id)).version, before.version);
    await screen("label-too-long");
    await fill("input[aria-label=方案简称]", "加绣花");
    await screen("label-plan");
    await click("确认创建");
    await until("!" + planInput, "plan saved");
    const saved = await repo.getById(id);
    const plan = saved.quote.revisions.at(-1).priceVersions.at(-1);
    assert.equal(plan.shortName, "加绣花");
    assert.equal(plan.name, "正面定制绣花方案");

    await click("查看报价历史");
    await click("更新");
    await click("复制后更新");
    const select = "document.querySelector('.qc-revision-update-form .qc-select-trigger')";
    await until("!!" + select, "reasons");
    await evaluate(select + ".click()");
    await click("面料价格变化");
    assert.equal(await evaluate("document.querySelector('input[aria-label=报价简称]').value"), "");
    await fill("input[aria-label=报价简称]", "大货批量让利");
    await click("确认创建新报价版本");
    await has("最多 5 字 · 6 / 5");
    assert.equal((await repo.getById(id)).version, saved.version);
    await fill("input[aria-label=报价简称]", "换面料");
    await screen("label-revision");
    await click("确认创建新报价版本");
    await until("!document.querySelector('input[aria-label=报价简称]')", "revision saved");
    const latest = (await repo.getById(id)).quote.revisions.at(-1);
    assert.equal(latest.shortName, "换面料");
    assert.equal(latest.reason, "面料价格变化");
    assert.equal(latest.priceVersions.at(-1).shortName, "加绣花");

    await visit("/quote-center?view=board");
    const card = `[...document.querySelectorAll(".wb-quote")].find(b=>b.innerText.includes("${id}"))`;
    await until("!!" + card, "card");
    await evaluate(card + ".click()");
    await until(`document.querySelector('.wp-tools h3')?.textContent==='换面料'
      && document.querySelector('.wp-prices')?.innerText.includes('加绣花')`, "saved names");
    assert.equal(await evaluate("document.querySelectorAll('.wp-tools h3').length"), 1);
    await evaluate(`[...document.querySelectorAll('.wp-grid tbody tr')].find(r=>r.textContent.includes('加绣花'))
      .querySelectorAll('.wp-actions button').forEach(b=>{if(b.innerText==='报价依据') b.click()})`);
    await until(`document.querySelector('.wp-basis')?.innerText.includes('换面料 · 加绣花')`, "selected price");
    await evaluate("document.querySelector('.wp-basis button[aria-label^=关闭]').click()");
    await until("!document.querySelector('.wp-basis')", "basis closed");
    await until("document.querySelector('.wb-feature img')?.naturalWidth>0 && document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.complete && i.naturalWidth>0)", "images carried over to new revision");
    await screen("label-board");
    assert.deepEqual(errors, []);
  });
});
