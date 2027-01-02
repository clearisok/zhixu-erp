import { test } from "node:test";
import assert from "node:assert/strict";
import { projectFreight } from "../cargo/direct-freight.ts";
import { matchContracts, verifyGpsPhases } from "../cargo/gps-view.ts";
import { demandView, decision } from "../cargo/demand-model.ts";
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
  revision = false,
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
  if (revision === true) line(1, 8, 125, "厂供", "大身", 0);
  if (revision === "link") {
    line(1, 9, 29, "厂供", "大身", 0, false, "800黑色");
    line(1, 10, 36, "厂供", "大身", 0, false, "900绿色");
    rows.at(-1)[fields.indexOf("GoodsNo")] = "another-sku";
  }
  if (revision === "units") {
    line(1, 11, 9, "厂供", "", 0, false, "910黄色");
    rows.at(-1)[fields.indexOf("lx")] = "辅料";
  }
  const requests = [];
  if (Array.isArray(revision)) {
    fields.push("ProductSpec", "CnComposition");
    for (const row of rows) row.push(null, null);
    const source = ["ExpContractNo", "id", "CnName", "CnColor", "SupplyType", "TotalNum", "QtyUnit"];
    for (const [index, item] of revision.entries()) {
      const row = {
        ExpContractNo: contracts[0][1], insideorderno: contracts[0][2],
        id: 100 + index, lx: "辅料", CnName: item.name ?? "涤纶线", CnColor: item.color ?? "蓝",
        GoodsNo: item.code ?? "THREAD", Brand: "演练品牌", SupplyType: "自购",
        ProductSpec: item.spec, CnComposition: item.composition,
        TotalNum: item.n ?? 12000, QtyUnit: item.to ?? "个",
      };
      const add = value => rows.push(fields.map(k => value[k] ?? null));
      add(row);
      if ("duplicate" in item) add({ ...row, ProductSpec: item.duplicate });
      requests.push(source.map(k => k === "QtyUnit" ? (item.from ?? "码") : row[k]));
    }
  }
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
        6086259: {
          fields: ["ExpContractNo", "id", "CnName", "CnColor", "SupplyType", "TotalNum", "QtyUnit"],
          rows: requests,
        },
        ...(revision === "units"
          ? {
              6086257: {
                fields: [
                  "ExpContractNo",
                  "id",
                  "CnName",
                  "CnColor",
                  "SupplyType",
                  "TotalNum",
                  "QtyUnit",
                ],
                rows: [
                  [contracts[1][1], 7, "演练面料", "800黑色", "自购", 33, "码"],
                ],
              },
            }
          : {}),
        6086930: {
          fields: ["ExpContractNo", "id", "lx", "BillNo", "Num", "qtyunit", "status"],
          rows: [[contracts[0][1], 1, "面料", "SEND", 12, "米", "草拟"]],
        },
        6087047: {
          fields: [
            "xshth",
            "id",
            "CnName",
            "cncolor",
            "SupplyType",
            "TotalNum",
            "PartName",
            "createTime",
          ],
          rows: parts.map((p) => [...p, "2026-11-04 09:00:23"]),
        },
      },
    },
    { orders: [], start: "2026-12-01", rules: [] },
  );
  return verifyGpsPhases(gps);
}
function spools(lines, saved = []) {
  const track = sample(undefined, lines).orders[0];
  // An older global factor must neither override a genuine size nor fill a gap.
  const rules = [
    { kind: "辅料", name: "涤纶线", from: "码", to: "个", factor: 1 / 4000 },
    { kind: "辅料", name: "涤纶线", from: "个", to: "码", factor: 4000 },
    { kind: "辅料", name: "贴纸", from: "张", to: "个", factor: 1 },
  ];
  return demandView(saved, rules).items(track, "order").filter(t => t.row.name !== "演练面料");
}

test("Spool lengths come from each verified request, in both directions, with original units intact", () => {
  const rows = spools([
    { spec: "3000码/个", duplicate: "3000码/个" },
    { spec: "４０００码／筒" },
    { composition: "每筒5000码", n: 12500 },
    { spec: "40/2 3500码/筒", n: 2, from: "个", to: "码" },
    { name: "贴纸", from: "张", n: 16 },
    { name: "其他线", spec: "3000码/个" },
  ]);
  assert.equal(rows.length, 6);
  const ordered = rows.map(t => t.row).sort((a, b) => Number(a.choices[0].id) - Number(b.choices[0].id));
  assert.deepEqual(ordered.map(r => r.quantity), [4, 3, 2.5, 7000, 16, null]);
  assert.deepEqual(ordered.slice(0, 4).map(r => r.yardsPerSpool), [3000, 4000, 5000, 3500]);
  assert.deepEqual(ordered.slice(0, 4).map(r => [r.choices[0].n, r.choices[0].unit, r.unit]), [
    [12000, "码", "个"], [12000, "码", "个"], [12500, "码", "个"], [2, "个", "码"],
  ]);
  assert.equal(ordered[5].issue, "单位不统一");
});

