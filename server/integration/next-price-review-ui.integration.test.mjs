import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { closingFixture } from "./closing-fixture.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { CLOSING_READ_PERMISSIONS } from "../closing/contract.ts";
import { previewSaleAdjustment, commitSaleAdjustment } from "../sales-orders/sale-adjustment-service.ts";

const staticDirectory = resolve("dist/client");
const dialog = ".wn-price-review";
const button = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ').click()';
const action = (label) => '[...document.querySelectorAll(".wn-price-review button")].find(b=>b.innerText===' + JSON.stringify(label) + ').click()';
async function reviewBrowser(t, f, roles, run) {
  const writes = [];
  f.server.on("request", (request) => {
    if (request.url.startsWith("/api/v1/closing") && request.method !== "GET") writes.push(request.method);
  });
  await withDeskBrowser(t, { origin: f.base, login: async name => roles[name].cookie }, async (b) => {
    const size = (width, height) => b.command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    const open = async (name) => {
      await b.login(name);
      await b.visit("/closing-center?year=2027");
      await b.has("管理 2027-02");
      if (name !== "hidden") {
        await b.evaluate(button('button[aria-label="核对 2027-02 价格"]'));
        await b.until('document.querySelector(".wn-price-review .wr-summary")!==null', "monthly read");
      }
    };
    await size(1440, 950);
    await run({ ...b, size, open, contents: () => b.evaluate('document.querySelector(".wn-price-review").innerText') });
    assert.deepEqual(b.errors, []);
  });
  assert.deepEqual(writes, []);
  assert.deepEqual(f.errors, []);
}

test("N1 monthly review shows independent blockers, dates, original orders and authorized channels on desktop and mobile", { timeout: 120000 }, async t => {
  const f = await closingFixture(t, false, true, { staticDirectory });
  const a = await f.order();
  await f.order(false);
  const roles = { full: f.editor,
    sales: await f.user("price.sales", [...CLOSING_READ_PERMISSIONS,"commercial.sale.view"]),
    work: await f.user("price.work", [...CLOSING_READ_PERMISSIONS,"commercial.labor.view"]),
    hidden: await f.user("price.hidden", CLOSING_READ_PERMISSIONS),
  };
  await reviewBrowser(t, f, roles, async ({ open, screen, evaluate, contents, has, until, size, command }) => {
    await open("full");
    const text = await contents();
    for (const part of ["缺期间税率","原单未采用成交版本","工价币种不是 USD","¥113","$2.5","共 4 条"]) assert.ok(text.includes(part), part + text);
    assert.ok(await evaluate('[...document.querySelectorAll(".wn-price-review a")].some(a=>a.getAttribute("href")==="/order-center/server-detail?id=' + a.id + '" && a.target==="_blank")' ));
    assert.ok(await evaluate('document.querySelector(".wn-price-review .qc-modal-body").scrollWidth<=document.querySelector(".wn-price-review .qc-modal-body").clientWidth+1'));
    await screen("n1-pending");
    await size(390,844);
    await until('innerWidth===390', "mobile");
    assert.ok(await evaluate('Array.from(document.querySelectorAll(".wn-price-review, .wn-price-review .qc-modal-body, .wn-price-review td")).every(e=>e.scrollWidth<=e.clientWidth+1)'));
    await screen("n1-phone");
    await size(1440,950);
    await command("Input.dispatchKeyEvent", {type: "keyDown", key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await until('!document.querySelector(".wn-price-review")', "escape");
    await evaluate(button('button[aria-label^="查看 2027-03"]'));
    await evaluate(button('button[aria-label="核对 2027-03 价格"]'));
    await has("当前范围内没有待核价格");
    await open("sales");
    assert.doesNotMatch(await contents(), /USD|工价币种|\$2/u);
    assert.match(await contents(), /缺期间税率/u);
    await open("work");
    assert.doesNotMatch(await contents(), /税率|¥|销售|CNY/u);
    assert.match(await contents(), /工价币种不是 USD/u);
    await evaluate(action("本月全部"));
    await has("共 4 条");
    await open("hidden");
    assert.equal(await evaluate('document.querySelector(".wb-period-actions").innerText.includes("核对价格")'), false);
    assert.equal(await evaluate('!!document.querySelector("' + dialog + '")'), false);
  });
});

test("N1 after a later negotiation the locked version and prices stay visible, unaffected orders remain in all", { timeout: 120000 }, async t => {
  const f = await closingFixture(t, false, true, { staticDirectory });
  const a = await f.usdOrder();
  await f.usdOrder();
  const periodId = (await f.apply({ action:"create_period", month:"2027-02", taxRatePercent:"13", taxRateConfirmed:true, remark:"" })).result.periodId;
  const synced = await f.apply({ action:"sync_month_outputs", periodId, expectedPeriodVersion:1, channels:{sales:true,work:true}, reason:"Synthetic adoption" });
  const confirmed = await f.apply({ action:"confirm_period", periodId, expectedPeriodVersion:synced.result.periodVersion, reason:"" });
  await f.apply({ action:"lock_period", periodId, expectedPeriodVersion:confirmed.result.periodVersion, reason:"" });
  const rule = {kind:"amount", value:"1"};
  const row = (await previewSaleAdjustment(f.pool, f.editor.actor, { rule, items:[{salesOrderId:a.id}] })).items[0];
  assert.equal(row.status, "ready");
  const result = await commitSaleAdjustment(f.pool, f.editor.actor, {requestId:randomUUID(),reason:"Synthetic new price",rule,
    items:[{salesOrderId:a.id,expectedVersion:row.expectedVersion,fingerprint:row.fingerprint}]});
  assert.equal(result.items[0].status, "updated");
  await reviewBrowser(t, f, {full:f.editor}, async ({open,screen,evaluate,contents,has,until})=>{
    await open("full");
    const text = await contents();
    for (const part of ["已锁定","冻结 V1 · 当前 V2","原单已换成交版本","共 2 条","¥113","$2.5"]) assert.ok(text.includes(part),part+text);
    assert.doesNotMatch(text,/¥114|¥112/u);
    await evaluate(action("本月全部"));
    await has("共 4 条");
    await until('document.querySelector(".wr-bar [aria-pressed=true]").getAnimations().length===0', "settled filter");
    await screen("n1-frozen");
    await evaluate(action("待核"));
    await has("共 2 条");
    await evaluate(action("刷新清单"));
    await has("原单已换成交版本");
  });
});

test("N1 pages within the current month, never within the annual detail page", { timeout:120000 }, async t => {
  const f = await closingFixture(t, false, true, { staticDirectory });
  for (let index=0; index<14; index++) await f.order(false);
  await reviewBrowser(t, f, {full:f.editor}, async ({open,has,evaluate,until})=>{
    await open("full");
    await has("1–25 / 共 28 条");
    const ids = 'Array.from(document.querySelectorAll(".wn-price-review tbody tr"),r=>r.querySelector("a").href+r.children[1].innerText)';
    const first = await evaluate(ids);
    assert.equal(first.length,25);
    await evaluate(action("下一页"));
    await has("26–28 / 共 28 条");
    const last = await evaluate(ids);
    assert.equal(new Set([...first,...last]).size,28);
    await evaluate(action("本月全部"));
    await has("1–25 / 共 28 条");
    await until('document.querySelector(".wr-bar [aria-pressed=true]").innerText==="本月全部"', "scope");
    assert.deepEqual(await evaluate(ids),first);
  });
});
