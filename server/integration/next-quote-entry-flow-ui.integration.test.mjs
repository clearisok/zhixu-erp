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
    const actionOrder = new Map();
    const atEdge = async bottom => evaluate(`(async () => {
      const view = document.querySelector('.ops-workspace');
      view.scrollTo({top: ${bottom ? "view.scrollHeight" : "0"}, behavior:'instant'});
      await document.fonts.ready;
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return view.scrollTop;
    })()`);
    async function capture(step) {
      if (process.env.WEAVEOPS_DRILL_EVIDENCE === "1") {
        await until("!document.querySelector('.qc-toast')", "unobstructed editor capture");
      }
      for (const width of [1440, 390]) {
        await resize(width);
        await atEdge(false);
        await until("[...document.querySelectorAll('.qe-flow, .qe-amounts, .qe-context, .plan-tools, .ws-mix')].every(n => n.scrollWidth <= n.clientWidth + 1)",
          "entry controls fit " + width);
        if (step === "cost") {
          const tools = await evaluate(`(() => {
            const buttons = [...document.querySelectorAll('.plan-tools button')];
            const [compare, settings, edit] = buttons.map(b => b.getBoundingClientRect());
            return {
              labels: buttons.map(b => b.innerText.trim()),
              aligned: settings.left >= compare.right && edit.left >= settings.right &&
                Math.abs(settings.top + settings.height/2 - edit.top - edit.height/2) < 3,
            };
          })()`);
          assert.deepEqual(tools.labels, ["对比方案", "成本设置", "编辑春季加内衬"]);
          assert.ok(tools.aligned, "settings precedes edit at " + width);
        }
        await screen("entry-" + step + "-" + width);
        const scroll = await atEdge(true);
        if (step !== "base") assert.ok(scroll > 0, "scrolled through the long editor");
        const header = await evaluate(`(() => {
          const heading = document.querySelector('.ops-topbar-heading');
          const tabs = [...document.querySelectorAll('.qe-flow nav button')];
          const actions = [...document.querySelectorAll('.qc-quote-header-controls button')].filter(b=>b.offsetWidth);
          const visible = el => {
            const box = el.getBoundingClientRect();
            return box.top >= -1 && box.bottom <= innerHeight && box.left >= -1 && box.right <= innerWidth + 1;
          };
          const reachable = tab => {
            const box = tab.getBoundingClientRect();
            return visible(tab) && !tab.disabled && tab.contains(document.elementFromPoint(box.x + box.width/2, box.y + box.height/2));
          };
          const labels = actions.map(b=>b.innerText.trim() || b.getAttribute('aria-label'));
          const customer = actions[labels.indexOf('客户确认')]?.getBoundingClientRect();
          const order = actions[labels.indexOf('关联订单')]?.getBoundingClientRect();
          return {
            heading: visible(heading) ? heading.innerText : "",
            tabs: tabs.filter(reachable).map(b=>b.innerText.trim()),
            labels,
            aligned: actions.every(visible) && customer && order && order.left >= customer.right &&
              order.left - customer.right <= 24 && Math.abs(customer.y+customer.height/2-order.y-order.height/2) < 3,
            quick: [...document.querySelectorAll('button,summary')].some(b=>b.offsetWidth &&
              (b.innerText + b.getAttribute('aria-label')).includes('快速导航')),
          };
        })()`);
        assert.match(header.heading, /SK-222/);
        assert.match(header.heading, /双层百褶短裙/);
        assert.deepEqual(header.tabs, ["基础资料", "成本", "报价"], "all pages reachable after scrolling " + width);
        assert.equal(header.quick, false);
        assert.ok(header.aligned, JSON.stringify(header));
        assert.equal(header.labels.indexOf("关联订单"), header.labels.indexOf("客户确认") + 1);
        if (step === "base") actionOrder.set(width, header.labels);
        else assert.deepEqual(header.labels, actionOrder.get(width), "same toolbar on " + step + " " + width);
        if (step === "cost") await screen("entry-scrolled-" + width);
      }
      await resize(1440);
      await atEdge(false);
    }
    const active = "document.querySelector('.qe-flow [aria-current=page]')?.textContent";
    const switchPage = async label => {
      await click(label, ".qe-flow nav");
      await until(active + "===" + JSON.stringify(label), "open " + label);
    };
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
      assert.equal(await evaluate("!!" + button("客户确认", ".qc-quote-header-controls")), false);
      assert.equal(await evaluate("!!" + pricing), false);
      await fill("#quote-section-base-info input[placeholder=请输入简短报价说明]", note);
      await capture("base");
      await click("下一步，填写成本", ".qe-flow");
      await until(active + "==='成本'", "cost step");
      const {quote: saved, version: baseVersion} = await repo.getById(quoteId);
      const revision = saved.revisions.find(r => r.revisionId === saved.defaultRevisionId);
      assert.equal(revision.baseInfo.note, note);
      const added = revision.priceVersions.find(p => p.shortName === name);
      assert.ok(added && added.id !== original.priceVersionId);
      assert.equal(await evaluate("!!" + pricing), false);
      await fill("#quote-section-labor .qc-labor-fields label:first-child input", "2.65");
      const total = "document.querySelector('.ws-mix .qe-cost-total strong').textContent";
      const markup = ".qc-pricing-settings-modal input[aria-label=成本加成率]";
      assert.equal(await evaluate("document.body.innerText.includes('成本加成率')"), false);
      assert.equal(await evaluate("document.querySelectorAll('.ws-mix .ws-keys button').length"), 4);
      assert.ok(await evaluate("document.querySelector('.ws-mix .qe-cost-total small').innerText.includes('加成前')"));
      const originalTotal = await evaluate(total);
      await click("成本设置", ".plan-tools");
      await fill(markup, "7");
      await click("完成", ".qc-pricing-settings-modal");
      const liveTotal = await evaluate(total);
      assert.notEqual(liveTotal, originalTotal);
      await capture("cost");
      // A complete but still unreviewed draft must not be committed by opening the price page.
      await switchPage("报价");
      assert.equal(await evaluate("!!" + button("客户确认", ".qc-quote-header-controls")), false);
      assert.equal(await evaluate("!!document.querySelector('input[aria-label=报价加成率]:enabled')"), false);
      await switchPage("基础资料");
      await switchPage("成本");
      assert.equal((await repo.getById(quoteId)).version, baseVersion);
      assert.equal(await evaluate(total), liveTotal);
      await click("成本设置", ".plan-tools");
      await until("document.querySelector(" + JSON.stringify(markup) + ")?.value==='7'", "saved draft markup");
      await click("完成", ".qc-pricing-settings-modal");
      await click("保存成本，填写报价", ".qe-flow");
      await onlyThisPlanOr(active + "==='报价' && !!document.querySelector('.qe-amounts')");
      const current = groups => groups.find(g => g.priceVersionId === added.id);
      const costed = current(await summary());
      assert.equal(Number(costed.rows[0].labor), 2.65);
      const cost = costed.rows[0].estimateTotal;
      assert.ok(cost > original.rows[0].estimateTotal);
      assert.equal("¥" + cost.toFixed(2), liveTotal);
      const costText = "document.querySelector('.qe-amounts div b')?.textContent";
      await until(costText + "===" + JSON.stringify("¥" + cost.toFixed(2)), "saved cost in pricing");
      assert.ok(await evaluate("!!document.querySelector('.ws-mix .qe-amounts') && !document.querySelector('.qe-amounts input')"));
      await click("对比方案", ".plan-tools");
      await until("document.querySelector('.plan-table tbody')?.innerText.includes('已复核')", "saved plan cost comparison");
      const comparison = await evaluate("document.querySelector('.plan-table table').innerText");
      assert.ok(comparison.includes("¥" + cost.toFixed(2)));
      assert.match(comparison, /单件差额/);
      assert.match(comparison, /待确认/);
      if (process.env.WEAVEOPS_DRILL_EVIDENCE === "1")
        await until("!document.querySelector('.qc-toast')", "unobstructed cost action");
      for (const width of [1440, 390]) {
        await resize(width);
        await atEdge(false);
        assert.ok(await evaluate(`(() => {
          const actions = [...document.querySelectorAll('.qe-editor button')].filter(b => b.textContent.trim() === '配置成本');
          const cell = document.querySelector('.qe-amounts > div:first-child');
          if (actions.length !== 1 || !cell.contains(actions[0])) return false;
          const action = actions[0].getBoundingClientRect();
          const amount = cell.querySelector('b').getBoundingClientRect();
          const context = document.querySelector('.qe-context');
          const style = getComputedStyle(context);
          const available = context.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          return actions[0].contains(document.elementFromPoint(action.left + action.width / 2, action.top + action.height / 2)) &&
            action.top >= amount.bottom && action.height >= 24 && action.right <= innerWidth &&
            Math.abs(action.left - amount.left) < 2 && document.querySelector('.plan-table').clientWidth >= available - 2;
        })()`), "cost action below amount and full width comparison at " + width);
        await screen(width === 1440 ? "independent-cost-compare" : "cost-action-mobile");
      }
      await click("配置成本", ".qe-amounts");
      await until("document.querySelector('.pe-dialog')?.innerText.includes('加内衬')", "active plan cost");
      await click("关闭", ".pe-dialog");
      await until("!document.querySelector('.pe-dialog')", "close plan cost");
      await resize(1440);
      await click("收起对比", ".plan-tools");
      await click("报价设置", ".plan-tools");
      const rateInput = '.qc-pricing-settings-modal input[aria-label="USD/CNY 汇率"]';
      const rate = costed.rows[0].rate;
      const saleText = "document.querySelector('.qe-sale').textContent";
      const oldSale = await evaluate(saleText);
      await fill(rateInput, String(Number(rate) + 1));
      await click("完成", ".qc-pricing-settings-modal");
      assert.notEqual(await evaluate(saleText), oldSale);
      assert.ok(Number((await evaluate(costText)).replace("¥", "")) > cost);
      assert.equal(current(await summary()).rows[0].estimateTotal, cost, "draft rate cannot change saved costs");
      await screen("draft-rate");
      await click("报价设置", ".plan-tools");
      await fill(rateInput, rate);
      const quoteMarkup = ".qc-pricing-settings-modal input[aria-label=报价加成率]";
      await fill(quoteMarkup, "18");
      await click("完成", ".qc-pricing-settings-modal");
      assert.equal(await evaluate(costText), "¥" + cost.toFixed(2));
      await capture("price");
      await switchPage("成本");
      await until("!!document.querySelector('.qe-cost-review')", "independent saved cost");
      await switchPage("报价");
      await click("报价设置", ".plan-tools");
      await until("document.querySelector(" + JSON.stringify(quoteMarkup) + ")?.value==='18'", "draft sales markup");
      await click("完成", ".qc-pricing-settings-modal");
      assert.equal(current(await summary()).rows[0].markup, costed.rows[0].markup);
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
      await switchPage("成本");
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
