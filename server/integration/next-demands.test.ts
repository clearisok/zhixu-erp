import assert from "node:assert/strict";
import { test } from "node:test";
import type { MaterialProgressView } from "../../features/ainuoke-material-progress/projection.js";
import { linkDemands } from "../ainuoke-source/material-demands.js";
import type { TrackingEvidence } from "../ainuoke-source/material-units.js";

const contract = "SYN-ALT";
const base = {
  id: 101,
  ExpContractNo: contract,
  CnName: "领口",
  CnColor: "蓝",
  QtyUnit: "米",
  TotalNum: 25,
  SupplyType: "自购",
};
const fabric = { ...base, MenFu: "150", KeZhong: "90" };
const trim = { ...base, ProductSpec: "细条", QtyUnit: "个" };
function fixture() {
  const d = {
    salesContractNo: contract,
    materialName: "领口",
    materialColor: "蓝",
    requiredQuantity: 25,
    supplyMethod: "自购",
  };
  const view = {
    rows: [
      {
        unit: null,
        demand: {
          ...d,
          materialType: "fabric",
          sourceDetailId: "101",
          width: "150",
          gsm: "90",
        },
      },
      {
        unit: null,
        demand: {
          ...d,
          materialType: "trim",
          sourceDetailId: "9000000101",
          specification: "细条",
        },
      },
    ],
  } as unknown as MaterialProgressView;
  const tracking: TrackingEvidence[] = view.rows.map(() => ({
    reasons: [],
    unit: null,
    sent: null,
    issued: null,
    reserved: null,
    shipments: 0,
  }));
  return { view, tracking };
}
const both = (f: unknown[], t: unknown[]) => [
  { report: 6086259, rows: t },
  { report: 6086257, rows: f },
];
test("direct fabric identity and namespaced trims supply only verified demand units", () => {
  const { view, tracking } = fixture(),
    untouched = structuredClone(view);
  linkDemands(view, tracking, both([fabric], [trim]));
  assert.deepEqual(
    tracking.map((p) => p.demand?.unit),
    ["米", "个"],
  );
  assert.ok(tracking.every((p) => p.unit === null && p.sent === null));
  assert.deepEqual(view, untouched);
});
test("no suffix match, ID collision, guessing, partial or conflicting unit substitution", () => {
  for (const patch of [
    { id: 9000000101 },
    { id: 102 },
    { ExpContractNo: contract + "1" },
    { CnColor: "黑" },
    { ProductSpec: "粗条" },
    { SupplyType: "厂供" },
    { CnName: "腰" },
    { QtyUnit: "" },
    { TotalNum: 0 },
    { TotalNum: 20 },
  ]) {
    const { view, tracking } = fixture();
    linkDemands(view, tracking, both([fabric], [{ ...trim, ...patch }]));
    assert.equal(tracking[1].demand?.unit, null);
    assert.equal(tracking[0].demand?.unit, "米");
  }
  for (const reports of [
    null,
    [],
    both([fabric, fabric], [trim]),
    both([{ ...fabric, MenFu: "160" }], [trim]),
    both([{ ...fabric, KeZhong: "160" }], [trim]),
  ]) {
    const { view, tracking } = fixture();
    linkDemands(view, tracking, reports);
    assert.equal(tracking[0].demand?.unit, null);
  }
  const { view, tracking } = fixture();
  tracking[0].unit = "千克";
  linkDemands(view, tracking, both([fabric], [trim]));
  assert.equal(tracking[0].demand?.unit, null);
  assert.match(tracking[0].reasons.join(""), /冲突/);
  assert.equal(tracking[0].unit, "千克");
});

import {
  factoryFact,
  factoryPurpose,
  remember,
  reviewFactory,
  type FactoryHistory,
} from "../ainuoke-source/factory-review.js";
const source = {
  ...fabric,
  StyleNo: "FX",
  CnComposition: "棉",
  Num: 0.1,
  PicNum: 0.11,
  Lost: 10,
  StyleNum: 500,
  PurStatus: "未采购",
  createTime: "2026-11-10 09:15:30",
  SupplyType: "厂供",
  remark: "大身首床核料",
};
function example(q: number, partial: Record<string, unknown> = {}) {
  return remember(
    {},
    "1",
    factoryFact({ ...source, ...partial }, "米", q)!,
    "2026-12-21T03:00:00Z",
  );
}
test("simultaneous included strips remain separate even when a note mentions both uses", () => {
  const a = example(500, { remark: "大身含捆条，首床核料" }),
    b = example(80, { remark: "领横条" });
  const item = reviewFactory(a, [a, b], false);
  assert.equal(item.purpose, "含条核料");
  assert.deepEqual(
    item.related.map((r) => r.quantity),
    [80],
  );
  assert.equal(a.current.quantity, 500);
  assert.equal(item.difference, null);
  assert.equal(reviewFactory(b, [a, b], false).purpose, "滚条预留");
  for (const word of ["直条", "斜条", "包条", "捆条", "滚边", "滚条"])
    assert.equal(factoryPurpose(word), "滚条预留");
  assert.equal(factoryPurpose("标记"), "用途待核");
  assert.ok(
    reviewFactory(example(9, { PurStatus: "已结束" }), [], false).suspended,
  );
  assert.ok(
    reviewFactory(example(9, { remark: "首床核料，取消" }), [], false)
      .suspended,
  );
});
test("later rows show a delta only within the same strict scope, without selecting an effective version", () => {
  const a = example(500),
    b = example(450, { createTime: "2026-11-21 03:02:01" }),
    c = example(470, { createTime: "2026-11-22 00:01:02" });
  const records = [c, a, b];
  assert.equal(reviewFactory(c, records, false).difference?.delta, 20);
  assert.equal(reviewFactory(b, records, false).difference?.delta, -50);
  assert.equal(reviewFactory(a, records, false).difference, null);
  assert.equal(reviewFactory(c, records, true).difference, null);
  assert.equal(
    reviewFactory(
      c,
      [a, b, c, example(42, { createTime: b.current.created })],
      false,
    ).difference,
    null,
  );
  for (const patch of [
    { StyleNo: "XX" },
    { CnColor: "绿" },
    { MenFu: "155" },
    { KeZhong: "" },
    { CnComposition: "丝" },
    { StyleNum: 10 },
    { remark: "领横条" },
    { PurStatus: "已结束" },
  ]) {
    assert.equal(
      reviewFactory(b, [b, example(500, patch)], false).difference,
      null,
    );
  }
  assert.equal(
    reviewFactory(b, [b, example(500, { MenFu: "155" })], false).mismatch,
    1,
  );
});
test("same ID changes survive repeated feeds and temporary missing proof with no duplicate version", () => {
  const { view, tracking } = fixture();
  view.rows[0].demand.supplyMethod = "厂供";
  let history: FactoryHistory = {};
  for (const [q, remark] of [
    [25, "捆条"],
    [25, "捆条"],
    [29, "捆条"],
    [29, "含捆条"],
    [29, "含捆条"],
  ] as const) {
    view.rows[0].demand.requiredQuantity = q;
    history = linkDemands(
      view,
      tracking,
      both([{ ...source, TotalNum: q, remark }], [trim]),
      history,
      "2026-12-20T10:00:00Z",
    );
  }
  assert.equal(tracking[0].demand?.factory?.count, 3);
  assert.deepEqual(
    history["101"].map((v) => v.fact.quantity),
    [29, 29, 25],
  );
  const last = linkDemands(view, tracking, [], history);
  assert.equal(tracking[0].demand?.factory, undefined);
  assert.deepEqual(last, history);
});
