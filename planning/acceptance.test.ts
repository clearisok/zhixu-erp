import test from "node:test";
import assert from "node:assert/strict";
import { sample } from "./sample.ts";
import { calculate } from "./engine.ts";
import { plus } from "./model.ts";
import { withTransport } from "./compare.ts";

test("08 已完成 1300 的开工快照对照原计划 1000，库存不重扣", () => {
  const p = sample();
  const o = p.orders[0];
  o.qty = 4000;
  p.segments[0].qty = 4000;
  p.groups[0].daily = {};
  p.usage = p.usage.filter((u) => u.material !== "F01");
  p.events = p.events.filter(
    (e) => e.material !== "Z01" || e.kind === "opening",
  );
  p.events.find((e) => e.material === "Z01")!.qty = 2200;
  const before = calculate(p);
  assert.equal(before.summary[0].first, plus(p.today, 2));
  p.today = plus(p.today, 1);
  o.done = 1300;
  p.segments[0].qty = 2700;
  p.events.push({
    id: "recorded",
    kind: "consume",
    qty: 1300,
    unit: "条",
    date: p.today,
    material: "Z01",
  });
  const after = calculate(p);
  assert.equal(after.stocks.Z01.opening, 900);
  assert.equal(after.summary[0].first, p.today);
  assert.equal(after.summary[0].executed, 900);
});
test("09 同池供应商延期三天同时影响两个合同和两个组", () => {
  const p = sample();
  p.basis = "simulation";
  for (const s of p.segments.slice(4, 6)) s.start = plus(p.today, 6);
  p.events.find((e) => e.material === "L04" && e.kind === "opening")!.qty = 0;
  const incoming = {
    id: "incoming",
    material: "L04",
    kind: "plan" as const,
    date: plus(p.today, 5),
    qty: 11000,
    unit: "个",
  };
  p.events.push(incoming);
  assert.ok(
    calculate(p)
      .summary.slice(4, 6)
      .every((s) => s.risk === "正常"),
  );
  incoming.date = plus(incoming.date, 3);
  assert.deepEqual(
    calculate(p)
      .summary.filter((s) => s.stop === plus(p.today, 6))
      .map((s) => s.order)
      .filter((o) => o === "D1" || o === "E1"),
    ["D1", "E1"],
  );
});
test("04 三批预测实到回投只在模拟生效，原事件和实发不变", () => {
  const p = sample(),
    r = calculate(p);
  const after = withTransport(p);
  assert.deepEqual(
    r.advice.filter((a) => a.order === "F1").map((a) => [a.qty, a.mode]),
    [
      [2000, "空运"],
      [3000, "陆运"],
      [5000, "海运"],
    ],
  );
  assert.equal(calculate(after).summary[6].executed, 10000);
  assert.equal(calculate(after).stocks.F05.domestic, 0);
  assert.equal(calculate(after).stocks.F05.facts?.sent, 0);
  assert.equal(calculate(p).summary[6].executed, 0);
  assert.deepEqual(p, sample());
});
test("在途未抵生产缺口也不能重复出运，补足安全余量", () => {
  const p = sample();
  for (const basis of ["expected", "confirmed"] as const) {
    p.basis = basis;
    const r = calculate(p);
    assert.ok(!r.advice.some((a) => ["A1", "B1"].includes(a.order)));
    assert.equal(r.summary[0].first, p.today);
  }
  p.materials.find((m) => m.id === "F05")!.safety = 50;
  p.events.find((e) => e.material === "F05" && e.kind === "domestic")!.qty =
    10100;
  assert.equal(
    calculate(p)
      .advice.filter((a) => a.order === "F1")
      .reduce((n, a) => n + a.qty, 0),
    10050,
  );
});
test("工序日倒序占批不挤占明日刚需，承诺日期先于快照保留异常", () => {
  const p = sample();
  const stock = p.events.find(
    (e) => e.material === "L04" && e.kind === "opening",
  )!;
  stock.qty = 5000;
  p.events.find((e) => e.material === "L04" && e.kind === "domestic")!.qty =
    6000;
  p.events.push({
    ...stock,
    kind: "ship",
    qty: 6000,
    id: "late",
    eta: plus(p.today, 5),
  });
  p.usage.find((u) => u.order === "D1")!.offset = 3;
  p.segments[5].start = plus(p.today, 3);
  assert.deepEqual(
    calculate(p)
      .summary.slice(4, 6)
      .map((s) => s.executed),
    [6000, 5000],
  );
  p.usage.find((u) => u.order === "E1")!.prep = 7;
  assert.equal(calculate(p).summary[5].risk, "紧急");
});
test("授权之外的需求不挤占比例份额，跨池重复票据不发布", () => {
  const p = sample();
  p.policy = "按比例";
  p.materials.find((m) => m.id === "L04")!.contracts.pop();
  const ships = p.events.filter((e) => e.kind === "ship");
  ships[0].id = ships[1].id;
  const r = calculate(p);
  assert.equal(r.summary[4].executed, 6000);
  for (const e of ships.slice(0, 2))
    assert.deepEqual(r.stocks[e.material].arrivals, []);
});
test("整箱边界和尾数，明确及反推单耗均只需一箱", () => {
  const p = sample();
  p.orders.at(-1)!.qty = 6;
  p.segments.at(-1)!.qty = 6;
  const u = p.usage.at(-1)!;
  u.applicable = 6;
  u.confirmed = 1;
  p.events.find((e) => e.material === "P10" && e.kind === "opening")!.qty = 1;
  for (const gross of [1 / 6, undefined]) {
    u.gross = gross;
    assert.equal(calculate(p).summary.at(-1)?.packed, 6);
  }
});
test("独立穷举 200 例两料约束，逐件扣原料核对最大可做件数", () => {
  let seed = 193;
  const draw = () => {
    seed = (seed * 48271) % 2147483647;
    return seed % 101;
  };
  for (let i = 0; i < 200; i++) {
    const p = sample();
    p.orders = p.orders.slice(0, 1);
    p.segments = p.segments.slice(0, 1);
    p.groups = p.groups.slice(0, 1);
    p.usage = p.usage.slice(0, 2);
    p.materials = p.materials.slice(0, 2);
    p.events = p.events.filter(
      (e) => ["F01", "Z01"].includes(e.material) && e.kind === "opening",
    );
    let fabric = draw() * 10,
      zip = draw();
    p.orders[0].qty = p.segments[0].qty = 100;
    p.events[0].qty = fabric / 10;
    p.events[1].qty = zip;
    let made = 0;
    while (fabric >= 12 && zip > 0 && made < 100) {
      fabric -= 12;
      zip--;
      made++;
    }
    const r = calculate(p);
    assert.equal(r.rows[0].executed, made);
    assert.equal(r.rows[0].flows[0].after, fabric / 10);
    assert.equal(r.rows[0].flows[1].after, zip);
  }
});
test("重复回投只替换原模拟批次，保留人工假设和自定义上限", () => {
  const p = sample();
  const a = withTransport(p);
  a.basis = "expected";
  assert.deepEqual(withTransport(a), withTransport(p));
  assert.equal(
    calculate(withTransport(p)).stocks.Z08.arrivals.reduce(
      (n, a) => n + a.qty,
      0,
    ),
    2000,
  );
  p.shipping.strategy = "自定义";
  p.shipping.customMode = "快递";
  p.shipping.customQty = 100;
  const b = withTransport(withTransport(p));
  assert.equal(calculate(b).stocks.F05.domestic, 9900);
  assert.equal(
    calculate(b).advice.filter(
      (a) => a.material === "F05" && a.status === "建议",
    ).length,
    0,
  );
});
test("未来到货不能提前补安全底线，回投按首批优先", () => {
  const p = sample();
  p.materials.find((m) => m.id === "F05")!.safety = 1000;
  p.events.find((e) => e.material === "F05" && e.kind === "domestic")!.qty =
    11000;
  p.events.push({
    id: "in-transit",
    material: "F05",
    kind: "ship",
    date: p.today,
    unit: "米",
    qty: 1000,
    eta: plus(p.today, 18),
  });
  assert.deepEqual(
    calculate(p)
      .advice.filter((a) => a.material === "F05")
      .map((a) => a.qty),
    [3000, 3000, 4000],
  );
  assert.equal(calculate(withTransport(p)).summary[6].executed, 10000);
});
test("相同比例仅在同一截止日分摊；末道工序越过合同日提示，未知日期不声称延期", () => {
  const p = sample();
  p.policy = "按比例";
  p.events.find((e) => e.material === "L04" && e.kind === "opening")!.qty =
    6000;
  p.events.find((e) => e.material === "L04" && e.kind === "domestic")!.qty =
    5000;
  p.events.push({
    id: "later",
    kind: "ship",
    material: "L04",
    date: p.today,
    qty: 5000,
    unit: "个",
    eta: plus(p.today, 5),
  });
  p.usage.find((u) => u.order === "E1")!.offset = 3;
  p.usage.find((u) => u.material === "T03")!.offset = 10;
  p.orders[0].due = "";
  const r = calculate(p);
  assert.deepEqual(
    r.summary.slice(4, 6).map((s) => s.executed),
    [6000, 5000],
  );
  assert.equal(r.summary[3].late, true);
  assert.equal(r.summary[0].late, false);
  assert.equal(r.summary[0].risk, "待核");
});
test("按比例包含固定量；整批提前占库仍检查最后包装日；已完成不补运", () => {
  const p = sample();
  p.policy = "按比例";
  p.events.find((e) => e.material === "L04" && e.kind === "opening")!.qty =
    11100;
  p.usage.find((u) => u.order === "D1")!.fixed = 100;
  Object.assign(p.usage.find((u) => u.material === "T03")!, {
    whole: true,
    offset: 5,
  });
  p.orders[6].done = 10000;
  p.materials.find((m) => m.id === "F05")!.safety = 1000;
  const r = calculate(p);
  assert.deepEqual(
    r.summary.slice(4, 6).map((s) => s.executed),
    [6000, 5000],
  );
  assert.equal(r.summary[3].finish, "2027-01-01");
  assert.equal(r.summary[3].late, true);
  assert.ok(!r.advice.some((a) => a.material === "F05"));
});
test("合批回投和重复明细不增加费用", async () => {
  const { transportTotals } = await import("./compare.ts");
  const p = sample();
  p.shipping.strategy = "合并批次";
  for (const m of p.shipping.modes) m.rate = 1;
  const q = withTransport(p);
  const copy = q.events.find((e) => e.material === "F05" && e.fromDomestic)!;
  q.events.push({ ...copy });
  const sent = transportTotals(q, calculate(q)).filter(
    (t) => t.material === "F05",
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0].cost, 10000);
});
test("投影后修改运输延迟或供方日期会重算，人工到货不变", async () => {
  const { refreshTransport } = await import("./compare.ts");
  const p = withTransport(sample());
  for (const source of ["延误", "供货", "可发"]) {
    const q = structuredClone(p);
    if (source === "延误") q.shipping.extraDays = 30;
    else
      q.materials.find((m) => m.id === "F05")![
        source === "供货" ? "supplierDate" : "ready"
      ] = plus(p.today, 30);
    const t = refreshTransport(p, q);
    assert.deepEqual(t, withTransport(q));
    assert.notDeepEqual(
      t.events.filter((e) => e.material === "F05"),
      p.events.filter((e) => e.material === "F05"),
    );
    assert.deepEqual(
      t.events.filter((e) => !e.fromDomestic),
      p.events.filter((e) => !e.fromDomestic),
    );
  }
});
test("极端工序日期不得产生错误截止日、虚假齐套或非法发运", () => {
  const p = sample();
  p.policy = "按比例";
  p.segments[0].start = "9999-12-28";
  p.usage[0].offset = 30;
  const r = calculate(p);
  assert.ok(
    r.warnings.some((w) => w.order === "A1" && w.reason.includes("工序使用日")),
  );
  assert.equal(r.summary[0].risk, "待核");
  const f = r.rows.find((d) => d.order === "A1")!.flows[0];
  assert.equal(f.demand, null);
  assert.match(f.use, /^\d{4}-\d\d-\d\d$/);
  assert.ok(
    !r.advice.some((a) => a.order === "A1" && a.material === f.material),
  );
});

