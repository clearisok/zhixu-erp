import assert from "node:assert/strict";
import test from "node:test";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next retains a rejected draft for manual FX adoption and stops a plan switch until trim usage is fixed", { timeout: 120000 }, async t => {
  const previous = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = previous;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING");
  const repo = createQuoteRepository(f.pool);
  const id = "SK-222";
  const initial = await repo.getById(id);
  const { brandId, quoteDate } = initial.quote.revisions[0].baseInfo;
  const brandPolicy = rate => f.pool.query(
    `INSERT INTO quote_fx_brand_rates(brand_id,rate,active,effective_on,actor_id)
       SELECT $1,$2,true,$3,id FROM app_users WHERE username='drill-planner'`,
    [brandId, rate, quoteDate],
  );
  await brandPolicy("6.4");
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
    // Observe real writes to the disposable database, including the rejected transaction.
    await command("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const send = window.fetch.bind(window);
      window.attempts = [];
      window.prompts = [];
      window.confirm = message => { window.prompts.push(message); return true; };
      window.fetch = async (input, options) => {
        const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
        if ((options?.method || input.method) !== "PUT" || path !== "/api/v1/quotes/${id}") return send(input, options);
        const attempt = { version: JSON.parse(options.body).expectedVersion };
        window.attempts.push(attempt);
        const response = await send(input, options);
        attempt.status = response.status;
        if (!response.ok) attempt.code = (await response.clone().json()).error.code;
        return response;
      };
    })()` });
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    const element = selector => "document.querySelector(" + JSON.stringify(selector) + ")";
    const button = (text, root = "body") =>
      `[...document.querySelectorAll(${JSON.stringify(root + " button")})].find(b => b.offsetWidth &&
        (b.getAttribute('aria-label') === ${JSON.stringify(text)} || b.textContent.trim() === ${JSON.stringify(text)}))`;
    const click = async (text, root) => {
      const target = button(text, root);
      await until(target + "?.matches(':enabled')", text);
      await evaluate(target + ".click()");
    };
    const switchTo = async label => {
      await click(label, ".qe-flow nav");
      await until(element(".qe-flow [aria-current=page]") + "?.textContent===" + JSON.stringify(label), label);
    };
    const fill = async (selector, text) => {
      const input = element(selector);
      await until(input + "?.offsetWidth && " + input + ".matches(':enabled') && !" + input + ".readOnly", selector);
      await evaluate(input + ".focus();" + input + ".select()");
      if (text) await command("Input.insertText", { text });
      else for (const type of ["keyDown", "keyUp"])
        await command("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      await until(input + ".value===" + JSON.stringify(text), selector + " = " + text);
      await evaluate(input + ".blur()");
    };
    await login("planner");
    await visit("/quote-center/detail?id=" + id);
    await switchTo("成本");
    await fill("#quote-section-labor input[placeholder=请输入工价]", "2.85");
    await click("成本设置");
    await fill('.qc-pricing-settings-modal input[aria-label="USD/CNY 汇率"]', "6.4");
    await click("完成", ".qc-pricing-settings-modal");
    await brandPolicy("6.3");
    await click("保存草稿");
    const review = 'section[aria-label="核对品牌汇率"]';
    await click("核对品牌汇率", review);
    await has("6.4 → 6.3");
    await evaluate(element(review) + ".scrollIntoView({block:'center'})");
    await screen("quote-retry-brand-rate");
    const rejection = { version: initial.version, status: 409, code: "fx_default_changed" };
    assert.deepEqual(await evaluate("window.attempts"), [rejection]);
    await click("确认采用 6.3", review);
    await until("!" + element(review), "only apply the rate to the draft");
    assert.deepEqual(await evaluate("window.attempts"), [rejection]);
    assert.equal((await repo.getById(id)).version, initial.version);
    await click("保存草稿");
    await until(button("已最新") + "?.disabled", "save on the same page after correction");
    assert.deepEqual(await evaluate("window.attempts"), [rejection, { version: initial.version, status: 200 }]);
    const retry = await repo.getById(id);
    const base = retry.quote.revisions[0].priceVersions[0];
    assert.equal(retry.version, initial.version + 1);
    assert.equal(Number(base.pricingParameters.usdCnyRate), 6.3);
    assert.equal(Number(base.labor.value), 2.85);

    await switchTo("基础资料");
    if (!await evaluate("!!" + button("创建价格版本"))) await click("更多报价操作");
    await click("创建价格版本");
    await fill(".qc-modal input[placeholder=请填写价格版本名称]", "春季加内衬");
    await fill(".qc-modal input[placeholder=请输入数量]", "1200");
    await fill(".qc-modal input[aria-label=方案简称]", "加内衬");
    await click("确认创建", ".qc-modal");
    const selected = element(".plan-switch [aria-pressed=true]") + "?.textContent";
    await until(selected + "?.includes('春季加内衬')", "new plan selected");
    await switchTo("成本");
    const usage = "#quote-section-trims .ws-entry:not([hidden]) .is-usage input";
    const switchBack = element(".plan-switch button") + ".click()";
    const before = await repo.getById(id);
    const counts = "[window.attempts.length,window.prompts.length]";
    const prior = await evaluate(counts);
    await fill(usage, "");
    await evaluate(switchBack);
    await has("缺少数量/用量");
    assert.ok((await evaluate(selected)).includes("春季加内衬"));
    assert.deepEqual(await evaluate(counts), prior, "no write or confirmation before a local correction");
    assert.equal(await evaluate("!!document.querySelector('.plan-save')"), false);
    assert.equal((await repo.getById(id)).version, before.version);
    await screen("quote-retry-trim-usage");
    await fill(usage, "2.5");
    await evaluate(switchBack);
    const switched = selected + "?.includes('基础价格')";
    await until("!!document.querySelector('.plan-save') || " + switched, "save the corrected plan");
    if (await evaluate("!!document.querySelector('.plan-save')")) {
      assert.equal(await evaluate("document.querySelectorAll('.plan-save input:checked').length"), 0);
      await click("保存并切换到基础价格", ".plan-save");
    }
    await until(switched, "switch after saving the corrected usage");
    const saved = await repo.getById(id);
    const plans = saved.quote.revisions[0].priceVersions;
    assert.equal(Number(plans.find(plan => plan.id === base.id).trims[0].usage), 1);
    assert.equal(Number(plans.find(plan => plan.shortName === "加内衬").trims[0].usage), 2.5);
    assert.equal(await evaluate("window.attempts.length"), prior[0] + 1);
    assert.equal(await evaluate("document.body.innerText.includes('版本操作未确认')"), false);
    assert.deepEqual(errors, []);
  });
});
