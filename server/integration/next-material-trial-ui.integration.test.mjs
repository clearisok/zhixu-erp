import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { dispatch } from "./next-fulfillment-scenario.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";

test(
  "Next trial scopes material lists, search and pagination while keeping explicit links and other desks",
  { timeout: 150000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await dispatch(f);
    const edition = await syntheticEdition(f.pool);
    const { rows } = await f.pool.query(
      "SELECT sales_contract_no contract,source_id AS \"sourceId\",contract_delivery_date::text due FROM ainuoke_sales_order_contract_mirrors WHERE sales_contract_no='DEMO-222'",
    );
    assert.equal(rows.length, 1);
    const origin = await f.serve("enabled", {
      ...edition,
      materialTrial: rows,
    });
    const read = (resource, code = 200, job = "buyer") =>
      f.request(job, "cargo" + resource, undefined, code, origin);
    const original = await read("");
    assert.deepEqual(original.edition.trialOrders, [f.secondary]);
    assert.equal(
      (await read("", 200, "finance")).edition.trialOrders,
      undefined,
    );
    assert.equal((await read("/gps")).orders.length, 2);
    const list = (p = "", code = 200, job) =>
      read("/gps/materials" + p, code, job);
    assert.equal((await list()).total, 1);
    assert.equal((await list("?q=DEMO-670")).total, 0);
    assert.equal((await list("?offset=1&limit=1")).rows.length, 0);
    assert.equal((await list("?range=all&offset=1&limit=1")).total, 3);
    assert.equal((await list("?orderId=" + f.primary)).total, 2);
    await list("?range=all&range=all", 400);
    await list("?range=unknown", 400);
    await list("?range=all", 403, "finance");
    const drift = await f.serve("enabled", {
      ...edition,
      materialTrial: [{ ...rows[0], sourceId: "other" }],
    });
    assert.equal(
      (await f.request("buyer", "cargo/gps/materials", undefined, 200, drift))
        .total,
      0,
    );
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        command,
        evaluate,
        until,
        login,
        visit,
        screen,
        errors,
        has,
      }) => {
        const range = '[aria-label="物料合同范围"]';
        const switchRange = async (all, container = "") => {
          const selector =
            container +
            " " +
            range +
            " button:" +
            (all ? "last" : "first") +
            "-child";
          await until(
            "!!document.querySelector(" + JSON.stringify(selector) + ")",
            "range toggle",
          );
          await evaluate(
            "document.querySelector(" + JSON.stringify(selector) + ").click()",
          );
        };
        const count = (n) =>
          until(
            "document.querySelectorAll('.wg-panel tbody tr').length===" + n,
            "material rows " + n,
          );
        const options = () =>
          evaluate(
            "[...document.querySelectorAll('[aria-label=工作区订单范围] option')].map(o=>o.value)",
          );
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 960,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await login("buyer");
          await visit("/materials");
          await count(1);
          await has("匹配 1 份合同");
          assert.ok(
            await evaluate(
              "document.querySelector('.wg-panel tbody').innerText.includes('DEMO-222')",
            ),
          );
          await screen("material-trial-" + width);
          await switchRange(true);
          await count(3);
          await switchRange(false);
          await count(1);
          await visit("/materials?order=" + f.primary);
          await count(2);
          assert.equal(
            await evaluate(
              "!!document.querySelector(" + JSON.stringify(range) + ")",
            ),
            false,
          );
          await visit("/workbench?space=buy");
          await count(1);
          assert.deepEqual(await options(), ["", f.secondary]);
          await screen("procurement-trial-" + width);
          await switchRange(true);
          await count(3);
          assert.ok((await options()).includes(f.primary));
          await visit("/workbench?space=buy&focus=" + f.primary);
          await count(2);
          await visit("/materials?source=manual");
          await has("缝线");
          assert.ok(
            !(await evaluate("document.body.innerText.includes('DEMO-670')")),
          );
          await switchRange(true);
          await has("DEMO-670");
          await visit("/workbench?space=orders");
          await until("!!document.querySelector('.wf-find')", "global finder");
          await evaluate(
            "document.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'k',bubbles:true}))",
          );
          await until(
            "!!document.querySelector('.wf-input input') && !!document.querySelector('[role=dialog] [aria-label=物料合同范围]')",
            "finder scope",
          );
          const search = async (value) =>
            evaluate(
              "(()=>{const el=document.querySelector('.wf-input input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el," +
                JSON.stringify(value) +
                ");el.dispatchEvent(new Event('input',{bubbles:true}))})()",
            );
          await search("缝线");
          const hit = (contract) =>
            "document.querySelector('.wf-results')?.innerText.includes('" +
            contract +
            "')";
          await until(hit("DEMO-222"), "trial ledger result");
          assert.equal(await evaluate(hit("DEMO-670")), false);
          await switchRange(true, "[role=dialog]");
          await until(hit("DEMO-670"), "expanded ledger results");
          await search("卡其布");
          await until(hit("DEMO-670"), "expanded GPS matches");
          await switchRange(false, "[role=dialog]");
          await until(
            hit("DEMO-222") + " && !" + hit("DEMO-670"),
            "scoped GPS matches",
          );
          await screen("material-finder-" + width);
          await visit("/workbench?space=orders");
          await until(
            "!!document.querySelector('[aria-label=工作区订单范围]')",
            "orders",
          );
          await until(
            "[...document.querySelectorAll('[aria-label=工作区订单范围] option')].some(o=>o.value===" +
              JSON.stringify(f.primary) +
              ")",
            "unfiltered orders",
          );
        }
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual(await read(""), original);
  },
);

