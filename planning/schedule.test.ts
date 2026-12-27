import test from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule.ts";
import type { Group, Order, Segment } from "./model.ts";

const today = "2026-12-30"; // Wednesday
const order = (patch: Partial<Order> = {}): Order => ({
  id: "A",
  contract: "CA",
  style: "XA",
  color: "黑",
  qty: 100,
  done: 0,
  priority: 1,
  due: "2027-01-31",
  ...patch,
});
const group = (patch: Partial<Group> = {}): Group => ({
  id: "1",
  week: [1, 2, 3, 4, 5],
  off: [],
  on: [],
  priority: 1,
  capacity: 100,
  ...patch,
});
const segment = (patch: Partial<Segment> = {}): Segment => ({
  id: "a",
  order: "A",
  start: today,
  qty: 100,
  mode: "capacity",
  group: "1",
  ...patch,
});
const run = (segments: Segment[], groups = [group()], orders = [order()]) =>
  schedule({ orders, groups, segments, today });
const compact = (r: ReturnType<typeof schedule>) =>
  r.slots.map((s) => [s.segment, s.date, s.qty]);

test("案例 16 · 跨年工作周、假期、加班、停工和指定日产", () => {
  const result = run(
    [segment({ pause: ["2026-12-31"], daily: { [today]: 21 } })],
    [
      group({
        off: ["2027-01-01"],
        on: ["2027-01-02"],
        capacity: 40,
        daily: { "2027-01-02": 60 },
      }),
    ],
  );
  assert.deepEqual(compact(result), [
    ["a", today, 21],
    ["a", "2027-01-02", 60],
    ["a", "2027-01-04", 19],
  ]);
  assert.deepEqual(result.warnings, []);
});

test("平均分配、爬坡和历史效率均精确收尾，已完成量只扣一次", () => {
  const plans = [
    [segment({ mode: "average", days: 3 }), [34, 33, 33]],
    [segment({ mode: "ramp", ramp: [10, 20, 30] }), [10, 20, 30, 30, 10]],
    [segment({ mode: "history", rate: 60 }), [60, 40]],
    [segment({ mode: "custom", rate: 52, daily: { [today]: 0 } }), [52, 48]],
  ] as const;
  for (const [plan, expected] of plans) {
    const r = run([plan], [group()], [order({ qty: 147, done: 47 })]);
    assert.deepEqual(
      r.slots.map((s) => s.qty),
      expected,
    );
    assert.deepEqual(r.warnings, []);
  }
});

test("案例 8 · 模拟首日产量修订改变后续数量，计划和真实产能分开", () => {
  const first = segment({ mode: "custom", qty: 3000, rate: 1000 });
  const original = structuredClone(first);
  const r = run(
    [{ ...first, daily: { [today]: 1300 } }],
    [group({ capacity: 1100 })],
    [order({ qty: 3000 })],
  );
  assert.deepEqual(
    r.slots.map((s) => [s.qty, s.capacity]),
    [
      [1300, 1100],
      [1000, 1100],
      [700, 1100],
    ],
  );
  assert.ok(r.warnings.some((w) => w.reason.includes("超出当日产能")));
  assert.deepEqual(first, original);
});

test("案例 10 · 同订单同时分给两个组，数量守恒且不串单", () => {
  const r = run(
    [segment({ qty: 48 }), segment({ id: "b", group: "15", qty: 52 })],
    [group(), group({ id: "15" })],
  );
  assert.deepEqual(compact(r), [
    ["a", today, 48],
    ["b", today, 52],
  ]);
  assert.deepEqual(r.warnings, []);
});

test("案例 11 · 同日交接不占另一完整工日，插单后原排单后移", () => {
  const urgent = segment({ id: "b", order: "B", qty: 1 });
  const before = run([segment()]);
  const after = run(
    [urgent, segment()],
    [group()],
    [order(), order({ id: "B", qty: 1 })],
  );
  assert.equal(before.slots[0].date, today);
  assert.deepEqual(compact(after), [
    ["b", today, 1],
    ["a", "2026-12-31", 100],
  ]);
});

test("固定窗口优先，普通排单可绕行，第二个冲突锚点不会擅自移动", () => {
  const locked = segment({
    id: "fixed",
    qty: 10,
    start: "2026-12-31",
    locked: true,
  });
  const regular = segment({ qty: 90, mode: "custom", rate: 45 });
  const conflict = segment({ ...locked, id: "another" });
  const r = run([regular, locked, conflict]);
  assert.deepEqual(compact(r), [
    ["a", today, 45],
    ["fixed", "2026-12-31", 10],
    ["a", "2027-01-01", 45],
  ]);
  assert.ok(
    r.warnings.some((w) => w.source === "another" && w.reason.includes("冲突")),
  );
});

test("未知产能不冒充日产量，允许独立计划；无历史依据待核", () => {
  const unknown = [group({ capacity: null })];
  const r = run([segment({ mode: "custom", rate: 80 })], unknown);
  assert.deepEqual(
    r.slots.map((s) => s.capacity),
    [null, null],
  );
  assert.ok(r.warnings.some((w) => w.reason.includes("无可靠产能")));
  for (const s of [segment(), segment({ mode: "history" })]) {
    const missing = run([s], unknown);
    assert.equal(missing.slots.length, 0);
    assert.ok(missing.warnings.length > 0);
  }
});

test("案例 17 · 无日期、无颜色、未知数量、重复标识、无排单分别待核", () => {
  for (const r of [
    run([segment({ start: "2026-02-29" })]),
    run([segment()], [group()], [order({ color: "" })]),
    run([segment()], [group()], [order({ qty: Number.NaN })]),
    run([segment(), segment()]),
    run([]),
  ]) {
    assert.equal(r.slots.length, 0);
    assert.ok(r.warnings.length > 0);
  }
});

test("核对合同、完整款、内部订单总量。超排不改写排单事实", () => {
  const a = order({ qty: 90, total: 150 });
  const b = order({ id: "B", qty: 50, color: "白", total: 150 });
  const r = run([segment()], [group()], [a, b]);
  assert.equal(r.slots[0].qty, 100);
  assert.ok(r.warnings.some((w) => w.reason.includes("超出 10")));
  assert.equal(
    r.warnings.filter((w) => w.reason.includes("分色分码")).length,
    2,
  );
  const balanced = run(
    [segment()],
    [group()],
    [{ ...a, qty: 100 }, b, order({ id: "C", style: "XA-2", total: 100 })],
  );
  assert.equal(
    balanced.warnings.filter((w) => w.reason.includes("分色分码")).length,
    0,
  );
});

test("按日独立指定数量，休息日不能通过排单擅自改成加班", () => {
  const result = run([
    segment({
      mode: "custom",
      daily: { [today]: 60, "2027-01-01": 40, "2027-01-02": 50 },
    }),
  ]);
  assert.deepEqual(compact(result), [
    ["a", today, 60],
    ["a", "2027-01-01", 40],
  ]);
  assert.ok(result.warnings.some((w) => w.date === "2027-01-02"));
});

test("外发只接受固定日期，前瞻扫描明确报错不虚报排完", () => {
  const external = [group({ type: "外发" })];
  assert.equal(run([segment()], external).slots.length, 0);
  assert.equal(run([segment({ locked: true })], external).slots.length, 1);
  const horizon = run([
    segment({ start: "9999-12-31", mode: "custom", rate: 50 }),
  ]);
  assert.ok(horizon.warnings.some((w) => w.reason.includes("日历范围")));
});
