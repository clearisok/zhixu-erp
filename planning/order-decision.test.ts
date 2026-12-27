import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "./engine.ts";
import { defaults } from "./shipping.ts";
import { type Input } from "./model.ts";
import {
  completion,
  incomingBatches,
  orderChecks,
  orderMaterials,
  previewDispatch,
  ratioEvidence,
  savedReadiness,
} from "./order-decision.ts";

function fixture(): Input {
  const today = "2026-12-20";
  const p: Input = {
    today,
    version: "LOCAL-TEST",
    updated: today,
    basis: "expected",
    policy: "交期优先",
    shipping: defaults(),
    groups: [
      {
        id: "G",
        capacity: 100,
        priority: 1,
        week: [0, 1, 2, 3, 4, 5, 6],
        on: [],
        off: [],
      },
    ],
    orders: [
      {
        id: "A",
        contract: "P",
        style: "S",
        color: "红",
        due: "2027-01-07",
        qty: 500,
        done: 0,
        priority: 1,
      },
    ],
    segments: [
      {
        id: "D",
        order: "A",
        group: "G",
        start: "2027-01-01",
        mode: "capacity",
        qty: 500,
      },
    ],
    materials: [],
    usage: [],
    events: [],
  };
  for (const [id, unit, demand, stock] of [
    ["F", "千克", 50, 49.6],
    ["T", "个", 10, 9],
  ] as const) {
    p.materials.push({
      id,
      name: id,
      contracts: ["P"],
      supplier: "S",
      way: "自购",
      unit,
      quantum: id === "T" ? 1 : undefined,
    });
    p.usage.push({
      material: id,
      order: "A",
      stage: id === "F" ? "裁剪" : "上线",
      prep: 4,
      confirmed: demand,
      applicable: 500,
    });
    for (const [kind, qty] of [
      ["opening", 0],
      ["receive", stock],
      ["domestic", 1],
      ["dispatch", 1],
    ] as const)
      p.events.push({
        id: id + kind,
        material: id,
        kind,
        date: today,
        unit,
        qty,
      });
  }
  return p;
}
const dates = new Map([
  ["T", "2026-12-25"],
  ["F", "2026-12-27"],
]);
test("先核出库、再跟进待补，额外原因和原始警告全部保留，单耗复核排最后", () => {
  const r = calculate(fixture());
  r.warnings.push({ reason: "测试用待核原因", group: "G" });
  const original = structuredClone(r.warnings);
  const checks = orderChecks(r);
  assert.deepEqual(
    checks.map((x) => [x.kind, x.lines.length]),
    [
      ["dispatch", 2],
      ["supply", 2],
      ["other", 1],
      ["rate", 2],
    ],
  );
  assert.equal(checks[2].title, original.at(-1)?.reason);
  assert.deepEqual(r.warnings, original);
  assert.deepEqual(orderChecks({ ...r, warnings: [] }), []);
});
test("在途明细按首个用料期限排序，同票同料只计未收量，模拟和失效到货不混入", () => {
  const p = fixture();
  p.usage[1].prep = 6;
  const ship = {
    id: "a",
    material: "F",
    kind: "ship",
    mode: "海运",
    date: p.today,
    unit: "千克",
    qty: 1,
    invoice: "INV1",
    eta: "2026-12-25",
  } as const;
  p.events.push(
    ship,
    { ...ship },
    { ...ship, id: "b", qty: 0.4 },
    { ...ship, id: "rec", kind: "receive", ref: "a", qty: 0.7 },
    { ...ship, id: "thread", material: "T", unit: "个" },
    { ...ship, id: "other", invoice: "INV2" },
    { ...ship, id: "bad", abnormal: true },
    { ...ship, id: "sim", kind: "plan" },
  );
  p.basis = "simulation";
  const batches = incomingBatches(p, calculate(p));
  assert.deepEqual(
    batches.map((b) => [
      b.event.invoice,
      b.deadline,
      b.rows.map((x) => [x.m.id, x.qty]),
    ]),
    [
      [
        "INV1",
        "2026-12-26",
        [
          ["T", 1],
          ["F", 0.7],
        ],
      ],
      ["INV2", "2026-12-28", [["F", 1]]],
    ],
  );
  p.basis = "confirmed";
  assert.deepEqual(incomingBatches(p, calculate(p)), []);
});
test("单单试排按最紧单料上限计算，需求与件数缺口不混加", () => {
  const p = fixture(),
    r = calculate(p),
    items = orderMaterials(p, r);
  assert.deepEqual(
    items.map((i) => [
      i.m.id,
      i.gap,
      i.deadline,
      ratioEvidence(p, i)?.supported,
    ]),
    [
      ["T", 1, "2027-01-01", 450],
      ["F", 0.4, "2027-01-01", 496],
    ],
  );
  assert.deepEqual(completion(r.summary[0], p.orders[0].due), {
    missing: 50,
    ratio: 90,
    finish: undefined,
    margin: undefined,
    label: "缺料风险",
  });
  p.usage[1].minimum = 2;
  assert.equal(ratioEvidence(p, items[0]), undefined);
});
test("补料分步预演，未关联出库不挪用，不自动计入未开启的模拟到货", () => {
  const p = fixture();
  p.events.push({
    id: "not-selected",
    kind: "plan",
    material: "F",
    date: "2026-12-24",
    qty: 100,
    unit: "千克",
  });
  const initial = structuredClone(p),
    r = calculate(p);
  const a = previewDispatch(p, r, dates, {
    F: { include: false, ready: dates.get("F")! },
  });
  assert.equal(a.result?.summary[0].ship, 496);
  assert.equal(
    a.after?.events.some((e) => e.id === "not-selected"),
    false,
  );
  const b = previewDispatch(a.after!, a.result!, dates, {
    F: { include: true, ready: dates.get("F")! },
  });
  assert.deepEqual(
    b.lots.map((l) => [l.mode, l.qty, l.eta]),
    [
      ["空运", 1, "2026-12-31"],
      ["快递", 0.4, "2026-12-31"],
    ],
  );
  assert.equal(b.result?.summary[0].ship, 500);
  assert.equal(completion(b.result!.summary[0], p.orders[0].due).margin, 2);
  assert.equal(b.result?.stocks.F.facts?.dispatched, 1);
  const reload = previewDispatch(b.after!, b.result!, dates, {});
  assert.equal(reload.applied, true);
  assert.equal(reload.lots.length, 2);
  assert.deepEqual(reload.after, b.after);
  assert.deepEqual(p, initial);
});
test("调整尾单的生产日，重算截止日、运输方式和交期余量", () => {
  const p = fixture();
  p.groups[0].off = ["2027-01-06"];
  p.segments[0].daily = { "2027-01-05": 50 };
  const plan = previewDispatch(p, calculate(p), dates, {});
  assert.deepEqual(
    plan.lots.map((l) => [l.mode, l.date]),
    [
      ["快陆", "2027-01-03"],
      ["空运", "2027-01-03"],
    ],
  );
  assert.equal(
    completion(plan.result!.summary[0], p.orders[0].due).label,
    "交期当天",
  );
  const delay = previewDispatch(p, calculate(p), dates, {
    T: { include: true, ready: "2027-01-03" },
  });
  assert.ok(delay.lots.some((l) => l.late));
  assert.equal(delay.result?.summary[0].ship, 450);
});
test("只取同版本备货假设，缺日期、仅已到厂、供应责任待核均不补造发运", () => {
  const p = fixture(),
    h = fixture();
  h.materials[0].ready = dates.get("F");
  assert.equal(savedReadiness(p, [{ input: h }]).get("F"), dates.get("F"));
  h.version = "OTHER";
  assert.equal(savedReadiness(p, [{ input: h }]).size, 0);
  assert.equal(
    previewDispatch(p, calculate(p), new Map(), {}).after,
    undefined,
  );
  p.basis = "confirmed";
  assert.equal(previewDispatch(p, calculate(p), dates, {}).after, undefined);
  p.basis = "expected";
  p.materials[1].review = "待核";
  const r = calculate(p);
  assert.equal(completion(r.summary[0], p.orders[0].due).label, "待核");
  assert.ok(
    previewDispatch(p, r, dates, {}).lots.every((l) => l.material !== "T"),
  );
});
