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
    await read(path + "?filter=bad", 400);
    await read(path + "?filter=all&filter=check", 400);
    await read(path + "?filter=chase", 403, "finance");
    await read("/gps/materials?view=bad", 400);
    const known = (n) => ({ state: "known", quantity: n, unit: "个" });
    const label = (name, need, qty, code) => ({
      ...item,
      type: "trim",
      name,
      code,
      variant: "常规",
      suppliers: "标签供应商",
      need,
      purchase: known(need),
      inbound: known(qty),
      outbound: { ...known(qty), state: "unit_unknown", unit: null },
      shipment: { ...known(qty), state: "unit_unknown", unit: null },
    });
    const proof = (n) => ({
      unit: "个",
      reasons: [],
      issued: n,
      sent: n,
      reserved: 0,
      shipments: 1,
    });
    const uncertain = {
      ...proof(null),
      unit: null,
      reasons: ["物料报表缺少采购单位"],
      shipments: 0,
    };
    sample.lines.push(
      label("黑色洗标", 18020, 17560, "SYN-16"),
      label("白色洗标", 24380, 24152, "SYN-18"),
      label("吊牌", 2400, 2400, "SYN-20"),
      label("尺码贴", 1500, 1485, "SYN-23"),
    );
    current.tracking = [
      {
        pending: null,
        lines: [
          { ...uncertain, reasons: ["入库单位待核"] },
          proof(17560),
          proof(24152),
          proof(2400),
          proof(1485),
        ],
      },
      { pending: null, lines: [uncertain] },
    ];
    const first = await read(path + "?limit=1");
    assert.equal(first.total, 6);
    assert.deepEqual(first.counts, {
      all: 6,
      chase: 1,
      follow: 2,
      check: 2,
      covered: 1,
      other: 0,
    });
    assert.equal(first.rows[0].progress.demandGap, 460);
    assert.equal(first.rows[0].progress.purchaseGap, 460);
    assert.equal(
      (await read(path + "?filter=follow&q=SYN-18")).rows[0].progress.demandGap,
      228,
    );
    assert.equal((await read(path + "?q=SYN-23")).rows[0].progress.rate, 99);
    assert.equal((await read(path + "?filter=chase&q=SYN-23")).total, 0);
    assert.equal((await read("/gps/materials?view=tracking")).counts.all, 1);
    assert.equal(
      (await read("/gps/materials?view=tracking&range=all")).counts.all,
      3,
    );
    const factory = current.contracts[1];
    for (const [quantity,remark] of [[900,"大身含捆条，首床核料"],[75,"领圈横条一个接头"]]) {
      factory.lines.push({...factory.lines[0],name:"弹力面料",variant:"藏青",code:"SYN-A",type:"fabric",need:quantity});
      current.tracking[1].lines.push({...uncertain,demand:{unit:"千克",problem:null,factory:{
        current:{style:"SYN-21",name:"弹力面料",color:"藏青",composition:"棉",width:"155",gsm:"180",
          unit:"千克",quantity,remark,created:"2026-12-20 13:00:00",purchase:"未采购",pieces:8000,perPiece:0.1,loss:3,consumption:0.103},
        versions:[],count:1
      }}});
    }
    const onlyFactory=await read(path+"?filter=factory&limit=1");
    assert.equal(onlyFactory.total,2);
    assert.equal(onlyFactory.factoryCount,2);
    assert.equal(onlyFactory.rows[0].factory.related[0].quantity,75);
    assert.equal(onlyFactory.rows[0].progress.demandGap,null);
    assert.equal((await read(path+"?filter=factory&q=领圈")).total,1);
    assert.equal((await read(path+"?filter=factory&orderId="+f.secondary)).total,0);
    await read(path+"?filter=factory",403,"finance");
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
          const layout = await evaluate(`(() => {
            const rect = s => document.querySelector(".ops-topbar " + s).getBoundingClientRect();
            const title = rect(".ops-topbar-heading"), source = rect("[aria-label=记录来源]");
            const refresh = rect("[aria-label=刷新记录]");
            return { rows: source.top >= title.bottom, right: source.left >= title.right,
              refresh: refresh.left >= title.right && refresh.top < title.bottom,
              inside: source.width > 0 && source.right <= innerWidth && refresh.width > 0,
              height: document.querySelector(".ops-topbar").getBoundingClientRect().height };
          })()`);
          assert.ok(layout.inside && layout.refresh, JSON.stringify(layout));
          assert.ok(width === 390 ? layout.rows && layout.height <= 114 :
            layout.right && !layout.rows && layout.height < 82, JSON.stringify(layout));
          assert.equal(await evaluate("document.body.innerText.includes('交货期自')"), false);
          await has("97.45%");
          await has("99.06%");
          await screen("material-live-" + width);
          await has("查看厂供面料 2");
          await evaluate("document.querySelector('.wg-track-summary button').click()");
          await until("document.querySelectorAll('.wg-track-table tbody tr').length===2 && document.querySelector('.wg-track-table').innerText.includes('900 千克')", "factory subset");
          await has("75 千克");
          await screen("factory-lines-"+width);
          await evaluate("document.querySelector('.wg-track-table tbody button').click()");
          await has("同规格厂供");
          await has("领圈横条一个接头");
          await has("未向工厂发送通知");
          assert.ok(await evaluate("!document.querySelector('[role=dialog]').innerText.includes('975 千克') && document.documentElement.scrollWidth<=innerWidth+1"));
          await screen("factory-detail-"+width);
          await command("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
          await until("!document.querySelector('[role=dialog]')","close factory");
          await evaluate("document.querySelector('.wg-track-summary button').click()");
          await has("白色洗标");
          const choose = async (text) =>
            evaluate(
              "[...document.querySelectorAll('.wg-metrics button')].find(b=>b.innerText.includes(" +
                JSON.stringify(text) +
                ")).click()",
            );
          await choose("自购待催");
          await until(
            "document.querySelectorAll('.wg-track-table tbody tr').length===1 && document.querySelector('.wg-track-table').innerText.includes('黑色洗标')",
            "chase filter",
          );
          await evaluate(
            "document.querySelector('.wg-track-table tbody button').click()",
          );
          await has("跟进依据");
          await has("460 个");
          await has("该报表未提供");
          await screen("material-explain-" + width);
          await command("Input.dispatchKeyEvent", {
            type: "keyDown",
            key: "Escape",
            code: "Escape",
            windowsVirtualKeyCode: 27,
          });
          await until(
            "!document.querySelector('[role=dialog]')",
            "close basis",
          );
          await choose("全部");
          await has("白色洗标");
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
          await has("到厂待确认");
          await until(
            "!!document.querySelector('.wg-track-table tbody .wn-link')",
            "GPS material table",
          );
          await screen("material-snapshot-" + width);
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
          current.continuity = {status:"delayed",at};
          assert.equal((await read("",200,"finance")).edition.continuity,undefined);
          await visit("/materials");
          await has("同步延迟");
          await screen("edge-delay-"+width);
          current.continuity = {status:"offline",at};
          current.paused = true;
          await visit("/materials?source=ainuoke");
          await has("同步异常");
          await has("暂停催料判断");
          await has("棉布滚边条");
          assert(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"));
          await screen("edge-offline-"+width);
          await visit("/workbench?space=orders");
          await has("同步异常");
          await screen("edge-orders-"+width);
          delete current.continuity;
          delete current.paused;
        }
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual(await read(""), book);
    current.paused = true;
    assert.equal((await read(path)).paused, true);
  },
);