test("Missing, ambiguous and conflicting spool specifications block demand, balances and confirmation", () => {
  for (const line of [
    { code: "4000码/个" }, { spec: "4000" }, { spec: "4000码" }, { spec: "4000码/箱" },
    { spec: "4000码/个", duplicate: "3000码/个" }, { spec: "4000码/个", duplicate: null },
    { spec: "4000码/个", composition: "5000码/个" }, { spec: "3000 / 4000码/个" },
    { spec: "4000码/个、5000码/个" }, { spec: "0码/个" }, { spec: "3.5码/个" },
    { spec: "线号4000", n: 2, from: "个", to: "码" },
  ]) {
    const [b] = spools([line]);
    assert.equal(b.row.status, "blocked", JSON.stringify(line));
    assert.equal(b.row.issue, "每筒码数待核");
    assert.equal(b.row.quantity, null);
    assert.equal(b.row.choices[0].amount, null);
    assert.equal(values({ ...b.material, demand: b.row }, opt, "2027-01-02")[11], null);
    assert.throws(() => decision(b, b.row.recommended));
  }
  const masked = [
    { composition: "全涤", spec: "3000码/个" },
    { composition: "全涤", spec: "5000码/个" },
  ];
  const separated = spools(masked);
  assert.deepEqual(separated.map(b => b.row.quantity), [4, 2.4]);
  assert.notEqual(separated[0].row.key, separated[1].row.key);
  assert.match(separated[0].row.spec, /3000码/);
  const confirmed = decision(separated[0], separated[0].row.recommended);
  const [left] = spools([masked[0]],
    [{ orderId: "order", key: separated[0].row.key, version: 1, value: confirmed }]);
  assert.equal(left.row.status, "confirmed");
  const [same] = spools([{ from: "个", to: "个", n: 8 }]);
  assert.equal(same.row.quantity, 8);
  const [initial] = spools([{ composition: "全涤", spec: "3000码/个" }]);
  const value = decision(initial, initial.row.recommended);
  const [updated] = spools([{ composition: "全涤", spec: "4000码/个" }],
    [{ orderId: "order", key: initial.row.key, version: 1, value }]);
  assert.equal(updated.row.quantity, 4);
  assert.equal(updated.row.status, "changed");
  assert.equal(updated.row.issue, "待确认");
  assert.equal(updated.row.choices[0].amount, 3);
  const legacy = spools(masked, [{ orderId: "order", key: initial.row.key, version: 1, value }]);
  assert.equal(legacy.length, 1, "never duplicate a saved aggregate");
  assert.equal(legacy[0].row.issue, "每筒码数待核");
  assert.equal(legacy[0].row.status, "changed");
  assert.equal(legacy[0].row.quantity, 4);
});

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
  assert.equal(columns.length, 27);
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
    b: short.b.map((t) => ({ ...t, outbound: "shipped", day: gps.day, arr: gps.day, e: 0 })),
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
    const board = "production-scheduling/lines";
    const { rows } = await f.request("planner", board, undefined, 200, origin);
    const linked = rows.find(r => edition.gps.orders.some(o => o.contract === r.contract));
    assert.ok(linked);
    assert.equal(linked.kit.asOf, edition.gps.day);
    const detail = board + "/kits?order=" + linked.j;
    const kit = await f.request("planner", detail, undefined, 200, origin);
    assert.equal(kit.contracts[0].contract, linked.contract);
    assert.equal(kit.contracts[0].qty, linked.q);
    await f.request("finance", detail, undefined, 403, origin);
    const path = "cargo/gps/materials?view=tracking-v4";
    const request = (role, suffix, status = 200) =>
      f.request(role, path + suffix, undefined, status, origin);
    await request("finance", "", 403);
    await request("finance", "&scroll=1", 403);
    await request("buyer", "&scroll=2", 400);
    await request("buyer", "&scroll=1&advice=1&exportFields=advice", 400);
    const batch = await request("buyer", "&scroll=1&page=0");
    assert.match(batch.revision, /^[a-f0-9]{64}$/);
    assert.equal(batch.size, 25);
    assert.equal((await request("buyer", "&scroll=1")).revision, batch.revision);
    assert.notEqual((await request("follow", "&scroll=1")).revision, batch.revision);
    assert.equal((await request("buyer", "&scroll=1&advice=1")).canPlan, false);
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
            "document.querySelectorAll('.mt-flat table').length===1",
            "one flat list",
          );
          assert.deepEqual(
            await evaluate(
              "Array.from(document.querySelectorAll('[data-field=需求入库差]'),b=>[b.textContent.trim(),getComputedStyle(b).color]).sort()",
            ),
            [
              ["-50.9", "rgb(199, 59, 49)"],
              ["0", "rgb(8, 123, 105)"],
              ["1.9", "rgb(8, 123, 105)"],
            ],
          );
          await screen("tracking-" + width);
          assert.doesNotMatch(await evaluate("document.body.innerText"), /按款分组|平铺列表|仅看待确认|原核对/);
          await click("-50.9");
          await has("累计入库");
          await screen("events-" + width);
          for (const tab of [
            "需求",
            "原始申购",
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
          await click("全部列");
          await until(
            "document.querySelectorAll('.mt-wide th').length===26",
            "26 columns",
          );
          await screen("all-" + width);
          await click("出运建议");
          await has("已提 · 快递");
          await screen("advice-" + width);
          assert.doesNotMatch(await evaluate("document.querySelector('.ops-page-actions').innerText"), /原核对/);
          await visit("/materials?source=gps");
          await has("返回物料详情");
        }
        await visit("/materials");
        await until("!!document.querySelector('[data-field=需求]')", "demand");
        await evaluate("document.querySelector('[data-field=需求]').click()");
        await has("选择需求依据");
        await click("按采购数量");
        await screen("demand-choice");
        await click("确认需求");
        await has("已确认 1 行需求");
        await has("撤销确认");
        await screen("demand-saved");
        await click("撤销确认");
        await click("确认撤销");
        await has("已撤销需求确认");
        await click("返回物料详情");
        await evaluate(
          "document.querySelector('[aria-label=物料设置]').click()",
        );
        await has("口径设置");
        await screen("demand-settings");
        await has("隐藏海外采购");
        await has("出运口径");
        await click("需求确认记录");
        await has("撤销");
        await click("返回物料");
        const pairs = [
          ...new Map(
            edition.gps.orders.map((o) => [
              o.sourceId,
              [o.sourceId, o.contract],
            ]),
          ).values(),
        ];
        edition.gps = sample(pairs, "link");
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await visit("/materials");
        const first =
          "[data-field=需求][aria-label*='S-01-1'][aria-label*='711']";
        await until(
          "!!document.querySelector(" + JSON.stringify(first) + ")",
          "linked row",
        );
        await evaluate(
          "document.querySelector(" + JSON.stringify(first) + ").click()",
        );
        await has("同批同料");
        await has("单独勾选");
        await has("共确认 2 行");
        await screen("demand-batch");
        await click("确认需求");
        await has("已确认 2 行需求");
        const rows = (await request("buyer", "&flat=1")).items;
        assert.deepEqual(
          rows
            .filter((r) => r.demand.status === "confirmed")
            .map((r) => r.demand.quantity)
            .sort(),
          [29, 80],
        );
        assert.equal(
          rows.find((r) => r.color === "900绿色").demand.status,
          "auto",
        );
        edition.gps = sample(pairs, true);
        await visit("/materials");
        await has("有更新");
        await evaluate(
          "document.querySelector(" + JSON.stringify(first) + ").click()",
        );
        await has("上次采用");
        await has("新增");
        await click("采用最新建议");
        await screen("demand-update");
        await click("更新需求");
        await has("已确认 1 行需求");
        assert.equal(
          (await request("buyer", "&q=711")).items.find(
            (r) => r.style === "S-01-1",
          ).demand.quantity,
          125,
        );
        edition.gps = sample(pairs, [
          { spec: "3000码/个", n: 12000, color: "蓝线" },
          { spec: "每筒5000码", n: 2, from: "个", to: "码", color: "白线" },
          { spec: "4000码/个", color: "红线" },
          { code: "NO-SPEC", color: "灰线" },
        ]);
        await visit("/materials");
        await has("每筒码数待核");
        await screen("thread-list");
        for (const [color, size, original] of [["蓝线", "3,000", "12,000 码"], ["白线", "5,000", "2 个"]]) {
          const demand = "[data-field=需求][aria-label*='" + color + "']";
          await until("!!document.querySelector(" + JSON.stringify(demand) + ")", color);
          await evaluate("document.querySelector(" + JSON.stringify(demand) + ").click()");
          await has("按规格换算 · 1 个 = " + size + " 码");
          await has(original);
          await screen("thread-" + color);
          await click("返回物料详情");
        }
        await click("设置");
        await click("单位换算");
        await has("按规格中的每筒码数换算");
        assert.equal(await evaluate("!!document.querySelector('.mt-choices form')"), false);
        await screen("thread-settings");
        assert.deepEqual(errors, []);
      },
    );
  },
);

