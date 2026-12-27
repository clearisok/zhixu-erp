import assert from "node:assert/strict";
import test from "node:test";
import type { Basis, Material } from "./model.ts";
import { stock, type StockEvent } from "./stock.ts";

const today = "2026-12-24",
  past = "2026-12-22",
  eta = "2026-12-28";
const pool: Material = {
  id: "Z",
  name: "辅料",
  unit: "个",
  contracts: ["A"],
  supplier: "S",
  quantum: 1,
};
function event(
  kind: StockEvent["kind"],
  qty: number | null,
  details: Partial<StockEvent> = {},
): StockEvent {
  return {
    id: kind,
    kind,
    qty,
    date: today,
    material: pool.id,
    unit: pool.unit,
    ...details,
  };
}
const run = (
  events: StockEvent[],
  basis: Basis = "expected",
  options: Partial<Material> = {},
) => stock({ ...pool, ...options }, events, today, basis);
const zero = event("opening", 0);

test("案例 6 · 已提未发不占在途，也不能当作新的可发量", () => {
  const records = [
    zero,
    event("domestic", 800),
    event("reserve", 700, { mode: "空运", booked: past, eta }),
  ];
  for (const basis of ["confirmed", "expected", "simulation"] as const) {
    const r = run(records, basis);
    assert.equal(r.opening, 0);
    assert.equal(r.domestic, 100);
    assert.equal(r.facts?.transit, 0);
    assert.equal(r.bookings[0].qty, 700);
    assert.equal(r.bookings[0].booked, past);
    assert.deepEqual(r.arrivals, []);
  }
});

test("案例 7 · 无依据的 KG / 米换算隔离。换算只在指定方向生效", () => {
  const receipt = event("ship", 120, { unit: "米", eta });
  const records = [event("opening", 10, { unit: "KG" }), receipt];
  const r = run(records, "expected", { unit: "KG", factors: { KG: 2 } });
  assert.equal(r.opening, 10);
  assert.equal(r.domestic, null);
  assert.deepEqual(r.arrivals, []);
  assert.ok(
    r.warnings.some(
      (w) => w.reason.includes("单位冲突") && w.source === receipt.id,
    ),
  );
  const trial = run(records, "expected", { unit: "KG", factors: { 米: 0.5 } });
  assert.deepEqual(trial.arrivals, [{ id: "ship", date: eta, qty: 60 }]);
  assert.equal(trial.warnings.length, 0);
});

test("案例 14 · 一票多次实收。重复联表只计一次，实收后仅剩余在途参与预计", () => {
  const first = event("receive", 200, { id: "R1", ref: "ship" });
  const records = [
    zero,
    event("domestic", 1000),
    first,
    event("ship", 1000, { date: past, eta }),
    event("receive", 300, { id: "R2", ref: "ship" }),
    { ...first },
  ];
  const original = structuredClone(records);
  const r = run(records);
  assert.equal(r.opening, 500);
  assert.equal(r.domestic, 0);
  assert.equal(r.facts?.sent, 1000);
  assert.equal(r.facts?.transit, 500);
  assert.deepEqual(r.arrivals, [{ id: "ship", date: eta, qty: 500 }]);
  assert.deepEqual(run(records, "confirmed").arrivals, []);
  assert.deepEqual(run([...records].reverse()), r);
  assert.deepEqual(records, original);
  const extra = run([
    ...records,
    event("receive", 501, { id: "R3", ref: "ship" }),
  ]);
  assert.equal(extra.opening, null);
  assert.deepEqual(extra.arrivals, []);
  assert.ok(extra.warnings.some((w) => w.reason.includes("超过原流水")));
});

test("案例 15 · 同量不同实收分别保留，其他合同、国内多余仓不得补足工厂可用", () => {
  const records = [
    zero,
    event("receive", 60, { id: "1" }),
    event("receive", 60, { id: "2" }),
    event("extra", 12),
    event("domestic", 80),
  ];
  const r = run(records);
  assert.equal(r.opening, 120);
  assert.equal(r.domestic, 80);
  assert.equal(r.facts?.extra, 12);
  const denied = run([...records, event("receive", 10, { contract: "B" })]);
  assert.equal(denied.opening, null);
  assert.ok(denied.warnings.some((w) => w.reason.includes("归属")));
});

