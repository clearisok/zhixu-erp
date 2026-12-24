import { test } from "node:test";
import assert from "node:assert/strict";
import { bindTracking, materialsByTrack } from "../cargo/tracking-index.ts";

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
    entries.push({ ...entry, rkmxid: 32, rknum: 40 });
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
  return materialsByTrack.get(track)[0];
}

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
