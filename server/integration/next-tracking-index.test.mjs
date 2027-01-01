import { test } from "node:test";
import assert from "node:assert/strict";
import { bindTracking, materialsByTrack } from "../cargo/tracking-index.ts";
import { demandView } from "../cargo/demand-model.ts";
import { garmentDetails } from "../cargo/material-colors.ts";
import { garmentBasis } from "../cargo/tracking-values.ts";

function dataset(rows) {
  const fields = Object.keys(rows[0] ?? {});
  return { fields, rows: rows.map((row) => fields.map((field) => row[field])) };
}

function sample({
  request = "套",
  purchase = "个",
  receipt = "套",
  second,
  duplicate,
  empty,
  mismatch,
  mixed,
  otherPurchase,
  shipping,
  issued = 10,
  usage,
  requestUsage,
  secondUsage,
  project,
} = {}) {
  const track = { contract: "TEST", style: "S" };
  const item = {
    id: "m",
    kind: "辅料",
    name: "洗标",
    supply: "",
    color: "白",
    spec: "样本",
    unit: purchase,
    need: 100,
    purchase: 100,
    inbound: empty ? null : 90,
    outbound: 0,
    unitConflict: !!mixed,
    batches: [],
  };
  const ask = {
    ExpContractNo: track.contract,
    id: 1,
    CnName: item.name,
    CnColor: item.color,
    SupplyType: "",
    QtyUnit: request,
    TotalNum: 100,
    createTime: "2026-01-03 12:13:14",
    StyleColor: "700棕",
    StyleSizeRule: "S,M",
    ...requestUsage,
  };
  const entry = {
    id: 9000000001,
    insideorderno: track.style,
    GoodsNo: "SKU",
    QtyUnit: purchase,
    SupplyType: "",
    cgmxid: 21,
    cgnum: 100,
    cgdh: "PO",
    rkmxid: 31,
    rkdh: empty ? null : "IN",
    rknum: empty ? null : second ? 50 : 90,
    ...usage,
  };
  const proof = {
    InsideOrderNo: track.style,
    id: 31,
    BillNo: "IN",
    PurContractNo: mismatch ? "UNRELATED" : "PO",
    QtyUnit: receipt,
    Num: entry.rknum,
    TotalNum: entry.rknum + 1,
  };
  const entries = [entry],
    receipts = empty ? [] : [proof];
  if (second) {
    entries.push({ ...entry, rkmxid: 32, rknum: 40, ...secondUsage });
    receipts.push({ ...proof, id: 32, QtyUnit: second, Num: 40, TotalNum: 40 });
  }
  if (duplicate) receipts.push(proof);
  if (mixed) {
    entry.QtyUnit = "个";
    entries.push({
      ...entry,
      cgmxid: 22,
      cgdh: "PO-2",
      QtyUnit: "箱",
      rkmxid: null,
      rkdh: null,
      rknum: null,
    });
  }
  const ledgers = { 6086259: dataset([ask]), 6086354: dataset(receipts) };
  if (shipping) {
    Object.assign(entry, {
      ckmxid: 41,
      ckdh: "OUT",
      OutStoreNum: issued,
      cymxid: 51,
      CYNum: 200,
    });
    item.batches.push({ dispatch: "SEND", qty: 200, day: "2026-01-04" });
    ledgers[6086930] = dataset([
      {
        ExpContractNo: track.contract,
        id: 51,
        lx: item.kind,
        BillNo: "SEND",
        Num: 200,
        qtyunit: shipping,
        status: "生效",
      },
    ]);
  }
  const origins = [{ track, item, entries }];
  if (otherPurchase) {
    ledgers[6086259] = dataset([ask, { ...ask, id: 2 }]);
    origins.push({
      track,
      item: { ...item, id: "m2", unit: "套", inbound: 0 },
      entries: [
        {
          ...entry,
          id: 9000000002,
          cgmxid: 23,
          cgdh: "PO-3",
          QtyUnit: "套",
          rkmxid: null,
          rkdh: null,
          rknum: null,
        },
      ],
    });
  }
  bindTracking({ ledgers }, origins);
  if (project) return project(track, "order")[0];
  return materialsByTrack.get(track)[0];
}

test("Garment quantities are order-scoped, rates include loss once and a joined receipt does not double them", () => {
  const colors = new Map([["order", [{ name: "700 棕", pieces: 123 }, { name: "810 蓝", pieces: 20 }]]]);
  const { project } = demandView([], [], colors);
  const usage = { Num: "0.125", Lost: "5", StyleColorcy: "棕、810" };
  const r = sample({ project, usage, second: "套" });
  assert.deepEqual(r.garment, [
    { color: "700 棕", pieces: 123, usage: 0.13125 },
    { color: "810 蓝", pieces: 20, usage: 0.13125 },
  ]);
  assert.equal(r.demand.quantity, 100);
  assert.equal(r.i.length, 2);
  assert.doesNotMatch(JSON.stringify(r), /"gross"|"Lost"|"Num"/);
  assert.equal(sample({ project, requestUsage: { Num: 2, Lost: 0 } }).garment[0].usage, 2);
  const converted = demandView([], [
    { kind: "辅料", name: "洗标", from: "套", to: "个", factor: 3 },
  ], colors);
  assert.equal(sample({ project: converted.project, usage, receipt: "个" }).garment[0].usage, 0.39375);
});

