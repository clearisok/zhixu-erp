import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.ts";
import { createTrustedQuoteService } from "../quotes/service.ts";
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.ts";
import { commitSaleAdjustment, previewSaleAdjustment } from "../sales-orders/sale-adjustment-service.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { createColorQuoteExample } from "./next-quote-color-fixture.ts";

test("Next keeps a single contract with different price plans per color through matching and revision", { timeout: 120000 }, async t => {
  const previous = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = previous;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING");
  await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-buyer','quote.view'),('drill-buyer','commercial.sale.view') ON CONFLICT DO NOTHING");
  const actor = await loadExistingBootstrapActor(f.pool, "demo");
  const { quoteId, revisionId: originalId, orderId, unpricedId } = await createColorQuoteExample(f.pool, actor);
  const original = await readOrderCommercialState(f.pool, orderId);
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
    const click = async (name, within = "body") => {
      const el = `[...document.querySelectorAll('${within} button')].find(b=>b.offsetWidth && !b.disabled && b.innerText.trim()===${JSON.stringify(name)})`;
      await until("!!" + el, name);
      await evaluate(el + ".click()");
    };
    const size = width => command("Emulation.setDeviceMetricsOverride",
      { width, height: width < 600 ? 844 : 960, deviceScaleFactor: 1, mobile: width < 600 });
    const select = name => `document.querySelector('select[aria-label="${name}价格方案"]')`;
    async function assign(name, plan) {
      await evaluate(`(() => {
        const x=${select(name)};
        x.value=[...x.options].find(o=>o.text.startsWith('${plan}')).value;
        x.dispatchEvent(new Event("change",{bubbles:true}));
      })()`);
    }
    const chooseQuote = async (color = "粉色") => {
      const found = `[...document.querySelectorAll('.oc-source-table tr')].find(r=>r.innerText.includes('${quoteId}'))`;
      await until("!!" + found, "price source");
      await evaluate(found + ".querySelector('button').click()");
      await has("本次计价交期");
      await until("!!" + select(color), "two color selectors");
    };
    await size(1440);
    await login("planner");
    try {
      await visit("/order-center/server-detail?id=" + unpricedId);
      await click("维护来源");
      await chooseQuote();
      assert.equal(await evaluate(select("粉色") + ".value"), "");
      await assign("统一", "素色");
      await assign("藏青*奶白", "彩条");
      await has("已匹配 2 / 2 色");
      assert.equal(await evaluate(select("粉色") + ".selectedOptions[0].text"), "素色");
      assert.equal(await evaluate(select("统一") + ".value"), "");
      await screen("color-match");
      await size(390);
      await screen("color-match-mobile");
      await size(1440);
      await click("预览来源与价格");
      await has("49,000.00");
      await has("31,000.00");
      await has("18,000.00");
      await screen("color-preview");
      await evaluate(`(() => {
        const x=document.querySelector('.oc-source-form textarea');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(x,'逐色确认');
        x.dispatchEvent(new Event('input',{bubbles:true}));
      })()`);
      await click("确认维护来源");
      await has("报价来源和订单价格已保存");
      await until("document.querySelectorAll('table[aria-label=已采用的逐色价格] tbody tr').length===2", "saved plans shown together");
      const saved = (await readOrderCommercialState(f.pool, unpricedId)).current;
      assert.deepEqual(Object.fromEntries(saved.lines.map(l => [l.colorName, [l.priceVersionName, Number(l.quantity), Number(l.salePrice)]])),
        { "粉色": ["素色", 1000, 31], "藏青*奶白": ["彩条", 500, 36] });
      const prices = () => f.request("planner","quotes/fx-event",{ action: "v5.priceSummary", quoteId, includeOrders: true });
      const prior = (await prices()).groups.filter(g => g.current);
      const confirmed = groups => groups.map(g => g.rows[0].confirmed === null ? null : Number(g.rows[0].confirmed));
      assert.deepEqual(confirmed(prior).sort(), [31,36]);
      await visit("/quote-center/detail?id=" + quoteId + "&prices=1&group=" + originalId + "&row=" + prior[0].rows[0].id);
      await click("维护报价版本");
      await click("更新报价版本");
      await click("更新");
      await click("复制后更新");
      await has("已选 2 / 2 单");
      const matching = "document.querySelector('.qr-order table[aria-label=\"DEMO-150 逐色价格方案\"]')";
      const rows = await evaluate(`[...${matching}.tBodies[0].rows].map(r=>[...r.cells].map(c=>c.innerText))`);
      assert.deepEqual(rows.sort(), [["粉色", "1,000 件", "素色"], ["藏青*奶白", "500 件", "彩条"]].sort());
      const other = "document.querySelector('.qr-order table[aria-label=\"DEMO-150-B 逐色价格方案\"]').closest('section').querySelector('input')";
      await evaluate(other + ".click()");
      await has("已选 1 / 2 单");
      await screen("color-follow");
      await size(390);
      await until("innerWidth===390 && document.querySelector('.qr-order-list').scrollWidth <= document.querySelector('.qr-order-list').clientWidth", "no clipped color columns");
      await screen("color-follow-mobile");
      await size(1440);
      await evaluate("document.querySelector('.qc-revision-update-form .qc-select-trigger').click()");
      await click("面料价格变化");
      await evaluate("document.querySelector('.qc-modal input[aria-label=\"报价简称\"]').focus()");
      await command("Input.insertText", { text: "换面料" });
      await click("确认创建新报价版本");
      await until("document.querySelector('.qe-flow [aria-current=page]')?.innerText==='基础资料'", "open the new revision");
      const summary = await prices();
      const current = summary.groups.filter(g => g.current);
      assert.deepEqual(confirmed(current), [null,null]);
      assert.deepEqual(confirmed(summary.groups.filter(g => g.revisionId === originalId)).sort(), [31,36]);
      const freshId = current[0].revisionId;
      assert.notEqual(originalId, freshId);
      assert.match(await evaluate("document.querySelector('.qe-facts').innerText"), /待客户确认/);
      const url = new URL(await evaluate("location.href"));
      assert.equal(url.searchParams.get("group"), freshId);
      for (const key of ["row","revision","plan"]) assert.equal(url.searchParams.has(key), false);
      await visit(url.pathname + url.search);
      await until("!!document.querySelector('.qe-flow')", "fresh sheet after reload");
      await click("基础资料", ".qe-flow nav");
      await until("document.querySelector('.qe-facts')?.innerText.includes('待客户确认')", "fresh revision stays pending on reload");
      await screen("new-revision-base");
      const backToVersions = "document.querySelector('button[aria-label=返回报价版本与价格]')";
      const summaries = "[...document.querySelectorAll('.lv-summary')].map(row => row.innerText)";
      const confirmable = "[...document.querySelectorAll('.lv-plan')].filter(row => row.innerText.includes('确认价格')).map(row=>row.getAttribute('aria-label'))";
      const eligibleOrders = "[...document.querySelectorAll('.lv-order')].filter(row=>row.innerText.includes('采用新版价格'))";
      async function fillConfirmation(label, text) {
        const el = `document.querySelector('.qp-action input[aria-label="${label}"]')`;
        await until("!!" + el, label);
        await evaluate(el + ".select()");
        await command("Input.insertText", { text });
        await until(el + ".value===" + JSON.stringify(text), label);
      }
      const active = "document.querySelector('.lv-revisions button[aria-pressed=true]')?.innerText";
      await evaluate(backToVersions + ".click()");
      await until(summaries + ".length===2", "return from new revision");
      assert.match(await evaluate(active), /换面料/);
      assert.ok(await evaluate(summaries + ".every(text=>text.includes('待确认') && text.includes('报价') && text.includes('成本价') && text.includes('确认价'))"));
      assert.deepEqual((await evaluate(confirmable)).sort(), ["素色","彩条"].sort());
      const metrics = "[...document.querySelectorAll('.lv-plan')].map(plan=>Object.fromEntries([...plan.querySelectorAll('.lv-summary .lv-value')].map(item=>[item.firstChild.innerText, item.lastChild.firstChild.textContent])))";
      assert.ok((await evaluate(metrics)).every(m => m["单件差额"] === "—" && m["确认价"] === "—"));
      await screen("new-revision-pending");
      await size(390);
      await until("innerWidth===390 && document.documentElement.scrollWidth<=innerWidth", "phone revision fits");
      await screen("new-revision-mobile");
      await size(1440);
      await evaluate("document.querySelector('.lv-revisions button[aria-pressed=false]').click()");
      await until(summaries + ".every(text=>text.includes('已确认'))", "previous revision keeps its confirmations");
      assert.deepEqual(await evaluate(confirmable), []);
      await evaluate("document.querySelector('.lv-revisions button[aria-pressed=false]').click()");
      await click("维护报价版本");
      await until("!!document.querySelector('.qe-flow')", "open unconfirmed sheet again");
      assert.deepEqual(summary.orders.filter(o=>o.followUp).map(o=>o.id), [orderId]);
      const linked = summary.orders.find(o=>o.id===orderId);
      await click("关联订单");
      const row = `[...document.querySelectorAll('.qo-orders tr')].find(r=>r.innerText.includes('${linked.number}'))`;
      await until("!!" + row, "matched contract for repricing");
      await screen("color-linked");
      await evaluate(row + ".querySelector('button').click()");
      await chooseQuote();
      await until(select("粉色") + ".selectedOptions[0]?.text.includes('素色') && " +
        select("藏青*奶白") + ".selectedOptions[0]?.text.includes('彩条')", "inherited both colors");
      await screen("color-inherited");
      assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText==='预览来源与价格').disabled"), true);
      assert.deepEqual(await readOrderCommercialState(f.pool, orderId), original);
      await click("关闭", ".oc-color-matching");
      await click("放弃并关闭");
      const solid = summary.groups.find(g => g.current && g.name === "素色");
      const service = createTrustedQuoteService(f.pool);
      await visit("/quote-center/detail?id=" + quoteId + "&prices=1&view=board&group=" + freshId + "&row=" + solid.rows[0].id);
      await click("确认价格", '.lv-plan[aria-label="素色"]');
      await fillConfirmation("客户确认价（¥ / 件）", "32");
      await fillConfirmation("确认依据", "素色核价");
      const allowException = async () => {
        const choice = "document.querySelector('.qc-first-check input[type=checkbox]')";
        await until("!!" + choice, "warn before locking unreviewed plans");
        assert.ok(await evaluate("document.querySelector('.qc-first-check').innerText.includes('彩条')"));
        const disabled = "[...document.querySelectorAll('.qp-action button')].find(b=>b.innerText==='确认并留档').disabled";
        assert.ok(await evaluate(disabled));
        await evaluate(choice + ".click()");
        assert.ok(await evaluate(disabled));
        await fillConfirmation("例外原因", "客户已接受按当前用料锁版");
      };
      await allowException();
      await click("确认并留档");
      await until(summaries + ".some(text=>text.includes('素色') && text.includes('已确认'))", "solid confirmed independently");
      assert.deepEqual(await evaluate(confirmable), ["彩条"]);
      const compared = await evaluate(metrics);
      const ready = compared.find(m => m["确认价"] === "¥32.00");
      assert.equal(ready["单件差额"], "+¥" + (32 - solid.rows[0].estimateTotal).toFixed(2));
      assert.equal(ready["报价"], "¥" + Number(solid.rows[0].quoted).toFixed(2));
      assert.equal(ready["成本价"], "¥" + solid.rows[0].estimateTotal.toFixed(2));
      assert.ok(compared.some(m => m["确认价"] === "—" && m["单件差额"] === "—"));
      await screen("plan-price-comparison");
      await click("成本明细", '.lv-plan[aria-label="素色"]');
      await until("!!document.querySelector('.pe-view')", "read-only plan cost");
      await click("关闭", ".qc-modal footer");
      assert.equal(await evaluate(eligibleOrders + ".length"), 0);
      assert.match(await evaluate(active), /换面料/);
      assert.equal(await evaluate("document.body.innerText.includes('该价格已变化')"), false);
      assert.equal(await evaluate("new URL(location.href).searchParams.has('row')"), false);
      assert.equal(await evaluate("new URL(location.href).searchParams.get('view')"), "board");
      await screen("plan-confirm-partial");
      await size(390);
      await until("innerWidth===390 && document.documentElement.scrollWidth<=innerWidth", "phone confirmation fits");
      await screen("plan-confirm-phone");
      await size(1440);
      await click("确认价格", '.lv-plan[aria-label="彩条"]');
      await until("!!document.querySelector('.qp-action input')", "striped plan confirmation");
      assert.match(await evaluate("document.querySelector('.qp-action header').innerText"), /彩条/);
      await screen("plan-confirm-review");
      await click("取消", ".qp-action");
      assert.deepEqual(await evaluate(confirmable), ["彩条"]);
      await login("buyer");
      await visit("/quote-center/detail?id=" + quoteId + "&prices=1");
      await until(summaries + ".some(text=>text.includes('彩条') && text.includes('待确认'))", "read-only pending price");
      assert.deepEqual(await evaluate(confirmable), []);
      await login("planner");
      assert.deepEqual(await readOrderCommercialState(f.pool, orderId), original);
      assert.deepEqual(confirmed((await prices()).groups.filter(g => g.current)).sort(), [32,null]);
      await visit("/order-center/server-detail?id=" + f.secondary);
      await click("维护来源");
      await chooseQuote("墨黑");
      assert.equal(await evaluate(select("墨黑") + ".value"), "");
      assert.equal(await evaluate(select("松绿") + ".value"), "");
      await assign("墨黑", "素色");
      await assign("松绿", "彩条");
      await click("暂存方案选择");
      await has("已暂存方案选择，尚未采用价格。");
      await click("继续上次暂存的报价选择");
      await has("本次计价交期");
      assert.equal(await evaluate(select("墨黑") + ".selectedOptions[0].text"), "素色");
      assert.equal(await evaluate(select("松绿") + ".selectedOptions[0].text"), "彩条 · 待确认");
      assert.equal((await readOrderCommercialState(f.pool, f.secondary)).current, null);
      await click("关闭", ".oc-color-matching");
      await click("放弃并关闭");
      await click("维护来源");
      await has("继续上次暂存的报价选择");
      await has("搜索报价");

      // Only DEMO-150 followed this revision. Neither confirming the last plan
      // nor opening its comparison should change any commercial version.
      await visit("/quote-center/detail?id=" + quoteId + "&prices=1&group=" + freshId);
      await click("确认价格", '.lv-plan[aria-label="彩条"]');
      await fillConfirmation("客户确认价（¥ / 件）", "33.70");
      await fillConfirmation("确认依据", "彩条核价");
      await click("确认并留档");
      await until(eligibleOrders + ".length===1", "only the order following both confirmed plans is eligible");
      assert.ok(await evaluate(eligibleOrders + "[0].innerText.includes(" + JSON.stringify(linked.number) + ")"));
      await screen("follow-up-ready");
      const solidPrice = (await prices()).groups.find(g => g.current && g.name === "素色").rows[0].id;
      await visit("/quote-center/detail?id=" + quoteId + "&prices=1&view=board&group=" + freshId + "&row=" + solidPrice);
      await until(eligibleOrders + ".length===1", "a board price link keeps following orders reachable");
      const line = color => `[...document.querySelectorAll('.lv-adopt-line')].find(r=>r.innerText.includes('${color}'))`;
      const totals = "document.querySelector('.lv-adopt-totals')?.innerText";
      const confirm = "[...document.querySelectorAll('.lv-adopt button')].find(b=>b.innerText.trim()==='确认采用')";
      const phoneFits = "innerWidth===390 && !!document.querySelector('.lv-adopt-totals') && " +
        "[...document.querySelectorAll('.lv-adopt, .lv-adopt .qc-modal-body, .lv-adopt table, .lv-adopt-line, .lv-adopt-totals')]" +
        ".every(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1)";
      const deal = state => Object.fromEntries(state.current.lines.map(l =>
        [l.colorName, [l.priceVersionName, Number(l.baseSalePrice), Number(l.salePrice)]]));
      async function adopt(fromReplacement = false) {
        await click("确认采用", ".lv-adopt");
        if (fromReplacement) {
          await until("!!" + row + " && " + row + ".innerText.includes('34.7') && !(" +
            row + ".querySelector('input').checked)", "the parent list shows new prices and clears the stale selection");
          await click("关闭", ".qo-prices footer");
        }
        await until("!document.querySelector('.lv-adopt') && document.querySelectorAll('.lv-order').length===2 && " +
          eligibleOrders + ".length===0", "adoption removed the offer after refreshing both orders");
        assert.deepEqual((await readOrderCommercialState(f.pool, unpricedId)).current, saved);
        return readOrderCommercialState(f.pool, orderId);
      }
      await click("采用新版价格", ".lv-order");
      await until(totals + "?.includes('48,850.00')", "proposed total for both colors");
      assert.match(await evaluate("document.querySelector('.lv-adopt-table thead').innerText"), /单价变化/);
      assert.match(await evaluate(line("粉色") + ".innerText"), /原工价.*USD 2\.00.*新版工价.*USD 2\.00/s);
      assert.match(await evaluate(totals), /49,000\.00/);
      assert.match(await evaluate(totals), /[−-]\s*¥150\.00/);
      for (const [color, oldPrice, newPrice] of [["粉色", "31.00", "32.00"], ["藏青*奶白", "36.00", "33.70"]]) {
        const values = await evaluate(line(color) + ".innerText");
        assert.ok(values.includes("¥" + oldPrice) && values.includes("¥" + newPrice), values);
      }
      await screen("follow-up-compare");
      await size(390);
      await until(phoneFits, "phone shows the full comparison without horizontal overflow");
      await screen("follow-up-compare-mobile");
      await click("取消", ".lv-adopt");
      assert.deepEqual(await readOrderCommercialState(f.pool, orderId), original);
      await size(1440);
      await click("采用新版价格", ".lv-order");
      const adopted = await adopt();
      assert.equal(adopted.version, original.version + 1);
      assert.equal(adopted.current.revisionId, freshId);
      assert.deepEqual(deal(adopted), { "粉色": ["素色", 32, 32], "藏青*奶白": ["彩条", 33.7, 33.7] });
      await screen("follow-up-applied");

      // Give both colors an order-specific discount before the next revision.
      const rule = { kind: "amount", value: "-1" };
      const change = (await previewSaleAdjustment(f.pool, actor, { rule, items: [{ salesOrderId: orderId }] })).items[0];
      assert.equal(change.status, "ready");
      await commitSaleAdjustment(f.pool, actor, {
        requestId: randomUUID(), reason: "客户单独议价", rule,
        items: [{ salesOrderId: orderId, expectedVersion: change.expectedVersion, fingerprint: change.fingerprint }],
      });
      const negotiated = await readOrderCommercialState(f.pool, orderId);
      assert.deepEqual(deal(negotiated), { "粉色": ["素色", 32, 31], "藏青*奶白": ["彩条", 33.7, 32.7] });

      // A subsequent opt-out leaves this contract on the last revision it followed.
      async function revise(source, shortName, ids) {
        const revisionId = source.quote.defaultRevisionId;
        const { orders, token } = await f.request("planner", "quotes/fx-event", {
          action: "v5.revisionOrders", quoteId, revisionId,
        });
        assert.ok(orders.some(o => o.id === f.secondary && o.kind === "intent"));
        return service.versionWorkflow(actor, quoteId, {
          action: "revision.create", expectedVersion: source.version, sourceRevisionId: revisionId,
          reason: "面料价格变化", shortName, note: shortName, followOrders: { token, ids },
        });
      }
      const followed = await revise(await service.getById(quoteId), "换里布", [f.secondary, orderId]);
      const latest = await revise(followed, "换主料", [orderId]);
      const target = followed.quote.revisions.at(-1);
      assert.notEqual(target.revisionId, latest.quote.defaultRevisionId);
      await visit("/order-center/server-detail?id=" + f.secondary);
      await click("维护来源");
      await click("跟进 " + target.revisionLabel);
      await has("本次计价交期");
      assert.equal(await evaluate("document.querySelector('.oc-color-matching select.qc-control').value"), target.revisionId);
      assert.equal(await evaluate(select("墨黑") + ".selectedOptions[0].text"), "素色 · 待确认");
      assert.equal(await evaluate(select("松绿") + ".selectedOptions[0].text"), "彩条 · 待确认");
      assert.equal((await readOrderCommercialState(f.pool, f.secondary)).current, null);
      await visit("/quote-center/detail?id=" + quoteId + "&prices=1&group=" + target.revisionId);
      await until(summaries + ".length===2", "past revision with pending plans");
      assert.deepEqual(await evaluate(confirmable), []);
      await evaluate("document.querySelector('.lv-revisions button').click()");
      for (const name of ["彩条", "素色"]) {
        await click("确认价格", '.lv-plan[aria-label="' + name + '"]');
        await fillConfirmation("客户确认价（¥ / 件）", name === "素色" ? "33" : "34.70");
        await fillConfirmation("确认依据", name + "确认");
        if (name === "彩条") await allowException();
        await click("确认并留档");
        await until(summaries + ".some(text=>text.includes('" + name + "') && text.includes('已确认'))", name + " saved");
        if (name === "彩条") assert.equal(await evaluate(eligibleOrders + ".length"), 0);
      }
      assert.deepEqual(await evaluate(confirmable), []);
      assert.deepEqual(await readOrderCommercialState(f.pool, orderId), negotiated);
      await screen("plan-confirm-done");
      // Matching the same quote, revision and colors must open the exact
      // adoption review even from the otherwise general source replacement.
      await click("议价与改配");
      await until("!!" + row, "negotiated order in source replacement");
      await evaluate(row + ".querySelector('input').click()");
      await until(row + ".querySelector('input').checked", "select the order before changing its price");
      await evaluate(row + ".querySelector('button').click()");
      await chooseQuote();
      await until(select("粉色") + ".selectedOptions[0]?.text.includes('素色') && " +
        select("藏青*奶白") + ".selectedOptions[0]?.text.includes('彩条')", "inherited negotiated colors");
      await click("预览来源与价格", ".oc-color-matching");
      await until(totals + "?.includes('47,350.00')", "same mapping opens a negotiated adoption review");
      assert.equal(await evaluate("document.querySelectorAll('.lv-adopt-line [role=radiogroup]').length"), 2);
      assert.equal(await evaluate(confirm + ".disabled"), true);
      await click("取消", ".lv-adopt");
      await until("!!" + select("粉色"), "preserve source selection when cancelling adoption");
      await assign("粉色", "彩条");
      await click("预览来源与价格", ".oc-color-matching");
      await until("document.querySelector('.oc-color-matching [role=alert]')?.innerText.includes('重置')", "remapping warns before clearing negotiated prices");
      const warning = await evaluate("document.querySelector('.oc-color-matching [role=alert]').innerText");
      assert.ok(warning.includes("粉色") && warning.includes("藏青*奶白"));
      await click("上一步", ".oc-color-matching footer");
      await until("!!" + select("粉色"), "adjust the selected colors");
      await assign("粉色", "素色");
      assert.deepEqual(await readOrderCommercialState(f.pool, orderId), negotiated);
      await click("预览来源与价格", ".oc-color-matching");
      await until(totals + "?.includes('47,350.00')", "the old total reflects both negotiated prices");
      const choose = async (color, label) => {
        const option = `[...${line(color)}.querySelectorAll('label')].find(l=>l.innerText.includes('${label}'))`;
        await until("!!" + option + " && !" + option + ".querySelector('input').disabled", label);
        await evaluate(option + ".click()");
        await until(option + "?.querySelector('input')?.checked", color + " " + label);
      };
      assert.equal(await evaluate("document.querySelectorAll('.lv-adopt-line input:checked').length"), 0);
      assert.equal(await evaluate(confirm + ".disabled"), true);
      await screen("follow-up-choices");
      await choose("粉色", "保留差额");
      assert.equal(await evaluate(confirm + ".disabled"), true);
      await choose("藏青*奶白", "采用确认价");
      await until(totals + "?.includes('49,350.00') && !" + confirm + ".disabled", "mixed choices repriced as one order");
      assert.match(await evaluate(totals), /\+\s*¥2,000\.00/);
      assert.deepEqual(await readOrderCommercialState(f.pool, orderId), negotiated);
      await screen("follow-up-chosen");
      await size(390);
      await until(phoneFits, "phone shows negotiated choices without horizontal overflow");
      await screen("follow-up-chosen-mobile");
      const mixed = await adopt(true);
      assert.equal(mixed.version, negotiated.version + 1);
      assert.equal(mixed.current.revisionId, latest.quote.defaultRevisionId);
      assert.deepEqual(deal(mixed), { "粉色": ["素色", 33, 32], "藏青*奶白": ["彩条", 34.7, 34.7] });
      assert.deepEqual(errors, []);
    } catch (error) {
      t.diagnostic(await evaluate("document.body.innerText.slice(-550)"));
      await screen("color-failure");
      throw error;
    }
  });
});
