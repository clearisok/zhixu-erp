import { changeFixture } from "./material-changes-fixture.mjs";
import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.ts";
import { cancelBoundOrder } from "../ainuoke-source/next-cancellation.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { startCatalogFixture } from "./ainuoke-catalog-fixture.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import {
  reliableWorkerFixture,
  selectedConfig,
} from "./selected-source-fixture.ts";
import { validateCatalogDiagnostic } from "../ainuoke-source/sync-diagnostics.ts";
import { publishNextCatalog } from "../ainuoke-source/catalog.ts";
import { accountFingerprint } from "../ainuoke-source/collector.ts";
import { randomUUID } from "node:crypto";
test("cancelled order stays searchable with reason and time but no operational panels", async (t) => {
  const f = await startCatalogFixture();
  t.after(f.close);
  const { capture } = await validateCatalogDiagnostic(
    reliableWorkerFixture(
      "catalog-discovery",
      "if report==6086103: mutate_rows(payload,lambda rows:rows[0].update(Status='已取消'))",
      [],
      3,
    ),
    selectedConfig,
    { mode: "catalog-discovery", contracts: [] },
    Date.now(),
  );
  await publishNextCatalog(
    f.pool,
    f.sourceKey,
    accountFingerprint(selectedConfig),
    randomUUID(),
    capture.bundle,
  );
  const env = process.env;
  process.env = {
    ...env,
    WEAVEOPS_NEXT_DIRECT: "1",
    WEAVEOPS_NEXT_MATERIAL_SYNC: "1",
  };
  t.after(() => {
    process.env = env;
  });
  await withDeskBrowser(
    t,
    { ...f, origin: f.base },
    async ({ command, login, visit, has, evaluate, screen, errors }) => {
      await command("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 950,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await login(f.admin);
      await visit("/order-center");
      await has("SYN-STYLE-1");
      assert(await evaluate(`[...document.querySelectorAll('.wb-orders button')].some(b=>b.innerText.includes("SYN-STYLE-1") && b.innerText.includes("已取消") && !b.querySelector("progress"))`));
      await evaluate(`(()=>{
        const s=[...document.querySelectorAll('.oc-server-order-toolbar select')]
          .find(el=>[...el.options].some(opt=>opt.value==="cancelled"));
        s.value="cancelled"; s.dispatchEvent(new Event("change",{bubbles:true}));
      })()`);
      await has("1–1 / 1");
      await has("SYN-SALES-1");
      assert(!await evaluate('document.body.innerText.includes("SYN-SALES-2")'));
      await screen("cancelled-filter");
      await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.includes("查看订单")).click()`);
      await has("订单状态 · 已取消");
      await has("销售合同已取消");
      await has("北京时间");
      assert(!await evaluate('/维护交期|物料追踪|出运批次|需要关注|订单变更历史/.test(document.querySelector("[data-order-workbench]").innerText)'));
      await screen("cancelled-order");
      await command("Emulation.setDeviceMetricsOverride", {width:390,height:844,deviceScaleFactor:1,mobile:true});
      await screen("cancelled-order-mobile");
      assert.deepEqual(errors, []);
    },
  );
});

test("Next drops events, unread counts and workbook rows even when freight is still cached", async t => {
  const f = await changeFixture(t,true);
  const changes = "cargo/material-changes";
  const workbook = "cargo/gps/materials?view=tracking-v4&exportFields="+encodeURIComponent("常用列");
  const read = path => f.request("follow",path,undefined,200,f.origin);
  const count = async () => (await f.pool.query("SELECT count(*) FROM material_change_events")).rows[0].count;
  const before = await count();
  const all = await read(changes);
  assert.equal(all.unread,4);
  const mine = await read(changes+"?orderId="+f.primary);
  assert(mine.unread > 0);
  const scroll = "cargo/gps/materials?view=tracking-v4&scroll=1";
  const first = await read(scroll);
  assert.match(first.revision, /^[a-f0-9]{64}$/);
  assert.equal(first.total, 4);
  assert(first.items.some(row => row.order === f.primary));
  const prior = await read(workbook);
  const own = await read(workbook+"&orderId="+f.primary);
  assert.equal(own.rows.length,1);
  assert.equal(prior.rows.length,4);
  const actor = await loadExistingBootstrapActor(f.pool,"demo");
  const c = await f.pool.connect();
  try {
    const link = (await c.query("SELECT * FROM sales_order_source_links WHERE sales_order_id=$1",[f.primary])).rows[0];
    await c.query("BEGIN");
    assert(await cancelBoundOrder(c,actor,{sourceId:link.external_id,contract:link.sales_contract_no,
      sourceKey:"synthetic",cause:"missing",runId:randomUUID(),previousRunId:randomUUID(),
      requestId:randomUUID(),capturedAt:new Date().toISOString()}));
    await c.query("COMMIT");
  } catch(e) {await c.query("ROLLBACK");throw e;} finally {c.release();}
  assert.equal(await count(),before);
  // A continuation from the old snapshot must not be appended to the new
  // one. Cancellation changes the revision even with the same freight feed.
  const refreshed = await read(scroll);
  assert.equal(refreshed.capturedAt, first.capturedAt);
  assert.notEqual(refreshed.revision, first.revision);
  assert.equal(refreshed.total, 3);
  assert(!Object.hasOwn(refreshed.contracts, f.primary));
  assert.deepEqual(refreshed.items.map(row => row.order),
    first.items.filter(row => row.order !== f.primary).map(row => row.order));
  const active = await read(changes);
  assert.equal(active.unread, all.unread - mine.unread);
  assert.equal(active.total, all.total - mine.total);
  assert(!JSON.stringify(active).includes("DEMO-670"));
  assert.deepEqual((await read(workbook)).rows, prior.rows.filter(r=>r[0]!==own.rows[0][0]));
  await withDeskBrowser(t, f, async ({login,visit,has,evaluate,screen,errors})=>{
    await login("follow");
    await visit("/materials");
    await has("斜纹布");
    assert(!await evaluate('document.body.innerText.includes("DEMO-670")'));
    await has("筛选合计 · 3 行");
    await screen("active-materials");
    const exported = await evaluate("fetch("+JSON.stringify("/api/v1/"+workbook)+").then(r=>r.json())");
    assert.deepEqual(exported.rows,(await read(workbook)).rows);
    assert.deepEqual(errors,[]);
  });
});