test("Team decisions survive a new snapshot. A new version requires explicit adoption, stale batches cannot overwrite it", async (t) => {
  const f = await startFulfillment(t);
  const edition = await syntheticEdition(f.pool);
  const pairs = [
    ...new Map(
      edition.gps.orders.map((o) => [o.sourceId, [o.sourceId, o.contract]]),
    ).values(),
  ];
  edition.gps = sample(pairs);
  edition.materialSync = async () => {
    throw Error("unused");
  };
  const origin = await f.serve("enabled", edition);
  const req = (role, path, body, status = 200) =>
    f.request(role, "cargo/" + path, body, status, origin);
  const getList = async (suffix = "") =>
    (await req("buyer", "gps/materials?view=tracking-v4&flat=1" + suffix))
      .items;
  await req("finance", "demand", undefined, 403);
  await req("buyer", "demand?key=bad", undefined, 400);
  await req("buyer", "demand", { changes: [] }, 400);
  const all = await getList();
  const fabric = all.find(
    (r) => r.style === "S-01-1" && r.color.startsWith("711"),
  );
  const path = "demand?orderId=" + fabric.order + "&key=" + fabric.demand.key;
  const read = () => req("buyer", path);
  const { row, peers } = await read();
  assert.equal(row.quantity, 80);
  assert.equal(row.purchase, 100);
  assert.equal(peers.length, 1);
  const change = (
    { key, orderId, version, fingerprint },
    selection = { kind: "purchase" },
  ) => ({ orderId, key, version, fingerprint, selection });
  const post = (changes, status = 200) =>
    req("buyer", "demand", { changes }, status);
  const initial = change(row);
  await req("follow", "demand", { changes: [initial] }, 403);
  await post([{ ...initial, quantity: 9999 }], 400);
  await post(
    [initial, change(peers[0], { kind: "lines", ids: ["fake"] })],
    400,
  );
  assert.equal((await read()).row.version, 0);
  await post([initial]);
  await post([initial], 409);
  const saved = (await read()).row;
  assert.equal(saved.status, "confirmed");
  assert.equal(saved.quantity, 100);
  const shared = await req("follow", path);
  assert.equal(shared.canEdit, false);
  assert.equal(shared.row.quantity, 100);
  assert.equal(shared.history.length, 0);
  await post([change(peers[0]), change(saved)], 409);
  assert.equal((await read()).peers[0].version, 0);
  edition.gps = sample(pairs);
  assert.equal((await read()).row.status, "confirmed");
  edition.gps = sample(pairs, true);
  const updated = (await read()).row;
  assert.equal(updated.status, "changed");
  assert.equal(updated.quantity, 100);
  assert.deepEqual(updated.recommended, { kind: "lines", ids: ["8"] });
  assert.equal((await getList("&review=1")).length, 1);
  await post([change(saved)], 409);
  await post([change(updated, updated.recommended)]);
  const approved = await read();
  assert.equal(approved.row.status, "confirmed");
  assert.equal(approved.row.quantity, 125);
  assert.equal(approved.row.version, 2);
  assert.deepEqual(
    approved.history.map((h) => h.value.quantity),
    [125, 100],
  );
  assert.equal((await getList("&review=1")).length, 0);
  assert.equal(
    values(
      (await getList()).find((r) => r.demand.key === row.key),
      opt,
      edition.gps.day,
    )[11],
    -43.1,
  );
  await post([change(approved.row, { kind: "undo" })]);
  assert.equal((await read()).row.status, "review");
  assert.equal((await req("buyer", "demand")).history[0].value, null);
});