test("案例 17 · 明确 0 与无库存分开，缺量、失效、日期异常不计预计到货", () => {
  assert.equal(run([zero]).opening, 0);
  for (const r of [
    run([]),
    run([event("opening", null)]),
    run([event("opening", -1)]),
    run([event("opening", 1.5)]),
    run([event("opening", 1, { date: eta })]),
    run([zero, event("opening", 10)]),
    run([zero, event("opening", 1, { id: "other" })]),
    run([zero], "confirmed", { stale: true }),
    run([zero], "simulation", { review: "核料未确认" }),
  ]) {
    assert.equal(r.opening, null);
    assert.ok(r.warnings.length > 0);
  }
  for (const details of [
    {},
    { eta: "2026-02-31" },
    { eta: past },
    { eta, abnormal: true },
  ]) {
    const r = run([zero, event("ship", 123, { date: past, ...details })]);
    assert.deepEqual(r.arrivals, []);
    assert.ok(r.warnings.length > 0);
  }
});

test("案例 18 · 先锁、再领、再消耗不重复扣减。没有关联的消耗独立扣减", () => {
  const events = [
    event("opening", 100),
    event("lock", 35),
    event("issue", 20, { ref: "lock" }),
    event("consume", 10, { ref: "issue" }),
    event("issue", 10, { id: "extra-issue" }),
    event("consume", 5, { id: "extra-use" }),
  ];
  const r = run(events, "confirmed", { safety: 5 });
  assert.equal(r.opening, 45);
  assert.equal(r.facts?.debited, 50);
  assert.equal(r.facts?.consumed, 15);
  const overrun = run([
    ...events,
    event("consume", 11, { id: "bad", ref: "issue" }),
  ]);
  assert.equal(overrun.opening, null);
  const missing = run([zero, event("consume", 1, { ref: "unknown" })]);
  assert.equal(missing.opening, null);
});

test("快照前的实收已经纳入工厂余额，但仍须从当票未收量中扣除", () => {
  const r = run([
    event("opening", 50),
    event("ship", 100, { date: past, eta }),
    event("receive", 40, { date: past, ref: "ship" }),
    event("issue", 20, { date: past }),
    event("consume", 15, { ref: "issue" }),
  ]);
  assert.equal(r.opening, 50);
  assert.equal(r.arrivals[0].qty, 60);
  assert.equal(
    r.warnings.filter((w) => w.reason.includes("已含于快照")).length,
    2,
  );
});

test("缺口期间的安全库存优先补齐，模拟到货不进入预计或确认口径", () => {
  const events = [zero, event("ship", 100, { eta }), event("plan", 50)];
  assert.deepEqual(run(events, "expected", { safety: 110 }).arrivals, []);
  assert.deepEqual(run(events, "simulation", { safety: 110 }).arrivals, [
    { id: "ship", qty: 40, date: eta },
  ]);
});

test("已按安全库存占用的预计到货不重复抵扣补运量，各口径剩余储备分开核算", () => {
  const records = [
    event("opening", 40),
    event("lock", 10),
    event("ship", 70, { eta }),
    event("plan", 50),
  ];
  const safety = 120;
  const confirmed = run(records, "confirmed", { safety });
  const expected = run(records, "expected", { safety });
  const trial = run(records, "simulation", { safety });
  assert.deepEqual([confirmed.reserveDeficit, confirmed.outstanding], [90, 70]);
  assert.deepEqual([expected.reserveDeficit, expected.outstanding], [20, 0]);
  assert.deepEqual([trial.reserveDeficit, trial.outstanding], [0, 0]);
  assert.deepEqual(trial.arrivals, [{ id: "ship", date: eta, qty: 30 }]);
  assert.equal(run([], "expected", { safety }).reserveDeficit, undefined);
});

