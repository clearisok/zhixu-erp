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
