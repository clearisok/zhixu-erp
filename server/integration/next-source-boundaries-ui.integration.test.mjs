import assert from "node:assert/strict";
import test from "node:test";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { prepareTwoPages } from "./next-fulfillment-timing.mjs";
import { dispatch } from "./next-fulfillment-scenario.mjs";
import { syntheticEdition, gpsSample } from "./gps-fixture.mjs";
import { decodeGps } from "../cargo/gps-source.ts";
import { verifyGpsPhases } from "../cargo/gps-view.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";

test(
  "ABC: shared overdue invoice respects both contract scopes, unavailable GPS is distinct from unmatched",
  { timeout: 90000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await dispatch(f);
    const edition = await syntheticEdition(f.pool);
    const source = gpsSample(
      edition.gps.orders.slice(0, 2).map((o) => [o.contract, o.sourceId]),
    );
    // One shared invoice is now late on both contracts. Only 670 also has
    // a late local journal entry. Keep the independent review line untouched.
    for (const track of source.orders.slice(0, 2)) {
      const item = track.items[0].batches[0];
      Object.assign(item, {
        invoice: "INV-SHARED",
        undated: false,
        eta: "2026-06-04",
      });
    }
    source.phaseCounts = { 逾期待核实: 1, 待复核: 1 };
    edition.gps = verifyGpsPhases(decodeGps(source));
    const origin = await f.serve("enabled", edition);
    const unmatched = (
      await f.pool.query(
        "SELECT sales_order_id FROM ainuoke_sales_order_contract_mirrors WHERE sales_contract_no='DEMO-992'",
      )
    ).rows[0].sales_order_id;
    const read = () => f.request("follow", "cargo", undefined, 200, origin);
    const before = await read();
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
        const click = async (expression) => {
          await until("!!(" + expression + ")", "click " + expression);
          await evaluate("(" + expression + ").click()");
        };
        const lookup = (selector) =>
          "document.querySelector(" + JSON.stringify(selector) + ")";
        const late = (contract) =>
          lookup(
            '.wf-order a[href*="gpsRisk=late"][aria-label$="' + contract + '"]',
          );
        const local = (contract) =>
          lookup(
            '.wf-order a[href*="source=manual"][aria-label*="逾期"][aria-label$="' +
              contract +
              '"]',
          );
        const results = () =>
          evaluate("document.querySelector('.wg-panel tbody')?.innerText");
        const matches = async (contract, name, other) => {
          const selected = contract === "DEMO-670" ? f.primary : f.secondary;
          await until(
            "document.querySelector('.wg-panel tbody')?.innerText.includes('INV-SHARED')",
            "the shared invoice",
          );
          assert.equal(
            await evaluate("new URLSearchParams(location.search).get('focus')"),
            selected,
          );
          assert.equal(
            await evaluate(
              "document.querySelectorAll('.wg-panel tbody tr').length",
            ),
            1,
          );
          assert.match(await results(), /逾期待核实/);
          assert.doesNotMatch(await results(), /NB-26080|INV-3/);
          await click(
            "[...document.querySelectorAll('.wg-panel tbody button')].find(b=>b.innerText.includes('INV-SHARED'))",
          );
          await until(
            "document.querySelector('.wg-detail')?.innerText.includes('" +
              name +
              "')",
            "item belongs to " + contract,
          );
          const details = await evaluate(
            "document.querySelector('.wg-detail').innerText",
          );
          assert.ok(details.includes(contract));
          assert.ok(!details.includes(other));
        };
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await login("follow");
        await visit("/workbench");
        await until(
          "!!" + late("DEMO-670") + " && !!" + late("DEMO-222"),
          "both GPS links",
        );
        assert.ok(await evaluate("!!" + local("DEMO-670")));
        assert.ok(!(await evaluate("!!" + local("DEMO-222"))));
        await screen("abc-both");
        await click(late("DEMO-670"));
        await matches("DEMO-670", "拉链", "DEMO-222");
        await screen("abc-shared-670");
        await visit("/workbench");
        await click(late("DEMO-222"));
        await matches("DEMO-222", "卡其布", "DEMO-670");
        await screen("abc-shared-222");
        await visit("/workbench");
        await click(local("DEMO-670"));
        await has("NB-26080");
        assert.ok(
          (
            await evaluate("document.querySelector('.wf-event').innerText")
          ).includes("洗唛"),
        );
        // A non-direct edition still exposes its original manual batch ledger.
        await visit("/workbench?space=ship&source=manual&focus=" + f.primary);
        await click(
          "[...document.querySelectorAll('button')].find(b=>b.textContent.includes('批次明细与核对'))",
        );
        await until("location.pathname==='/transit'", "manual transit");
        await has("NB-26080");
        assert.equal(
          await evaluate("location.search"),
          "?order=" + f.primary + "&source=manual",
        );
        const plan = "/workbench?space=make&source=gps&focus=" + f.primary;
        await visit(plan);
        await has("2026-06-10");
        await has("2026-06-05");
        await screen("abc-gps-plan");
        await visit("/workbench?space=buy&source=gps&focus=" + unmatched);
        await has("该合同未匹配到来源记录");
        assert.equal(
          await evaluate(
            "document.querySelectorAll('.wg-panel tbody tr').length",
          ),
          0,
        );
        await screen("abc-unmatched");
        await command("Network.setBlockedURLs", {
          urls: ["*/api/v1/cargo/gps"],
        });
        await visit(plan);
        await has("Cargo-GPS 读取失败");
        assert.doesNotMatch(
          await evaluate("document.body.innerText"),
          /未匹配到来源记录|暂无匹配的排单|共 0 行|示范厂/,
        );
        await screen("abc-gps-unavailable");
        await command("Network.setBlockedURLs", { urls: [] });
        await click(lookup(".wg-pending button"));
        await has("2026-06-10");
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual(await read(), before);
  },
);

