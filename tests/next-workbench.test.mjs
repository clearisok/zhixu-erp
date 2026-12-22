import test from "node:test";
import assert from "node:assert/strict";
import {
  flag,
  stage,
  units,
  reconcile,
  columns,
  shipFields,
  blocked,
} from "../features/next-desk/model.ts";
const now = "2026-12-20";
const base = {
  invoice: "NB-1",
  departed: "2026-12-15",
  eta: now,
  mode: "陆运",
  note: "核对",
  items: [{ arrived: null }, { arrived: null }],
};
test("跟进账区分未知、零、厂供和满足，精确显示小数", () => {
  assert.equal(flag({ gap: null }), "待核实");
  assert.equal(flag({ gap: "0" }), "入库满足");
  assert.equal(flag({ gap: "0.0001" }), "入库不足");
  assert.equal(flag({ gap: "1", supply: "厂供" }), "厂供单列");
  assert.equal(units("12345.1234"), "12,345.1234");
  assert.equal(units("0.0000"), "0");
  assert.equal(units(null), "—");
});
test("预计不生成实际，部分到厂不会被时效覆盖", () => {
  assert.equal(stage(base, now), "今日预计");
  assert.equal(stage({ ...base, eta: null }, now), "待补时效");
  assert.equal(stage({ ...base, departed: "2026-12-22" }, now), "预约出运");
  assert.equal(stage({ ...base, eta: "2026-12-19" }, now), "逾期待核实");
  assert.equal(
    stage({ ...base, items: [{ arrived: now }, { arrived: null }] }, now),
    "部分到厂",
  );
  assert.equal(stage({ ...base, items: [{ arrived: now }] }, now), "全部到厂");
});
test("Cargo-GPS 汇总核对保留差异，不猜关联，不修改工作台", () => {
  const row = shipFields(base, now).map(String);
  const check = (...rows) =>
    reconcile([columns, ...rows], [base], now)[0].status;
  assert.equal(check(row), "汇总字段一致");
  assert.equal(check(row, row), "发票号待核实");
  assert.equal(check(["NB-11", ...row.slice(1)]), "本地未登记");
  assert.match(check([...row.slice(0, -1), "新备注"]), /备注/);
  assert.throws(() => reconcile([["发票"]], [], now));
  assert.equal(base.note, "核对");
});
test("历史、取消、完成、删源订单不可发起手工跟进", () => {
  const order = { attribution: { historicalDuplicate: false } };
  for (const lifecycleState of ["completed", "cancelled"])
    assert.ok(blocked({ ...order, lifecycleState }));
  assert.ok(
    blocked({ ...order, sourceLifecycle: { state: "source_deleted" } }),
  );
  assert.ok(blocked({ attribution: { historicalDuplicate: true } }));
  assert.ok(!blocked({ ...order, lifecycleState: "active" }));
});