test(
  "Next reads Ainuoke separately, including new unmatched contracts, on desktop and mobile",
  { timeout: 150000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await dispatch(f);
    const edition = await syntheticEdition(f.pool);
    const {
      rows: [pin],
    } = await f.pool.query(
      "SELECT sales_contract_no contract,source_id AS \"sourceId\",contract_delivery_date::text due FROM ainuoke_sales_order_contract_mirrors WHERE sales_contract_no='DEMO-222'",
    );
    const at = new Date().toISOString();
    const empty = { state: "empty", unit: null, quantity: null };
    const item = {
      type: "fabric",
      name: "棉质斜纹布",
      code: "SYN-009",
      supply: "自购",
      variant: "海蓝 · 140 cm",
      suppliers: "合成面料厂",
      need: 122,
      unit: null,
      unitStatus: "missing",
      purchase: { state: "known", unit: "米", quantity: 169 },
      inbound: { state: "unit_unknown", unit: null, quantity: 80 },
      shipment: empty,
      outbound: empty,
    };
    const sample = {
      ...pin,
      style: "SYN-21",
      at,
      pending: false,
      lines: [item],
    };
    const current = {
      checkedAt: at,
      review: 0,
      contracts: [
        sample,
        {
          ...sample,
          contract: "NEW-300",
          sourceId: "974321",
          due: "2027-04-01",
          lines: [
            {
              ...item,
              name: "棉布滚边条",
              supply: "厂供",
              type: "trim",
              suppliers: "",
              purchase: empty,
              inbound: empty,
            },
          ],
        },
      ],
    };
    const origin = await f.serve("enabled", {
      ...edition,
      materialSync: async () => current,
    });
    const read = (resource, code = 200, job = "buyer") =>
      f.request(job, "cargo" + resource, undefined, code, origin);
    const path = "/ainuoke/materials";
    const book = await read("");
    assert.equal(book.edition.materialSync, true);
    assert.deepEqual(book.edition.trialOrders, [f.secondary]);
    assert.equal(
      (await read("", 200, "finance")).edition.materialSync,
      undefined,
    );
    await read(path, 403, "finance");
    await read(path + "?q=a&q=b", 400);
    await read(path + "?limit=0", 400);
    await read(path + "?orderId=unknown", 400);
    await read(path + "?range=all", 400);
    assert.equal((await read(path)).total, 2);
    assert.equal((await read(path + "?orderId=" + f.primary)).total, 0);
    assert.equal((await read(path + "?orderId=" + f.secondary)).total, 1);
    assert.equal((await read(path + "?offset=1&limit=1")).rows.length, 1);
    assert.equal((await read(path + "?q=NEW-300")).rows[0].contract, "NEW-300");
    assert.equal((await read("/gps/materials")).total, 1);
    assert.equal((await read("/gps/materials?range=all")).total, 3);
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        command,
        login,
        visit,
        until,
        has,
        screen,
        evaluate,
        errors,
      }) => {
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 960,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await login("buyer");
          await visit("/materials");
          await has("2 份合同");
          await has("棉布滚边条");
          await has("169 米");
          await has("80 单位待核");
          assert.equal(
            await evaluate(
              "document.documentElement.scrollWidth<=innerWidth+1",
            ),
            true,
          );
          await screen("material-live-" + width);
          await evaluate(
            "(()=>{const el=document.querySelector('[aria-label=搜索艾诺科物料]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'NEW-300');el.dispatchEvent(new Event('input',{bubbles:true}))})()",
          );
          await has("1 份合同");
          assert.equal(
            await evaluate(
              "document.querySelector('.wg-panel').innerText.includes('DEMO-222')",
            ),
            false,
          );
          const pick = async (label) =>
            evaluate(
              "[...document.querySelectorAll('[aria-label=记录来源] button')].find(b=>b.innerText===" +
                JSON.stringify(label) +
                ").click()",
            );
          await pick("Cargo-GPS");
          await has("匹配 1 份合同");
          await pick("手工台账");
          await has("缝线");
          await pick("艾诺科");
          await has("2 份合同");
          await visit("/materials?source=ainuoke&order=" + f.primary);
          await has("没有符合条件的记录");
          await visit("/materials?order=" + f.primary);
          await until(
            "document.querySelectorAll('.wg-panel tbody tr').length===2",
            "legacy order",
          );
          await visit("/workbench?space=buy");
          await has("棉布滚边条");
          await visit("/workbench?space=orders");
          await until("!!document.querySelector('.wf-find')", "finder");
          await evaluate(
            "document.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'k',bubbles:true}))",
          );
          await until(
            "!!document.querySelector('.wf-input input')",
            "search open",
          );
          await evaluate(
            "(()=>{const el=document.querySelector('.wf-input input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'NEW-300');el.dispatchEvent(new Event('input',{bubbles:true}))})()",
          );
          await until(
            "document.querySelector('.wf-results').innerText.includes('NEW-300')",
            "new contract found",
          );
          await evaluate(
            "[...document.querySelectorAll('.wf-results button')].find(b=>b.innerText.includes('NEW-300')).click()",
          );
          await has("棉布滚边条");
          await has("1 份合同");
        }
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual(await read(""), book);
    current.paused = true;
    assert.equal((await read(path)).paused, true);
  },
);