test("Overseas trims stay available. Unit conversion requires both settings and execution permissions", async (t) => {
  const f = await startFulfillment(t);
  const edition = await syntheticEdition(f.pool);
  const pairs = [
    ...new Map(
      edition.gps.orders.map((o) => [o.sourceId, [o.sourceId, o.contract]]),
    ).values(),
  ];
  edition.gps = sample(pairs, "units");
  edition.materialSync = async () => {
    throw Error("unused");
  };
  const origin = await f.serve("enabled", edition);
  const req = (role, path, body, status = 200) =>
    f.request(role, "cargo/" + path, body, status, origin);
  const list = async (suffix = "") =>
    (await req("buyer", "gps/materials?view=tracking-v4&flat=1" + suffix))
      .items;
  assert.equal((await list()).length, 3);
  assert.equal((await list("&overseas=1")).length, 4);
  assert.equal(
    (await list("&overseas=1&q=海外采购"))[0].demand.status,
    "overseas",
  );
  assert.equal((await list("&review=1"))[0].demand.issue, "单位不统一");
  const { rules } = await req("buyer", "demand");
  assert.equal(rules.length, 1);
  const unit = {
    kind: "面料",
    name: "演练面料",
    from: "码",
    to: "米",
    version: 0,
    factor: 0.9144,
  };
  await req("buyer", "demand", { unit }, 403);
  await f.pool.query(
    "INSERT INTO app_role_permissions VALUES ('drill-follow','style_progress.settings.edit'),('drill-buyer','style_progress.settings.edit')",
  );
  await req("follow", "demand", { unit }, 403);
  await req("buyer", "demand", { unit: { ...unit, factor: -1 } }, 400);
  await req("buyer", "demand", { unit });
  await req("buyer", "demand", { unit }, 409);
  assert.equal((await list("&q=800"))[0].demand.quantity, 30.1752);
  await req("buyer", "demand", { unit: { ...unit, factor: null, version: 1 } });
  assert.equal((await list("&q=800"))[0].demand.issue, "单位不统一");
  edition.gps = sample(pairs, [{ spec: "3000码/个" }, { spec: "4000码/个" }, { spec: "" }]);
  const thread = { kind: "辅料", name: "涤纶线", from: "码", to: "个", version: 0, factor: 0.00025 };
  await req("buyer", "demand", { unit: thread }, 400);
  assert.equal((await req("buyer", "demand")).rules.find(r => r.name === "涤纶线").factor, null);
  const converted = await list("&q=" + encodeURIComponent("涤纶线"));
  assert.deepEqual(converted.map(r => r.demand.quantity).sort(), [3, 4, null]);
  assert.equal(converted.find(r => r.demand.issue).demand.issue, "每筒码数待核");
  for (const r of converted) {
    const { row } = await req("buyer", "demand?orderId=" + r.order + "&key=" + r.demand.key);
    assert.equal(row.quantity, r.demand.quantity);
    assert.equal(row.choices[0].unit, "码");
    assert.equal(row.unit, "个");
  }
});

