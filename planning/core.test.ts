import test from "node:test";
import assert from "node:assert/strict";
import { calculate, usageRate } from "./engine.ts";
import { sample } from "./sample.ts";
import { plus } from "./model.ts";

test("01 共同约束下只消耗可执行数量，补做另看当天组产能", () => {
  const p = sample(),
    days = calculate(p).rows.filter((r) => r.order === "A1"),
    [a, b] = days;
  assert.deepEqual(
    [
      a.qty,
      a.executed,
      a.flows[1].shortage,
      a.flows[0].consumed,
      a.flows[0].after,
    ],
    [1000, 900, 100, 1080, 240],
  );
  assert.deepEqual(
    [b.flows[0].before, b.supported, b.executed, b.cumulative],
    [1080, 900, 800, 1700],
  );
  p.groups[0].daily = undefined;
  assert.equal(calculate(p).summary[0].executed, 1800);
  p.basis = "confirmed";
  assert.equal(calculate(p).summary[0].executed, 900);
});
test("03 同池两单合计至多一万，交期与比例分配可重算", () => {
  const p = sample();
  const assigned = () =>
    calculate(p)
      .summary.slice(4, 6)
      .map((r) => r.executed);
  assert.deepEqual(assigned(), [6000, 4000]);
  p.policy = "交期优先";
  assert.deepEqual(assigned(), [5000, 5000]);
  p.policy = "按比例";
  assert.deepEqual(assigned(), [5454, 4546]);
  p.materials.find((m) => m.id === "L04")!.contracts.pop();
  assert.equal(assigned()[1], null);
});
test("05 缺吊牌不能包装，车缝照常", () => {
  const r = calculate(sample()).summary[3];
  assert.equal(r.executed, 3000);
  assert.equal(r.packed, 0);
  assert.equal(r.ship, 0);
});
test("10 两个组分单、固定耗用仅一次", () => {
  const p = sample();
  p.segments[0].qty = 1000;
  p.segments.push({ ...p.segments[0], id: "extra", qty: 800, group: "12组" });
  p.usage[0].fixed = 10;
  const r = calculate(p),
    a = r.rows.filter((r) => r.order === "A1");
  assert.equal(a.length, 2);
  assert.equal(
    a.reduce((s, d) => s + d.flows[0].demand!, 0),
    2170,
  );
  assert.equal(
    a.reduce((s, d) => s + d.flows[0].consumed!, 0),
    1090,
  );
  assert.equal(r.summary[0].executed, 900);
});
test("13 专用尺码不可串用，15 超收保留归属", () => {
  const p = sample();
  p.orders[1].size = "L";
  p.orders[2].size = "S";
  p.events.find((e) => e.material === "Z03" && e.kind === "opening")!.qty =
    5400;
  const r = calculate(p);
  assert.equal(r.summary[1].executed, 0);
  assert.equal(r.summary[2].executed, 3000);
  assert.equal(
    r.rows.filter((d) => d.order === "B2").at(-1)!.flows[0].after,
    2400,
  );
});
test("17 缺少数值或身份、库存过期均待核", () => {
  for (const mutate of [
    (p: ReturnType<typeof sample>) => {
      p.orders[0].color = "";
    },
    (p: ReturnType<typeof sample>) => {
      p.orders[0].qty = NaN;
    },
    (p: ReturnType<typeof sample>) => {
      p.materials[0].stale = true;
    },
    (p: ReturnType<typeof sample>) => {
      p.usage[0].gross = p.usage[0].confirmed = undefined;
    },
    (p: ReturnType<typeof sample>) => {
      p.segments.shift();
    },
    (p: ReturnType<typeof sample>) => {
      p.events.shift();
    },
    (p: ReturnType<typeof sample>) => {
      p.events[1].id = p.events[3].id;
    },
  ]) {
    const p = sample();
    mutate(p);
    const r = calculate(p);
    assert.equal(r.summary[0].risk, "待核");
    assert.equal(r.summary[0].executed, null);
    assert.ok(r.warnings.length);
  }
});
test("单耗口径、整批、模拟到货、工序提前期", () => {
  const p = sample(),
    u = p.usage[0];
  assert.equal(usageRate({ ...u, loss: 10 }).rate, 1.2);
  assert.equal(
    usageRate({ ...u, gross: undefined, net: 1, loss: 20 }).rate,
    1.2,
  );
  assert.deepEqual(
    usageRate({ ...u, gross: undefined, confirmed: 2170, fixed: 10 }),
    { rate: 1.2, inferred: true },
  );
  u.whole = true;
  assert.equal(calculate(p).rows[0].executed, 0);
  u.whole = false;
  u.offset = -1;
  u.inspect = 1;
  u.buffer = 2;
  assert.equal(calculate(p).rows[0].flows[0].deadline, plus(p.today, -4));
  p.basis = "simulation";
  assert.equal(
    calculate(p).summary.find((s) => s.order === "J1")!.executed,
    3200,
  );
});
