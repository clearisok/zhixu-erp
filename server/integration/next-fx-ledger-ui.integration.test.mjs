import { randomUUID } from "node:crypto";
import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.ts";
import {
  previewClosingMonthMove,
  executeClosingMonthMove,
  readOrderClosingMonthPlan,
} from "../closing/month-plan-service.ts";
import { previewClosingCommand, executeClosingCommand } from "../closing/service.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next V5 price rows, transfer, order review, full quote and first adoption", { timeout: 170000 }, async (t) => {
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    delete process.env.WEAVEOPS_FX_LEDGER;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query(
    "INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING",
  );
  await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-buyer','quote.view') ON CONFLICT DO NOTHING");
  await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-finance','closing.edit') ON CONFLICT DO NOTHING");
  // A distinct, synthetic reporting month isolates one adopted order. Changing
  // this assignment must never move the contract's FX pricing date.
  const actor = await loadExistingBootstrapActor(f.pool, "demo");
  const plan = (await readOrderClosingMonthPlan(f.pool, actor, f.primary)).plan;
  const move = await previewClosingMonthMove(f.pool, actor, {
    action: "move_months",
    orderId: f.primary,
    expectedVersion: plan.version,
    targetMonth: "2025-05",
    reason: "Synthetic finance fixture",
    selection: { mode: "whole" },
  });
  const m = await executeClosingMonthMove(f.pool, actor, {
    requestId: randomUUID(),
    intent: move.intent,
    previewHash: move.previewHash,
  });
  assert.equal(m.status, "applied");
  async function apply(intent) {
    const p = await previewClosingCommand(f.pool, actor, intent);
    const result = await executeClosingCommand(f.pool, actor, {
      requestId: randomUUID(),
      intent: p.intent,
      previewHash: p.previewHash,
    });
    assert.equal(result.status, "applied");
    return result;
  }
  const { periodId } = await apply({
    action: "create_period",
    month: "2025-05",
    taxRatePercent: "13",
    taxRateConfirmed: true,
    remark: "",
  });
  await apply({
    action: "sync_month_outputs",
    periodId,
    expectedPeriodVersion: 1,
    channels: { sales: true, work: false },
    reason: "Original sale",
  });
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
    const resize = async (width) => {
      await command("Emulation.setDeviceMetricsOverride", {
        width,
        height: width < 700 ? 844 : 960,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });
      await until("innerWidth===" + width, "viewport");
    };
    const el = (selector, text = "") =>
      "([...document.querySelectorAll(" +
      JSON.stringify(selector) +
      ")].find(b=>b.offsetWidth && b.innerText.includes(" +
      JSON.stringify(text) +
      ")))";
    async function click(selector, text = "") {
      const element = el(selector, text);
      await until("!!" + element + " && !" + element + ".disabled", text || selector);
      await evaluate(element + ".click()");
    }
    async function set(label, v) {
      const selector = 'input[aria-label^="' + label + '"]';
      await until("!!" + el(selector), label);
      await evaluate(
        "(()=>{const x=" +
          el(selector) +
          ";Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x," +
          JSON.stringify(v) +
          ");x.dispatchEvent(new Event('input',{bubbles:true}))})()",
      );
    }
    const open = async () => {
      await visit("/quote-center?view=board");
      await click(".wb-quote", "FX-670");
      await until("document.querySelector('.wp-grid')?.innerText.includes('大货让利')", "published short reason");
      assert.equal(await evaluate("document.querySelectorAll('.wp-grid tbody tr').length"), 1);
      assert.ok(await evaluate("document.querySelector('.wp-grid').innerText.includes('28.55')"));
      assert.doesNotMatch(await evaluate("document.querySelector('.wb-inspector').innerText"), /冬季交期重新确认|PRICE-2026|报价版本/);
      assert.ok(await evaluate("document.querySelector('.wb-quote[aria-pressed=true]').innerText.includes('28.55')"));
      await until("document.querySelector('.wb-feature img')?.naturalWidth>0 && document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.complete && i.naturalWidth>0)", "confirmed board images");
      await screen("board-price");
      await resize(390);
      await evaluate("document.querySelector('.wb-inspector').scrollIntoView({ block: 'center' })");
      await until("document.querySelector('.wb-feature img')?.naturalWidth>0", "mobile image");
      await screen("board-price-390");
      await resize(1440);
      await click(".wp-grid button", "调价 1 次");
      await until("document.querySelectorAll('.wp-records tr[data-selected]').length===2", "original and first adjustment");
      await click(".wp-records button", "原价");
      await until("document.querySelector('.wp-records tr[data-selected=true]').innerText.includes('29.00')", "original confirmation");
      await click(".wp-records button", "大货让利");
      await click(".wn-file-buttons button", "版本与价格");
      await has("查看报价单");
    };
    try {
      await resize(1440);
      await login("planner");
      await visit("/quote-center?view=board");
      await click('button[aria-label="更多报价操作"]');
      await click("button", "汇率事件");
      await click("button", "新增汇率调整");
      await set("目标汇率", "6.5");
      await set("成衣交期起始日", "2026-01-01");
      await set("调价原因", "大货批量让利");
      await has("最多 5 字");
      await set("补充说明", "冬季交期重新确认");
      await click('.fx5-transfer input[aria-label^="选择 "][aria-label*="FX-670"]');
      await click("button", "移入");
      await has("逐行确认");
      await screen("transfer");
      await set("客人确认价", "28.55");
      await set("凭据编号", "PRICE-2026-12-01");
      await click('input[aria-label^="确认提交 "]');
      await until(el("button", "预览影响") + ".disabled", "reject a long adjustment reason");
      await set("调价原因", "客户议价");
      await click("button", "预览影响");
      await has("客户议价");
      await has("冬季交期重新确认");
      await click("button", "返回修改");
      await set("调价原因", "大货让利");
      await click("button", "预览影响");
      await has("大货让利");
      await has("整单采用");
      await screen("preview");
      await click("button", "确认生效");
      await click("button", "确认并提交");
      await has("已生效，采用订单 1 单");
      await has("大货让利");
      await has("冬季交期重新确认");
      await screen("receipt");
      await click("button", "追加品牌和款号");
      await until("!!" + el('input[aria-label="调价原因"]'), "open a new append form");
      assert.equal(await evaluate(el('input[aria-label="调价原因"]') + ".value"), "");
      assert.equal(await evaluate(el('input[aria-label="补充说明"]') + ".value"), "");
      await click("button", "取消");
      await open();
      assert.equal(await evaluate("document.querySelectorAll('.fx5-page .lv-history li[data-focus=true]').length"), 1);
      assert.ok(await evaluate("document.querySelector('.fx5-page .lv-history li[data-focus=true]').innerText.includes('28.55')"));
      assert.equal(await evaluate("document.querySelectorAll('.lv-plan').length"), 1);
      assert.equal(await evaluate("document.querySelectorAll('.lv-history li').length"), 2);
      const values = await evaluate("[...document.querySelectorAll('.lv-summary .lv-value')].map(n=>[n.firstChild.innerText,n.lastChild.firstChild.textContent])");
      assert.deepEqual(values, [["成本价", "¥29.59"], ["报价", "¥29.55"], ["确认价", "¥28.55"], ["单件差额", "−¥1.04"]]);
      assert.match(await evaluate("document.querySelector('.lv-context').innerText"), /6\.50/);
      assert.ok(await evaluate("document.querySelector('.lv-context').innerText.includes('1 单在用')"));
      assert.match(await evaluate("document.querySelector('.lv-history').innerText"), /原价/);
      await until("document.querySelector('.lv-identity img')?.naturalWidth>0", "overview image");
      await screen("overview");

      await has("清除筛选");
      await click(".lv-order-actions > button.qc-button-text");
      await has("价格与交期");
      await screen("review");
      await click("button[aria-label^='关闭'][aria-label*='价格与交期']");
      await click(".lv-history li[data-focus=true] button", "查看报价单");
      await has("已生效价格");
      await has("客人确认价 ¥28.55");
      await screen("sheet");
      await click("button[aria-label='返回报价版本与价格']");
      await has("清除筛选");
      await resize(390);
      await until("document.querySelector('.lv-identity img')?.naturalWidth>0", "mobile overview image");
      await screen("overview-390");
      await resize(1440);
      await command("Page.setDownloadBehavior", { behavior: "deny" });
      await click(".lv-history li[data-focus=true] button", "价格依据");
      await has("面料");
      await has("其他费用");
      await click(".lv-modal button", "导出客户报价");
      await has("已生成");
      await visit("/quote-center?view=board");
      await click('button[aria-label="更多报价操作"]');
      await click("button", "批量客户报价");
      await click('[aria-label="选择 FX-670"]');
      await click("button", "生成客户报价 ZIP");
      await has("核对报价版本与价格");
      const pick = async (label, match) => {
        const selector = 'select[aria-label$="' + label + '"]';
        await until("!!" + el(selector), "select " + label);
        await evaluate(
          "(()=>{const x=" +
            el(selector) +
            ";x.value=[...x.options].find(o=>o.value&&o.innerText.includes(" +
            JSON.stringify(match) +
            ")).value;x.dispatchEvent(new Event('change',{bubbles:true}))})()",
        );
      };
      await pick("报价版本", "");
      await pick("价格", "28.55");
      await screen("file-choice");
      await click("button", "确认选价");
      await has("成功 1");
      await visit("/order-center/server-detail?id=" + f.secondary);
      await click("button", "维护来源");
      await has("选择报价");
      await until("!!" + el(".oc-source-table tr", "FX-670"), "pricing quote");
      await evaluate(el(".oc-source-table tr", "FX-670") + ".querySelector('button').click()");
      await has("本次计价交期");
      await has("28.55");
      await screen("order-choice");
      await click("button", "预览来源与价格");
      await has("整单成交");
      await screen("order-confirm");
      await evaluate(
        `(()=>{const el=document.querySelector('.oc-source-form textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'客户确认后接单');el.dispatchEvent(new Event('input',{bubbles:true}))})()`,
      );
      await click("button", "确认维护来源");
      await has("报价来源和订单价格已保存");
      const linked = await f.pool.query(
        "SELECT actual_sale_price::text AS sale,p.rate::text AS rate FROM sales_order_commercial_lines l JOIN quote_fx_adoptions a ON a.line_id=l.id JOIN quote_fx_prices p ON p.id=a.price_id WHERE l.sales_order_id=$1",
        [f.secondary],
      );
      assert.deepEqual(linked.rows, [
        { sale: "28.55", rate: "6.5" },
        { sale: "28.55", rate: "6.5" },
      ]);
      await login("finance");
      await visit("/closing-center?year=2025");
      await click("button","管理 2025-05");
      await click(".sc-channel-options input");
      await evaluate(
        `(()=>{const x=document.querySelector('textarea[aria-label="月份操作原因"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(x,'核对本月成交版本');x.dispatchEvent(new Event('input',{bubbles:true}))})()`,
      );
      await click("button", "预览操作");
      await until("!!document.querySelector('table[aria-label=成衣销售产值核对]')", "monthly delta");
      await has("28.55");
      await screen("finance");
      assert.equal(await evaluate("(()=>{const n=document.querySelector('.sc-sale-deltas');return n.scrollWidth<=n.clientWidth+1||[n.clientWidth,n.scrollWidth,getComputedStyle(n.firstChild).minWidth]})()"),true);
      await click("button", "确认执行");
      await until("!document.body.innerText.includes('核对原请求') && !document.querySelector('table[aria-label=成衣销售产值核对]')", "finance confirmation");
      assert.equal(
        (
          await f.pool.query(
            "SELECT count(*)::int n FROM server_closing_allocation_versions WHERE sale_price=28.55 AND period_id=$1",
            [periodId],
          )
        ).rows[0].n,
        2,
      );
      await login("buyer");
      await visit("/quote-center/detail?id=FX-670&prices=1");
      await has("查看报价单");
      assert.equal(await evaluate("document.body.innerText.includes('28.55')"), false);
      await screen("no-prices");
      assert.deepEqual(errors, []);
    } catch (e) {
      t.diagnostic(await evaluate("document.body.innerText.slice(-760)"));
      await screen("failure").catch(() => {});
      throw e;
    }
  });
});
