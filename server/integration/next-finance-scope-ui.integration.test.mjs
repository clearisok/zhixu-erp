import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test(
  "trial basis, scoped order profit and annual closing remain distinct across switches",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const snapshot = () =>
      f.request(
        "finance",
        "sales-orders/" + f.primary + "/commercial-versions",
      );
    const before = await snapshot();
    const history = async () =>
      (
        await f.pool.query(
          "SELECT id,version FROM sales_order_commercial_versions ORDER BY id",
        )
      ).rows;
    const versions = await history();
    await withDeskBrowser(
      t,
      f,
      async ({
        command,
        visit,
        evaluate,
        has,
        until,
        screen,
        login,
        errors,
      }) => {
        const pricing = "/workbench?space=pricing&quote=FX-670";
        const money = "/workbench?space=money";
        const input = async (selector, value) =>
          evaluate(
            `(()=>{const el=document.querySelector('${selector}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'${value}');el.dispatchEvent(new Event('input',{bubbles:true}))})()`,
          );
        const choose = async (label, id) =>
          evaluate(
            `(()=>{const el=document.querySelector('[aria-label="${label}"]');el.value='${id}';el.dispatchEvent(new Event('change',{bubbles:true}))})()`,
          );
        const text = () => evaluate("document.body.innerText");
        const figure = async (value) =>
          until(
            `document.querySelector('.v5-profit')?.innerText.includes('${value}')`,
            value,
          );
        await login("finance");
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 970,
            mobile: width === 390,
            deviceScaleFactor: 1,
          });
          await visit(pricing);
          await figure("−¥104.20");
          await has("按客户确认价 ¥29 × 方案 100 件试算");
          await has("基础报价 ¥30.0");
          await has("亏损");
          assert.equal(
            await evaluate(
              `(()=>{const b=document.querySelectorAll('.v5-profit b');return b[3].dataset.neg==='true' && getComputedStyle(b[3]).color===getComputedStyle(b[1]).color})()`,
            ),
            true,
          );
          await evaluate(
            "document.querySelector('.v5-basis').scrollIntoView({block:'center'})",
          );
          await screen("quote-loss-" + width);
          await input(".v5-adjust input", "32");
          await figure("¥195.80");
          await has("按模拟价 ¥32");
          assert.doesNotMatch(await text(), /亏损/);
          await screen("quote-trial-" + width);
          await evaluate(
            "document.querySelector('.v5-adjust .wn-link').click()",
          );
          await figure("−¥104.20");
          await has("按客户确认价 ¥29");
          await visit("/workbench?space=pricing&quote=SK-222");
          await has("暂无客户确认价");
          await has("按基础报价");
          await visit(money);
          await has("全年度");
          await has("请选择核算订单");
          assert.equal(
            await evaluate(
              "document.querySelector('[aria-label=核算订单]').value",
            ),
            "",
          );
          assert.equal(
            await evaluate(
              "document.querySelectorAll('.v5-profit,.v5-extra').length",
            ),
            0,
          );
          assert.equal(
            await evaluate(
              "performance.getEntriesByType('resource').some(e=>e.name.includes('/commercial-versions'))",
            ),
            false,
          );
          await screen("finance-all-" + width);
          await choose("核算订单", f.primary);
          await figure("¥2,900.00");
          await figure("−¥104.20");
          await has("DEMO-670 · 单笔预估");
          await has("全公司关账 · 按归属年");
          await has("不入账");
          await input(".v5-extra input", "50");
          await figure("−¥154.20");
          await screen("finance-single-" + width);
          await choose("工作区订单范围", f.secondary);
          await has("尚未采用成交版本");
          assert.doesNotMatch(
            await text(),
            /¥2,900|¥3,004|¥154\.20|¥104\.20|DEMO-670 · 单笔/,
          );
          await choose("工作区订单范围", f.primary);
          await figure("−¥104.20");
          assert.equal(
            await evaluate("document.querySelector('.v5-extra input').value"),
            "0",
          );
          await choose("工作区订单范围", "");
          await has("请选择核算订单");
          assert.equal(
            await evaluate(
              "document.querySelectorAll('.v5-profit,.v5-extra').length",
            ),
            0,
          );
        }
        // Vary one field of the read response only. Real grants and data stay unchanged.
        for (const [change, message] of [
          ["quantity", "数量、价格或成本未核齐"],
          ["missing", "数量、价格或成本未核齐"],
          ["foreign", "USD · 未折算"],
          ["revision", "没有适用的成衣销售成本"],
          ["stale", "与采用时的快照版本不同"],
        ]) {
          const hook = await command("Page.addScriptToEvaluateOnNewDocument", {
            source: `{
              const request = window.fetch.bind(window);
              window.fetch = async (...args) => {
                const response = await request(...args);
                if (!new URL(response.url).pathname.endsWith("/commercial-versions") || !response.ok) return response;
                const state = await response.json();
                const deal = state.current;
                const line = deal.lines?.[0] || deal;
                switch (${JSON.stringify(change)}) {
                  case "quantity": line.quantity="99"; break;
                  case "missing": line.sale.value.price=null; break;
                  case "foreign": line.sale.value.currency="USD"; break;
                  case "revision": deal.revisionId="other-revision-same-plan"; break;
                  case "stale": deal.quoteVersion++; break;
                }
                return Response.json(state);
              };
            }`,
          });
          try {
            await visit(money + "&focus=" + f.primary);
            await has(message);
            assert.doesNotMatch(
              await evaluate(
                "document.querySelector('.v5-split article').innerText",
              ),
              /¥2,900|¥3,004|¥104\.20/,
            );
          } finally {
            await command("Page.removeScriptToEvaluateOnNewDocument", hook);
          }
        }
        assert.deepEqual(await history(), versions);
        assert.deepEqual((await snapshot()).current, before.current);
        // This role exists only in the disposable database. Reuse its existing session.
        const deny = await f.pool.query(
          "DELETE FROM app_role_permissions WHERE role_id='drill-finance' AND permission_key='quote.cost.view'",
        );
        assert.equal(deny.rowCount, 1);
        await visit(pricing);
        await has("成本试算需要报价成本及销售金额权限");
        await visit(money + "&focus=" + f.primary);
        await has("核算需要报价、成本与销售金额权限");
        assert.equal(
          await evaluate(
            "document.querySelectorAll('.v5-profit,.v5-extra').length",
          ),
          0,
        );
        assert.deepEqual(errors, []);
      },
    );
  },
);
