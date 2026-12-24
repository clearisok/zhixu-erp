import { test } from "node:test";
import assert from "node:assert/strict";
import { projectFreight } from "../cargo/direct-freight.ts";
import { matchContracts, verifyGpsPhases } from "../cargo/gps-view.ts";
import { materialsByTrack } from "../cargo/tracking-index.ts";
import {
  available,
  route,
  values,
  columns,
  balance,
} from "../cargo/tracking-values.ts";
import { trackingPage, applicablePlan } from "../cargo/tracking-page.ts";
import { syntheticEdition } from "./gps-fixture.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";

const opt = {
  trim: false,
  extra: false,
  sort: -1,
  page: 0,
  q: "",
  flat: false,
  desc: false,
  advice: false,
};
function sample(
  pairs = [
    ["a", "sample1"],
    ["b", "sample2"],
  ],
) {
  const fields =
    "ExpContractNo id lx CnName QtyUnit TotalNum cgmxid cgnum rkmxid rknum ckmxid ckdh ckrq OutStoreNum cymxid cydh cyrq CYNum TransType insideorderno CnColor SupplyType GoodsNo InStorageNum Brand ckhdyc".split(
      " ",
    );
  const contracts = pairs.map(([id, c], i) => [id, c, i ? "S-01-1" : "S-01"]);
  const rows = [],
    parts = [];
  function line(
    k,
    id,
    n,
    supply,
    part,
    received,
    ship = false,
    color = "711 沙色",
  ) {
    const [, c, style] = contracts[k];
    const info = {
      ExpContractNo: c,
      id,
      lx: "面料",
      CnName: "演练面料",
      QtyUnit: "米",
      TotalNum: n,
      insideorderno: style,
      CnColor: color,
      SupplyType: supply,
      GoodsNo: "SKU",
      Brand: "演练品牌",
      ...(received
        ? {
            cgmxid: id,
            cgnum: n,
            rkmxid: id,
            rknum: received,
            InStorageNum: n + 1,
          }
        : {}),
      ...(ship
        ? {
            ckmxid: id,
            ckdh: "OUT",
            ckrq: "2026-12-28",
            ckhdyc: 12,
            OutStoreNum: 12,
            cymxid: id,
            cydh: "SEND",
            cyrq: "2026-12-23",
            CYNum: 12,
            TransType: "Express",
          }
        : {}),
    };
    rows.push(fields.map((k) => info[k] ?? null));
    if (part) parts.push([c, id, "演练面料", color, supply, n, part]);
  }
  line(0, 1, 1200, "自购", "", 1202, true);
  line(0, 2, 100, "自购", "", 47.1, false, "７１１-沙色");
  line(0, 3, 20, "厂供", "后包领条", 0);
  line(1, 4, 100, "自购", "", 81.9);
  line(1, 5, 80, "厂供", "大身", 0);
  line(1, 6, 10, "厂供", "滚条", 0);
  line(1, 7, 33, "自购", "", 33, false, "800黑色");
  rows.push(rows[0]);
  const gps = projectFreight(
    {
      at: "2026-12-24T04:00:00Z",
      contracts,
      materials: { report: "6087051", fields, rows },
      invoices: {
        report: "6087119",
        fields: ["ckbillno", "cybillno", "lx", "invoiceno"],
        rows: [["OUT", "SEND", "面料", "BL-CX-A"]],
      },
      declarations: {
        report: "6086020",
        fields: ["BillNo", "InvoiceNo"],
        rows: [["DECL", "BL-CX-A"]],
      },
      ledgers: {
        6087047: {
          fields: [
            "xshth",
            "id",
            "CnName",
            "cncolor",
            "SupplyType",
            "TotalNum",
            "PartName",
          ],
          rows: parts,
        },
      },
    },
    { orders: [], start: "2026-12-01", rules: [] },
  );
  return verifyGpsPhases(gps);
}
test("Full styles, original identities and normalized colors. Signed balance also drives sorting and planning.", () => {
  const gps = sample(),
    linked = matchContracts(
      gps,
      gps.orders.map((o) => ({
        id: o.sourceId,
        contract: o.contract,
        sourceId: o.sourceId,
      })),
    );
  const read = (params) =>
    trackingPage(gps, linked, { ...opt, ...params }, null);
  const grouped = read({ q: "711" });
  assert.equal(grouped.total, 2);
  assert.equal(grouped.items.length, 2);
  const [short, zero, over] = read({ flat: true, sort: 11 }).items;
  assert.equal(short.d.length, 3);
  assert.equal(short.i.length, 2);
  assert.equal(short.style, "S-01");
  assert.equal(over.style, "S-01-1");
  assert.equal(zero.color, "800黑色");
  assert.equal(columns.length, 22);
  assert.deepEqual(
    values(short, opt, gps.day).slice(7, 12),
    [1300, 1300, 1300, 1249.1, -50.9],
  );
  assert.equal(values(over, opt, gps.day)[11], 1.9);
  assert.equal(values(over, { ...opt, trim: true }, gps.day)[11], -8.1);
  assert.equal(values(zero, opt, gps.day)[11], 0);
  assert.equal(balance(0.3, 0.1 + 0.2), 0);
  assert.equal(balance(null, 1), null);
  assert.equal(values({ ...over, unverified: true }, opt, gps.day)[11], null);
  assert.equal(read({ flat: true, sort: 11, desc: true }).items[0].id, over.id);
  assert.equal(read({ q: "７１１", flat: true }).items.length, 2);
  assert.equal(available(short, opt, gps.day), 1237.1);
  assert.equal(
    available(
      { ...short, o: [...short.o, { n: 100, e: 0, sid: "" }] },
      opt,
      gps.day,
    ),
    1137.1,
  );
  assert.equal(available(short, { ...opt, extra: true }, gps.day), null);
  const reversed = { ...short, o: [...short.o, { n: -8, e: 0, sid: "" }] };
  assert.equal(available(reversed, opt, gps.day), null);
  const excessShipment = {
    ...reversed,
    i: [{ n: 4, e: 0 }],
    b: short.b.map((t) => ({ ...t, day: gps.day, arr: gps.day, e: 0 })),
  };
  for (const extra of [false, true]) {
    const choice = { ...opt, extra };
    assert.equal(values(excessShipment, choice, gps.day)[18], 0);
    assert.equal(available(excessShipment, choice, gps.day), null);
    assert.equal(
      values({ ...excessShipment, incomplete: true }, choice, gps.day)[20],
      "待核",
    );
  }
  assert.equal(trackingPage(gps, [], opt, null).total, 0);
  assert.ok(!JSON.stringify(gps.orders).includes("后包领条"));
  assert.equal(materialsByTrack.get(gps.orders[0]).length, 1);
  assert.equal(
    applicablePlan(short, [
      { start: "2027-01-04", color: "800黑色" },
      { start: "2027-01-16", color: "沙色" },
      { start: "2027-02-21", color: null },
    ]),
    "2027-01-16",
  );
  assert.equal(route("", gps.day, short.name), null);
  assert.deepEqual(
    [26, 18, 16, 12, 11].map(
      (n) =>
        route("2027-01-" + String(n).padStart(2, "0"), "2027-01-01", short.name)
          .mode,
    ),
    ["海运", "陆运", "快陆", "快递", ""],
  );
});