test("预计日期过期、缺失、运输异常与分批签收只核销剩余实发，不抵生产", () => {
  const records = [
    zero,
    event("domestic", 1000),
    event("ship", 100, { id: "missing" }),
    event("ship", 200, { id: "late", date: past, eta: past }),
    event("ship", 300, { id: "troubled", eta, abnormal: true }),
    event("receive", 80, { ref: "troubled" }),
    event("ship", 20, { id: "valid", eta }),
    event("reserve", 100, { mode: "海运" }),
    event("plan", 150),
  ];
  const r = run(records);
  assert.equal(r.opening, 80);
  assert.equal(r.domestic, 280);
  assert.equal(r.facts?.transit, 540);
  assert.equal(r.outstanding, 520);
  assert.deepEqual(r.arrivals, [{ id: "valid", date: eta, qty: 20 }]);
  assert.equal(run(records, "confirmed").outstanding, 540);
  assert.equal(run(records, "simulation").outstanding, 520);
  assert.deepEqual(
    r.warnings.map((w) => w.source),
    ["missing", "late", "troubled"],
  );
});

test("实发或签收无法核实时，不把未知在途当作零", () => {
  for (const records of [
    [zero, event("ship", null, { eta })],
    [zero, event("ship", 10, { eta }), event("receive", 11, { ref: "ship" })],
  ]) {
    const r = run(records);
    assert.equal(r.outstanding, undefined);
    assert.ok(
      r.warnings.some((w) => w.reason.includes("在途数量无法可靠核实")),
    );
  }
});

test("固定单位、包装规格与库存异常", () => {
  const amount = (
    from: string,
    qty: number,
    unit: string,
    quantum: number,
    factors?: Record<string, number>,
  ) =>
    run([event("opening", qty, { unit: from })], "confirmed", {
      unit,
      quantum,
      factors,
    }).opening;
  assert.equal(amount("码", 10, "米", 0.001), 9.144);
  assert.equal(amount("克", 3500, "KG", 0.1), 3.5);
  assert.equal(amount("打", 2, "个", 1), 24);
  assert.equal(amount("箱", 2, "包", 1), null);
  assert.equal(amount("箱", 2, "包", 1, { 箱: 30 }), 60);
  assert.equal(amount("GR", 3, "颗", 1, { GR: 144 }), 432);
  assert.equal(amount("卷", 3, "米", 0.01, { 卷: 50.3 }), 150.9);
  assert.equal(
    run([zero, event("domestic", 7), event("dispatch", 8)]).domestic,
    null,
  );
  assert.equal(run([zero, event("issue", 1)]).opening, null);
});

test("随机核对库存守恒。每件实物只在国内待发、已提、出库、在途、工厂五种状态之一", () => {
  let seed = 127;
  const draw = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
  for (let i = 0; i < 300; i++) {
    // Independent reference: label individual pieces by their final location,
    // then build an event stream for the route through all preceding states.
    const pieces = Array.from({ length: 1 + draw(250) }, () => draw(5));
    const count = (state: number) => pieces.filter((p) => p === state).length;
    const initial = event("reserve", pieces.filter((p) => p >= 1).length, {
      mode: "陆运",
    });
    const r = run([
      zero,
      event("domestic", pieces.length),
      initial,
      { ...initial },
      event("dispatch", pieces.filter((p) => p >= 2).length, {
        ref: "reserve",
      }),
      event("ship", pieces.filter((p) => p >= 3).length, {
        ref: "dispatch",
        eta,
      }),
      event("receive", count(4), { ref: "ship" }),
    ]);
    assert.deepEqual(
      [
        r.domestic,
        r.bookings[0]?.qty ?? 0,
        r.facts?.dispatched,
        r.arrivals[0]?.qty ?? 0,
        r.opening,
      ],
      [0, 1, 2, 3, 4].map(count),
    );
  }
});
