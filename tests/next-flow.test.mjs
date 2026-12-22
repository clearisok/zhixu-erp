import { test } from "node:test";
import assert from "node:assert/strict";
import {
  purchases,
  totalQty,
  margin,
  moveQueue,
  spacePath,
} from "../features/next-desk/flow-model.ts";
const base = {
  id: "1",
  supply: "自购",
  name: "拉链",
  variant: "黑",
  supplier: "甲",
  unit: "条",
  demand: "100.0001",
  purchased: null,
  purchase_gap: null,
  inbound: "100",
};
test("consolidation keeps unknown values and does not offset shortages across orders", () => {
  const [g] = purchases([
    base,
    { ...base, id: "2", purchased: "80.0000", purchase_gap: "20.0001" },
    { ...base, id: "3", purchased: "125", purchase_gap: "-24.9999" },
  ]);
  assert.equal(g.unknown, 1);
  assert.equal(g.demand, "300.0003");
  assert.equal(g.purchased, "205");
  assert.equal(g.shortage, "20.0001");
  assert.equal(purchases([base])[0].purchased, null);
  assert.equal(totalQty(["99999999999999.9999", "0.0001"]), "100000000000000");
});
test("separate unit, specification, supplier, unspecified variants and exclude customer/factory supply", () => {
  const other = [
    { supplier: "乙" },
    { unit: "米" },
    { variant: "白" },
    { variant: "" },
    { variant: "" },
    { supply: "厂供" },
    { supply: "客供" },
  ];
  assert.equal(
    purchases([
      base,
      ...other.map((l, i) => ({ ...base, ...l, id: String(i + 2) })),
    ]).length,
    6,
  );
});
test("drag cannot cross fixed or executed rows", () => {
  const ids = ["a", "b", "c"];
  assert.equal(moveQueue(ids, 0, 2, [false, true, false]), null);
  assert.deepEqual(moveQueue(ids, 2, 0, [false, false, false]), [
    "c",
    "a",
    "b",
  ]);
  assert.deepEqual(ids, ["a", "b", "c"]);
});
test("null cost never produces profit, zero revenue has no margin", () => {
  assert.deepEqual(margin(100, null), { profit: null, rate: null });
  assert.deepEqual(margin(0, 40), { profit: -40, rate: null });
  assert.deepEqual(margin(100, 115), { profit: -15, rate: -15 });
  assert.equal(
    spacePath("buy", "a & b", "ignored"),
    "/workbench?space=buy&focus=a+%26+b",
  );
});
