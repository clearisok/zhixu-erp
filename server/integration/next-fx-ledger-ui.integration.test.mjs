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
      await click(".wn-file-buttons button", "打开报价");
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
      await set("调整原因", "冬季交期重新确认");
      await click('.fx5-transfer input[aria-label^="选择 "][aria-label*="FX-670"]');
      await click("button", "移入");
      await has("逐行确认");
      await screen("transfer");
      await set("客人确认价", "28.55");
      await set("凭据编号", "PRICE-2026-12-01");
      await click('input[aria-label^="确认提交 "]');
      await click("button", "预览影响");
      await has("整单采用");
      await screen("preview");
      await click("button", "确认生效");
      await click("button", "确认并提交");
      await has("已生效，采用订单 1 单");
      await screen("receipt");
      await open();
      assert.equal(await evaluate("document.querySelectorAll('.fx5-page tr[data-selected=true]').length"), 0);
      const headers = await evaluate(
        "[...document.querySelectorAll('table[aria-label=报价版本与价格] th')].map(n=>n.textContent)",
      );
      assert.deepEqual(headers.slice(0, 8), [
        "报价版本",
        "面料价格",
        "辅料价格",
        "工价",
        "其他费用",
        "汇率",
        "成衣报价",
        "客人确认价",
      ]);
      await screen("overview");
      await click("button[aria-label*='汇率 6.50']");
      await has("清除筛选");
      await click("table[aria-label='当前采用订单'] button", "查看");
      await has("价格与交期");
      await screen("review");
      await click("button[aria-label^='关闭'][aria-label*='价格与交期']");
      await click("tr[data-selected=true] button", "查看报价单");
      await has("已生效价格");
      await has("客人确认价 ¥28.55");
      await screen("sheet");
      await click("button[aria-label='返回报价版本与价格']");
      await has("清除筛选");
      await resize(390);
      await screen("overview-390");
      await resize(1440);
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