test(
  "Next ledgers keep the same rows on focus, blank clicks and same-query polls but hide revoked access",
  { timeout: 60000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const edition = await syntheticEdition(f.pool);
    edition.gps = sample([
      ...new Map(
        edition.gps.orders.map((o) => [o.sourceId, [o.sourceId, o.contract]]),
      ).values(),
    ]);
    edition.materialSync = async () => {
      throw Error("unexpected legacy query");
    };
    const origin = await f.serve("enabled", edition);
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        login,
        visit,
        command,
        evaluate,
        has,
        until,
        errors,
        screen,
      }) => {
        await login("buyer");
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 945,
          deviceScaleFactor: 1,
          mobile: false,
        });
        // Trigger the real five-minute callbacks without waiting five minutes.
        await command("Page.addScriptToEvaluateOnNewDocument", {
          source: `{
          const interval = window.setInterval.bind(window);
          window.polls = new Map();
          const clear = window.clearInterval.bind(window);
          window.setInterval = (fn, ms, ...args) => {
            const id = interval(fn, ms, ...args);
            if (ms === 300000) window.polls.set(id, fn);
            return id;
          };
          window.clearInterval = id => { window.polls.delete(id); clear(id) };
        }`,
        });
        const reads = `performance.getEntriesByType('resource')
        .map(r => new URL(r.name).pathname).filter(p=>p.startsWith('/api/v1/'))`;
        const refocus = `
        window.dispatchEvent(new Event('blur'));
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'))`;
        for (const page of ["transit", "materials"]) {
          const transit = page === "transit";
          await visit("/" + page);
          // The snapshot predates this dispatch. It belongs in the full catalogue.
          if (transit) {
            const filter = "document.querySelector('select[aria-label=筛选来源批次]')";
            await until("!!"+filter+"?.querySelector('option[value=全部批次]')","shipment filter");
            await evaluate("(()=>{const s="+filter+";s.value='全部批次';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
          }
          await has(transit ? "BL-CX" : "演练面料");
          const input =
            "document.querySelector('.wg-panel input[type=search]')";
          await evaluate(input + ".focus()");
          await command("Input.insertText", {
            text: transit ? "BL-CX" : "演练",
          });
          if (!transit) {
            await until(
              `${reads}.filter(p=>p.endsWith('/gps/materials')).length >= 2`,
              "filtered rows",
            );
            await evaluate(
              "[...document.querySelectorAll('.mt-columns button')].at(-1).click()",
            );
            await until("!!document.querySelector('.mt-wide th')", "wide view");
          }
          await until("!!document.querySelector('.wg-scroll table')", "ledger");
          await evaluate(`window.grid = document.querySelector('.wg-scroll');
          grid.scrollLeft=360;
          window.savedLeft=grid.scrollLeft;
          window.savedText=${input}.value;
          performance.clearResourceTimings()`);
          if (!transit) assert.ok(await evaluate("savedLeft>0"));
          const stable = `grid.isConnected && grid.scrollLeft===savedLeft &&
          ${input}?.value===savedText && !!savedText`;
          const point = await evaluate(`(() => {
          const box=document.querySelector('.wg-panel').getBoundingClientRect();
          return {x:box.x+3, y:box.y+3};
        })()`);
          for (const type of ["mousePressed", "mouseReleased"])
            await command("Input.dispatchMouseEvent", {
              ...point,
              type,
              button: "left",
              clickCount: 1,
            });
          await evaluate(
            "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))",
          );
          assert.equal(await evaluate(stable), true);
          assert.deepEqual(
            await evaluate(`${reads}.filter(p=>p.includes('/cargo/'))`),
            [],
          );
          await evaluate(refocus);
          await until(
            `${reads}.includes('/api/v1/auth/permissions') && ${reads}.includes('/api/v1/auth/me')`,
            "focus checks",
          );
          const paths = await evaluate(reads);
          t.diagnostic(
            JSON.stringify({ page, paths, stable: await evaluate(stable) }),
          );
          assert.deepEqual(
            paths.filter((p) => p.includes("/cargo/")),
            [],
          );
          assert.equal(await evaluate(stable), true);
          await screen("ledger-focus-" + page);
          await evaluate(
            "performance.clearResourceTimings(); polls.forEach(fn=>fn())",
          );
          await until(
            `${reads}.includes('/api/v1/cargo/gps')`,
            "overview poll",
          );
          if (!transit)
            await until(
              `${reads}.includes('/api/v1/cargo/gps/materials')`,
              "materials poll",
            );
          assert.equal(await evaluate(stable), true);
          if (transit) {
            await evaluate("grid.querySelector('button').click()");
            await has("BL-CX-A");
            await evaluate(
              `window.detailPanel=document.querySelector('[role=dialog]'); performance.clearResourceTimings(); ${refocus}`,
            );
            await until(
              `${reads}.includes('/api/v1/auth/permissions')`,
              "drawer focus",
            );
            assert.equal(
              await evaluate("detailPanel.isConnected && grid.isConnected"),
              true,
            );
            assert.deepEqual(
              await evaluate(`${reads}.filter(p=>p.includes('/cargo/'))`),
              [],
            );
            await evaluate(
              "document.querySelector('[aria-label=刷新记录]').click()",
            );
            await until(
              "!grid.isConnected && document.querySelector('select[aria-label=筛选来源批次]')?.value==='待到货'",
              "manual reload",
            );
            await evaluate("(()=>{const s=document.querySelector('select[aria-label=筛选来源批次]');s.value='全部批次';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
            await until("!!document.querySelector('.wg-scroll')","reloaded shipments");
            await has("BL-CX");
          }
        }
        await f.pool.query(
          "DELETE FROM app_role_permissions WHERE role_id='drill-buyer' AND permission_key='style_progress.read'",
        );
        await evaluate(refocus);
        await has("登录或权限已变更");
        assert.equal(await evaluate("grid.isConnected"), false);
        assert.deepEqual(errors, []);
      },
    );
  },
);