test("Unknown or conflicting evidence stays pending. No material-colour or purchase fallback", () => {
  const { project } = demandView([], [], new Map());
  for (const evidence of [
    {}, { usage: { Num: 0.5 } }, { usage: { Num: 1, Lost: "" } },
    { usage: { Num: "invalid", Lost: 5 } }, { usage: { Num: -1, Lost: 0 } },
    { usage: { Num: 1, Lost: 10 }, requestUsage: { Num: 2, Lost: 10 } },
    { usage: { Num: 1 }, requestUsage: { Lost: 5 } },
    { usage: { Num: 1, Lost: 5 }, second: "套", secondUsage: { Lost: 10 } },
    { usage: { Num: 1, Lost: 5 }, request: "", receipt: "个" },
  ]) {
    const r = sample({ project, ...evidence });
    assert.deepEqual(r.garment, [{ color: "700棕", pieces: null, usage: null }]);
  }
  const r = sample({ project, usage: { Num: 1, Lost: 0 }, requestUsage: { StyleColor: "" } });
  assert.deepEqual(r.garment, [{ color: "待核", pieces: null, usage: 1 }]);
});

test("Selected demands, ambiguous names and conflicting per-size usage remain separate", () => {
  const line = (id, color, gross) => ({ id, requestUnit: "米", [garmentBasis]: { colors: [color], gross } });
  const material = { d: [line("a", "蓝", 1), line("b", "711蓝", 2), line("c", "711 蓝", 3)] };
  const colors = [{ name: "711 蓝", pieces: 10 }, { name: "712 蓝", pieces: 20 }];
  const read = (saved) => garmentDetails(material, {
    status: saved ? "confirmed" : "auto", recommended: { kind: "lines", ids: ["a", "b", "c"] },
    saved: saved && { selection: saved },
  }, colors, () => 1);
  assert.deepEqual(read(), [
    { color: "蓝", pieces: null, usage: 1 },
    { color: "711 蓝", pieces: 10, usage: null },
  ]);
  assert.deepEqual(read({ kind: "lines", ids: ["c"] }), [{ color: "711 蓝", pieces: 10, usage: 3 }]);
  assert.ok(read({ kind: "purchase" }).every((v) => v.usage === null));
});

test("A verified receipt agrees with the original request even when the joined report unit differs", () => {
  const r = sample({ second: "套" });
  assert.equal(r.unit, "套");
  assert.equal(r.i[0].e, 1);
  assert.equal(r.incomplete, false);
  assert.equal(r.unverified, false);
  assert.equal(r.unitStatus, undefined);
  assert.equal(r.color, "700棕");
  const [d] = r.d;
  assert.equal(d.rawWay, "");
  assert.equal(d.way, "自购");
  assert.equal(d.createdAt, "2026-01-03 12:13:14");
  assert.equal(d.sourceColor, "白");
  assert.equal(d.styleColor, "700棕");
  assert.equal(d.sizes, "S,M");
  assert.deepEqual(d.purchaseIds, ["21"]);
  assert.equal(r.ps[0].unit, "个");
  assert.deepEqual(
    [d.requestUnit, d.purchaseUnit, d.receiptUnit],
    ["套", "个", "套"],
  );
});

test("Ambiguous receipts or unrelated purchase numbers cannot supply a unit or extras", () => {
  for (const r of [sample({ duplicate: true }), sample({ mismatch: true })]) {
    assert.equal(r.unit, "个");
    assert.equal(r.i[0].e, null);
    assert.equal(r.d[0].receiptUnit, "");
    assert.equal(r.unitStatus, "conflict");
    assert.equal(r.incomplete, false);
    assert.equal(r.unverified, true);
  }
  assert.equal(sample({ receipt: "", purchase: "" }).unit, "套");
  assert.equal(
    sample({ receipt: "", purchase: "", request: "" }).unitStatus,
    "missing",
  );
});

test("Mixed receipts and unconfirmed empty receipt records remain available for review", () => {
  const r = sample({ second: "米" });
  assert.equal(r.incomplete, true);
  assert.equal(r.unitMixed, true);
  assert.deepEqual(
    r.i.map((i) => i.unit),
    ["套", "米"],
  );
  const pending = sample({ empty: true });
  assert.equal(pending.incomplete, true);
  assert.equal(pending.receiptVoids, undefined);
  assert.equal(pending.i.length, 1);
  const mixed = sample({ mixed: true, purchase: "" });
  assert.deepEqual(
    mixed.ps.map((p) => p.unit),
    ["个", "箱"],
  );
  assert.equal(mixed.unitMixed, true);
  assert.equal(mixed.unitStatus, "conflict");
  const combined = sample({ otherPurchase: true });
  assert.equal(combined.unitMixed, true);
  assert.deepEqual(
    combined.ps.map((p) => p.unit),
    ["个", "套"],
  );
});

test("Separate shipping unit conflicts from ordinary mismatches and equal quantities", () => {
  const r = sample({ shipping: "米" });
  assert.equal(r.unitStatus, "shipment");
  assert.equal(r.incomplete, false);
  assert.equal(r.b[0].unit, "米");
  assert.equal(r.b[0].n, 200);
  assert.equal(r.o[0].n, 10);
  assert.equal(sample({ shipping: "套" }).incomplete, true);
  assert.equal(sample({ shipping: "米", issued: 200 }).unitStatus, undefined);
});
