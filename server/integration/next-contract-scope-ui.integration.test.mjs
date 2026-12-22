import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { dispatch } from "./next-fulfillment-scenario.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";

test(
  "contract navigation, dated risks and intentional split receipts on desktop and phone",
  { timeout: 150000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await dispatch(f);
    const origin = await f.serve("enabled", await syntheticEdition(f.pool));
    const home = "/workbench?focus=" + f.primary;
    const journal = () => f.request("buyer", "cargo", undefined, 200, origin);
    const before = await journal();
    const { primary, secondary } = f;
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
        const click = async (text, sel = "button") => {
          const node =
            "[...document.querySelectorAll(" +
            JSON.stringify(sel) +
            ")].find(e=>e.getClientRects().length&&!e.disabled&&[e.innerText,e.getAttribute('aria-label')||''].some(v=>v.includes(" +
            JSON.stringify(text) +
            ")))";
          await until("!!" + node, "click " + text);
          await evaluate(node + ".click()");
        };
        const change = (selector, value) =>
          evaluate(
            "(()=>{const el=document.querySelector(" +
              JSON.stringify(selector) +
              ");el.value=" +
              JSON.stringify(value) +
              ";el.dispatchEvent(new Event('change',{bubbles:true}))})()",
          );
        const param = (k) =>
          "new URLSearchParams(location.search).get(" + JSON.stringify(k) + ")";
        const reload = async () => {
          await evaluate("window.previousPage=true");
          await command("Page.reload");
          await until(
            "!window.previousPage && document.readyState==='complete'",
            "refreshed",
          );
        };
        const focus = (id) =>
          until(
            param("focus") + "===" + JSON.stringify(id),
            "selected contract",
          );
        const second = () =>
          until(
            "document.querySelector('.wf-summary')?.textContent.includes('DEMO-222')",
            "222 in follow up",
          );
        const onlySecond = () =>
          until(
            "document.querySelector('.v5-context')?.textContent.includes('DEMO-222') && document.querySelectorAll('.wg-panel tbody tr').length===1 && document.querySelector('.wg-panel tbody')?.textContent.includes('卡其布')",
            "one row for 222",
          );
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 960,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await login("buyer");
          await visit(home);
          await has("单位待核");
          if (width === 390) await click("返回列表");
          await click("DEMO-222", ".wf-list button");
          await focus(secondary);
          await second();
          await reload();
          await second();
          if (width === 390) await click("打开主导航");
          await click(
            "物料追踪",
            width === 390
              ? ".ops-touch-navigation button"
              : ".ops-sidebar button",
          );
          await until(
            "location.pathname==='/materials' && document.querySelector('.wn-notice')?.innerText.includes('DEMO-222') && document.querySelectorAll('.wg-panel tbody tr').length===1 && document.querySelector('.wg-panel tbody')?.innerText.includes('卡其布')",
            "direct material ledger for 222",
          );
          assert.equal(await evaluate(param("order")), secondary);
          assert.equal(await evaluate(param("space")), null);
          await screen("scope-" + width);
          await evaluate("history.back()");
          await second();
          await click("履约路径");
          await click("采购协同", ".v5-steps button");
          await onlySecond();
          await focus(secondary);
          await click("取消订单筛选");
          await until(
            "!" +
              param("focus") +
              " && document.querySelectorAll('.wg-panel tbody tr').length===3",
            "explicit all",
          );
          await visit("/workbench?space=buy&focus=" + randomUUID());
          await has("该订单不存在或不可见");
          assert.equal(
            await evaluate(
              "!!document.querySelector('.v5-context,.wg-panel,.v5-list')",
            ),
            false,
          );

          await visit("/workbench");
          await until(
            "!!document.querySelector('.wf-order a[href*=gpsRisk]')",
            "both sources",
          );
          assert.equal(await evaluate(param("focus")), null);
          await screen("risk-links-" + width);
          await click("本站 · 逾期", ".wf-order a");
          await focus(primary);
          await until(
            "document.querySelector('.wf-event')?.textContent.includes('NB-26080')",
            "actual late batch",
          );
          const reminder = await evaluate(
            "document.querySelector('.wf-event').innerText",
          );
          assert.match(reminder, /洗唛 50\s*枚/);
          assert.match(reminder, /拉链 50\s*条/);
          await screen("journal-risk-" + width);
          await reload();
          await has("NB-26080");
          assert.equal(await evaluate(param("source")), "manual");
          if (width === 390) await click("返回列表");
          await click("GPS ·", ".wf-order a[href*=review]");
          await focus(primary);
          await until(
            "document.querySelector('.wg-panel tbody')?.innerText.includes('INV-3')",
            "GPS review shipment",
          );
          assert.equal(
            await evaluate(
              "document.querySelectorAll('.wg-panel tbody tr').length",
            ),
            1,
          );
          assert.equal(await evaluate(param("batch")), null);
          await screen("gps-risk-" + width);

          await login("planner");
          await visit(home + "&space=orders");
          await click("打开本站排单");
          await has("执行与报工");
          await has("预计晚于上线 3 天");
          await reload();
          await has("核对本站物流");
          await screen("manual-plan-" + width);
          await click("核对本站物流");
          await has("NB-26080");
          assert.equal(await evaluate(param("source")), "manual");
          await click("Cargo-GPS", ".wg-source button");
          await has("INV-1");
          await reload();
          await has("INV-1");
          assert.equal(await evaluate(param("source")), "gps");
          assert.doesNotMatch(
            await evaluate("document.body.innerText"),
            /NB-26080/,
          );

          await login("buyer");
          await visit(home + "&space=buy");
          await has("单位待核");
          await change("[aria-label=筛选来源物料]", "missing-unit");
          await until(
            "document.querySelectorAll('.wg-panel tbody tr').length===1",
            "GPS filter",
          );
          const name = "样例罗纹" + width;
          const count = async () =>
            (await journal()).lines.filter((l) => l.name === name);
          const enter = async (amount) => {
            await click("新增本站需求");
            await until(
              "!!document.querySelector('input[name=demand]')",
              "new line",
            );
            const body = {
              name,
              unit: "米",
              supplier: "演练供应商",
              demand: amount,
              variant: "黑色",
            };
            await evaluate(
              "(()=>{for(const [key,value] of Object.entries(" +
                JSON.stringify(body) +
                ")){const el=document.querySelector('input[name='+key+']');el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}})()",
            );
            await click("保存", "[role=dialog] button[type=submit]");
          };
          if (width === 1440) {
            // Lose the response after the server has committed. The same dialog
            // must reuse its receipt, not send a second independent demand.
            await evaluate(`(()=>{
            const original=window.fetch;
            window.fetch=async (...args)=>{
              const res=await original(...args);
              if(args[1]?.method==="POST" && new URL(res.url).pathname==="/api/v1/cargo" && res.ok){
                window.fetch=original;
                throw new TypeError("test: reply lost");
              }
              return res;
            }
          })()`);
          }
          await enter("120");
          if (width === 1440) {
            await has("结果未知");
            assert.equal((await count()).length, 1);
            await click("保存", "[role=dialog] button[type=submit]");
          }
          await has("查看该行");
          await until(
            "document.querySelector('.wn-notice')?.innerText.includes('" +
              name +
              "')",
            "receipt",
          );
          const initial = await count();
          assert.equal(initial.length, 1);
          const [first] = initial;
          assert.ok(first.id);
          assert.equal(
            await evaluate(
              "document.querySelector('[aria-label=筛选来源物料]').value",
            ),
            "missing-unit",
          );
          assert.ok(
            await evaluate(
              "[...document.querySelectorAll('.wn-saved-line button')].every(b=>b.clientHeight<38)",
            ),
          );
          await screen("receipt-" + width);
          await enter("120.0000");
          await has("可能重复录入");
          assert.equal((await count()).length, 1);
          await click("返回核对");
          await click("保存", "[role=dialog] button[type=submit]");
          await has("可能重复录入");
          await screen("duplicate-" + width);
          await click("确认分批新增");
          await until(
            "!document.querySelector('[role=dialog]') && !!document.querySelector('.wn-notice button') && document.querySelector('.wn-notice').innerText.includes('查看该行')",
            "split receipt",
          );
          const saved = await count();
          assert.equal(saved.length, 2);
          assert.equal(
            saved.reduce((n, l) => n + Number(l.demand), 0),
            240,
          );
          await click("查看该行");
          const id = saved.find((l) => l.id !== first.id).id;
          await until(
            param("line") +
              "===" +
              JSON.stringify(id) +
              " && document.querySelector('.wm-item[aria-expanded=true]')?.innerText.includes('" +
              name +
              "')",
            "exact saved line",
          );
          assert.equal(await evaluate(param("order")), primary);
          assert.equal(await evaluate(param("source")), "manual");
          await screen("located-" + width);
          await reload();
          await until(
            "document.querySelector('.wm-item[aria-expanded=true]')?.innerText.includes('" +
              name +
              "')",
            "reloaded line",
          );
          await visit(
            "/materials?source=manual&order=" + secondary + "&line=" + id,
          );
          await has("指定需求不在当前合同");
          assert.equal(
            await evaluate(
              "!!document.querySelector('.wm-item[aria-expanded=true]')",
            ),
            false,
          );
        }
        assert.deepEqual(errors, []);
      },
    );
    const after = await journal();
    assert.deepEqual(after.shipments, before.shipments);
    assert.deepEqual(after.documents, before.documents);
    assert.deepEqual(after.links, before.links);
    assert.equal(after.lines.length, before.lines.length + 4);
    for (const line of before.lines)
      assert.deepEqual(
        after.lines.find((l) => l.id === line.id),
        line,
      );
  },
);
