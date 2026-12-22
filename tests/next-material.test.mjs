import { test } from "node:test";
import assert from "node:assert/strict";
import {
  procurement,
  materialFilter,
  flag,
} from "../features/next-desk/model.ts";
const self = {
  supply: "自购",
  purchase_gap: null,
  gap: null,
  staged: "0.0000",
};
test("unknown purchase is independent of receipts and different from exact coverage", () => {
  assert.equal(flag(self), "待核实");
  const received = { ...self, gap: "0.0000" };
  assert.equal(flag(received), "入库满足");
  assert.equal(procurement(received), "采购待核");
  assert.ok(materialFilter(received, "需处理"));
  for (const purchase_gap of ["0.0000", "-0.0001"]) {
    const full = { ...received, purchase_gap };
    assert.equal(procurement(full), "采购覆盖");
    assert.ok(!materialFilter(full, "需处理"));
    assert.ok(materialFilter({ ...full, staged: "0.0001" }, "待发运"));
    assert.ok(materialFilter({ ...full, staged: "0.0001" }, "需处理"));
  }
  assert.equal(
    procurement({ ...received, purchase_gap: "0.0001" }),
    "采购不足",
  );
});
test("factory supply is separate and customer supply tracks inbound only", () => {
  const factory = { ...self, supply: "厂供" };
  const customer = { ...self, supply: "客供", gap: "1.0000" };
  assert.equal(flag(factory), "厂供单列");
  assert.ok(!materialFilter(factory, "需处理"));
  assert.ok(!materialFilter(customer, "采购待核"));
  assert.ok(materialFilter(customer, "入库不足"));
});