test("交付复算 · 面料、拉链、主标、洗标分别支持一万、六千、九千、八千件", () => {
  const p = sample();
  p.orders = [{ ...p.orders[0], qty: 10000 }];
  p.segments = [{ ...p.segments[0], qty: 10000 }];
  p.groups = [{ ...p.groups[0], capacity: 10000 }];
  const names = ["面料", "拉链", "主标", "洗标"];
  p.materials = names.map((name, i) => ({
    ...p.materials[0],
    id: String(i),
    name,
    unit: ["米", "条", "个", "个"][i],
  }));
  p.usage = names.map((_, i) => ({
    ...p.usage[0],
    gross: 1,
    applicable: 10000,
    confirmed: 10000,
    original: 10000,
    material: String(i),
    stage: "上线" as const,
  }));
  p.events = [10000, 6000, 9000, 8000].map((qty, i) => ({
    id: "inv-" + i,
    kind: "opening" as const,
    date: p.today,
    qty,
    unit: p.materials[i].unit,
    material: String(i),
  }));
  const d = calculate(p).rows[0];
  assert.equal(d.supported, 6000);
  assert.equal(d.executed, 6000);
  assert.deepEqual(
    d.flows.map((f) => f.after),
    [4000, 0, 3000, 2000],
  );
  assert.equal(d.flows.find((f) => f.affected === 4000)?.material, "1");
});

test("13 · 同合同同色两尺码有五千条拉链，长码仍短六百条", () => {
  const p = sample();
  Object.assign(p.orders[1], { size: "XL", color: "黑色" });
  Object.assign(p.orders[2], { size: "S", color: "黑色" });
  for (const [id, spec, qty] of [
    ["Z02", "72 cm", 1400],
    ["Z03", "58 cm", 3600],
  ] as const) {
    Object.assign(p.materials.find((m) => m.id === id)!, {
      name: "拉链",
      spec,
      color: "黑色",
    });
    p.events.find((e) => e.material === id && e.kind === "opening")!.qty = qty;
  }
  p.basis = "confirmed";
  const r = calculate(p);
  assert.deepEqual(
    r.summary.slice(1, 3).map((s) => s.executed),
    [1400, 3000],
  );
  assert.deepEqual(r.summary[1].limit, ["Z02"]);
  assert.equal(
    r.rows.filter((d) => d.order === "B1").at(-1)?.flows[0].shortage,
    600,
  );
  assert.equal(
    r.rows.filter((d) => d.order === "B2").at(-1)?.flows[0].after,
    600,
  );
});