test(
  "Only Next direct with current grants. Grouped and flat, events, return, reservation and original entry",
  { timeout: 110000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const edition = await syntheticEdition(f.pool);
    edition.gps = sample([
      ...new Map(
        edition.gps.orders.map((o) => [o.sourceId, [o.sourceId, o.contract]]),
      ).values(),
    ]);
    edition.materialSync = async () => {
      throw Error("original index absent");
    };
    const origin = await f.serve("enabled", edition);
    const path = "cargo/gps/materials?view=tracking-v4";
    const request = (role, suffix, status = 200) =>
      f.request(role, path + suffix, undefined, status, origin);
    await request("finance", "", 403);
    await request("buyer", "&page=-1", 400);
    await request("buyer", "&q=one&q=two", 400);
    await request("buyer", "&report=1", 400);
    assert.equal((await request("buyer", "&advice=1")).canPlan, false);
    assert.equal((await request("follow", "&advice=1")).canPlan, true);
    assert.equal(
      (await request("follow", "&orderId=00000000-0000-4000-8000-000000000001"))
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
        has,
        screen,
        errors,
      }) => {
        const click = async (text) => {
          const expr =
            "Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()===" +
            JSON.stringify(text) +
            ")";
          await until("!!" + expr, text);
          await evaluate("(" + expr + ").click()");
        };
        await login("buyer");
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 980,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await visit("/materials");
          await has("演练面料");
          await until(
            "document.querySelectorAll('.mt-grid table').length===2",
            "two styles",
          );
          assert.deepEqual(
            await evaluate(
              "Array.from(document.querySelectorAll('[data-field=入库差额]'),b=>[b.textContent.trim(),getComputedStyle(b).color]).sort()",
            ),
            [
              ["-50.9", "rgb(199, 59, 49)"],
              ["0", "rgb(8, 123, 105)"],
              ["1.9", "rgb(8, 123, 105)"],
            ],
          );
          await screen("tracking-" + width);
          await click("平铺列表");
          await until(
            "document.querySelectorAll('.mt-flat table').length===1",
            "one table",
          );
          await click("-50.9");
          await has("累计入库");
          await screen("events-" + width);
          for (const tab of [
            "需求",
            "实际需求",
            "采购",
            "入库",
            "出库",
            "出运",
            "到厂",
            "全部事件",
          ]) {
            await evaluate(
              "Array.from(document.querySelectorAll('.mt-events-nav button')).find(b=>b.textContent===" +
                JSON.stringify(tab) +
                ").click()",
            );
            await until(
              "document.querySelector('.mt-events-nav [aria-pressed=true]')?.textContent===" +
                JSON.stringify(tab),
              tab,
            );
          }
          await click("返回物料详情");
          await until(
            "!!document.querySelector('.mt-flat table')",
            "preserved view",
          );
          await click("全部 22 列");
          await until(
            "document.querySelectorAll('.mt-wide th').length===22",
            "22 columns",
          );
          await screen("all-" + width);
          await click("出运建议");
          await has("已提 · 快递");
          await screen("advice-" + width);
          await click("原核对");
          await has("返回物料详情");
        }
        assert.deepEqual(errors, []);
      },
    );
  },
);
