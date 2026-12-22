import assert from "node:assert/strict";
import test from "node:test";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { dispatch } from "./next-fulfillment-scenario.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { recoveryState } from "./next-recovery-evidence.mjs";

// A single session crossing financial, logistics and purchasing views must
// follow the selected order, even when the preceding source was the journal.
test(
  "ABC: invoice navigation replaces the previous order, source and simulated cost without changing business rows",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await dispatch(f);
    // A synthetic read grant in the disposable cluster only. No purchasing write access.
    await f.pool.query(
      "INSERT INTO app_role_permissions VALUES ('drill-finance','style_progress.read')",
    );
    const edition = await syntheticEdition(f.pool);
    const origin = await f.serve("enabled", edition);
    const projection = async () => {
      const { tables } = await recoveryState(f.pool);
      return Object.fromEntries(
        Object.entries(tables).filter(([name]) =>
          /^(wo_cargo_|sales_order|quote|ainuoke_sync_|closing_)/.test(name),
        ),
      );
    };
    const before = await projection();
    for (const name of [
      "wo_cargo_lines",
      "sales_order_commercial_versions",
      "ainuoke_sync_controls",
      "quote_attachments",
    ])
      assert.ok(name in before, name);
    const snapshot = structuredClone(edition);
    const first = await f.request(
      "finance",
      "cargo/gps/order?orderId=" + f.primary,
      undefined,
      200,
      origin,
    );
    const otherAllocation = first.items[0].batches[0].id;
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        command,
        evaluate,
        until,
        login,
        visit,
        has,
        screen,
        errors,
      }) => {
        const click = async (selector, label = "") => {
          const target = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.getClientRects().length && !b.disabled && b.textContent.includes(${JSON.stringify(label)}))`;
          await until("!!" + target, selector + " " + label);
          await evaluate(target + ".click()");
        };
        const input = async (selector, value) =>
          evaluate(`(()=>{
      const el=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,${JSON.stringify(value)});
      el.dispatchEvent(new Event("input",{bubbles:true}));
    })()`);
        const scope = async (key, id) => {
          assert.equal(
            await evaluate(
              `new URLSearchParams(location.search).get('${key}')`,
            ),
            id,
          );
        };
        const selected = async () => {
          await until(
            "document.querySelector('.wg-allocation[aria-current=true] button')?.innerText.includes('INV-2')",
            "invoice allocation",
          );
          const detail = await evaluate(
            "document.querySelector('.wg-detail').innerText",
          );
          assert.match(detail, /DEMO-222/);
          assert.match(detail, /历史已记，日期未录/);
          assert.doesNotMatch(detail, /DEMO-670|INV-1|INV-3|NB-26080/);
          await scope("order", f.secondary);
        };
        const finance = async () => {
          await has("DEMO-222 · 单笔预估");
          await has("尚未采用成交版本");
          await scope("focus", f.secondary);
          assert.doesNotMatch(
            await evaluate("document.body.innerText"),
            /DEMO-670 · 单笔|¥2,900|¥3,004|¥154\.20|¥104\.20/,
          );
          assert.equal(
            await evaluate("document.querySelector('.v5-extra')"),
            null,
          );
        };
        await login("finance");
        for (const width of [1440, 390]) {
          const mobile = width === 390;
          const nav = async (label) => {
            if (mobile) await click("[aria-label=打开主导航]");
            await click(
              mobile ? ".ops-touch-navigation button" : ".ops-sidebar button",
              label,
            );
          };
          const step = async (label) => {
            if (
              await evaluate(
                "!!document.querySelector('.v5-step-toggle[aria-expanded=false]')?.offsetWidth",
              )
            )
              await click(".v5-step-toggle");
            await click("nav[aria-label=订单流程] button", label);
          };
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: mobile ? 844 : 1000,
            deviceScaleFactor: 1,
            mobile,
          });
          await visit(
            "/workbench?space=money&source=manual&focus=" + f.primary,
          );
          await has("DEMO-670 · 单笔预估");
          await has("−¥104.20");
          await input(".v5-extra input", "50");
          await has("−¥154.20");
          await click("[aria-label=全局搜索]");
          await until(
            "!!document.querySelector('[aria-label=搜索全部业务]')",
            "finder",
          );
          await input("[aria-label=搜索全部业务]", "INV-2");
          await click("#wf-results [role=option]", "发票 INV-2 · DEMO-222");
          await selected();
          const link = await evaluate("location.pathname+location.search");
          assert.doesNotMatch(link, /INV-2|source=manual|focus=|batch=|line=/);
          await visit(link);
          await selected();
          await screen("abc-hit-" + width);
          await click("[role=dialog] header button");
          await until(
            "!document.querySelector('[role=dialog]') && !location.search.includes('gpsItem') && !location.search.includes('gpsAllocation')",
            "dismiss allocation",
          );
          await nav("订单流程");
          await has("本单履约路径");
          await scope("focus", f.secondary);
          await step("采购协同");
          await until(
            "document.querySelector('.v5-context')?.innerText.includes('DEMO-222') && document.querySelector('.wg-panel tbody')?.innerText.includes('卡其布')",
            "222 in purchasing",
          );
          await scope("focus", f.secondary);
          assert.equal(
            await evaluate(
              "document.querySelectorAll('.wg-panel tbody tr').length",
            ),
            1,
          );
          await screen("abc-buy-" + width);
          await step("经营核算");
          await finance();
          await screen("abc-money-" + width);
          await evaluate("history.back()");
          await until(
            "document.querySelector('.wg-panel tbody')?.innerText.includes('卡其布')",
            "back to 222",
          );
          await scope("focus", f.secondary);
          await step("经营核算");
          await finance();
          await evaluate(
            `(()=>{const el=document.querySelector('[aria-label=工作区订单范围]');el.value='${f.primary}';el.dispatchEvent(new Event('change',{bubbles:true}))})()`,
          );
          await has("−¥104.20");
          await scope("focus", f.primary);
          assert.doesNotMatch(
            await evaluate("document.body.innerText"),
            /¥154\.20/,
          );
          // A valid allocation id from 670 must not be accepted under 222.
          const wrong = new URL(link, origin);
          wrong.searchParams.set("gpsAllocation", otherAllocation);
          await visit(wrong.pathname + wrong.search);
          await has("找不到匹配的出运分配");
          assert.equal(
            await evaluate(
              "document.querySelectorAll('.wg-allocation').length",
            ),
            0,
          );
          assert.doesNotMatch(
            await evaluate("document.querySelector('[role=dialog]').innerText"),
            /INV-|DEMO-670/,
          );
        }
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual(await projection(), before);
    assert.deepEqual(edition, snapshot);
    t.diagnostic("ABC unchanged business tables " + Object.keys(before).length);
  },
);