test(
  "ABC: partial purchase index and missing permissions cannot imply a duplicate check",
  { timeout: 90000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await prepareTwoPages(f);
    const origin = await f.serve("enabled", await syntheticEdition(f.pool));
    const read = () => f.request("buyer", "cargo", undefined, 200, origin);
    const before = await read();
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        login,
        command,
        visit,
        evaluate,
        until,
        has,
        errors,
        screen,
      }) => {
        const path = "/workbench?space=buy&focus=" + f.primary;
        const form =
          "[...document.querySelectorAll('button')].find(b=>b.textContent.includes('新增本站需求'))";
        const noChecks = async () => {
          assert.doesNotMatch(
            await evaluate("document.body.innerText"),
            /可能重复录入|确认分批|已查重/,
          );
          assert.ok(
            await evaluate("!(" + form + ") || (" + form + ").disabled"),
          );
        };
        await login("buyer");
        await command("Network.setBlockedURLs", {
          urls: ["*/sales-orders?limit=50&offset=50"],
        });
        await visit(path);
        await has("其余订单读取失败");
        await until(
          "document.querySelector('.v5-context')?.innerText.includes('DEMO-670') && document.querySelectorAll('.wg-panel tbody tr').length===2",
          "requested contract retained",
        );
        await noChecks();
        await screen("abc-partial");
        await command("Network.setBlockedURLs", { urls: [] });
        await evaluate(
          "document.querySelector('.wn-notice[role=alert] button').click()",
        );
        await until(
          "!!(" + form + ") && !(" + form + ").disabled",
          "complete data enables demand",
        );
        assert.equal(
          await evaluate(
            "document.querySelector('[aria-label=工作区订单范围]').value",
          ),
          f.primary,
        );
        await login("follow");
        await visit(path);
        await has("单位待核");
        await noChecks();
        await login("finance");
        await visit(path);
        await has("当前账号无权访问此工作区");
        await noChecks();
        assert.ok(
          await evaluate(
            "!performance.getEntriesByType('resource').some(r=>r.name.includes('/api/v1/cargo/gps'))",
          ),
        );
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual(await read(), before);
  },
);
