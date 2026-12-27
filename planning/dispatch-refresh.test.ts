import { test } from "node:test";
import assert from "node:assert/strict";
import { type Input, type Segment } from "./model.ts";
import { defaults } from "./shipping.ts";
import { calculate } from "./engine.ts";
import {
  withTransport,
  refreshTransport,
  transportBreakdown,
} from "./compare.ts";
import { previewDispatch } from "./order-decision.ts";
import { validate } from "./api.ts";

const today = "2027-01-02";
const segment = (
  id: string,
  order: string,
  qty: number,
  start = "2027-01-25",
): Segment => ({ id, order, qty, mode: "capacity", group: "G", start });
function colors(): Input {
  return {
    today,
    version: "LOCAL-SYN",
    updated: today,
    basis: "expected",
    policy: "交期优先",
    shipping: defaults(),
    groups: [
      {
        id: "G",
        capacity: 100,
        priority: 1,
        week: [1, 2, 3, 4, 5, 6],
        on: [],
        off: [],
      },
    ],
    orders: ["B", "K"].map((id, i) => ({
      id,
      contract: "TEST",
      style: "STYLE",
      color: id,
      due: "2027-02-05",
      qty: i ? 350 : 100,
      done: 0,
      priority: i + 1,
    })),
    segments: [segment("first", "B", 100), segment("mid", "K", 350)],
    materials: ["B", "K"].map((id) => ({
      id,
      name: "布" + id,
      unit: "米",
      contracts: ["TEST"],
      supplier: "D",
      way: "自购",
    })),
    usage: ["B", "K"].map((id) => ({
      order: id,
      material: id,
      stage: "裁剪",
      gross: 1,
      prep: 7,
    })),
    events: [
      {
        id: "B0",
        material: "B",
        kind: "opening",
        qty: 97,
        unit: "米",
        date: today,
      },
      {
        id: "B1",
        material: "B",
        kind: "domestic",
        qty: 10,
        unit: "米",
        date: today,
      },
      {
        id: "K0",
        material: "K",
        kind: "opening",
        qty: 350,
        unit: "米",
        date: today,
      },
    ],
  };
}
function partial() {
  const p = colors();
  p.orders.length = p.materials.length = p.usage.length = p.segments.length = 1;
  p.events.length = 2;
  p.events[0].qty = 0;
  p.events[1].qty = 60;
  p.segments = [
    segment("first", "B", 60, "2027-01-13"),
    segment("tail", "B", 40, "2027-01-30"),
  ];
  return p;
}
const preview = (p: Input, ready?: string) =>
  previewDispatch(
    p,
    calculate(p),
    new Map(),
    ready ? { B: { include: true, ready } } : {},
  );
const lots = (p: Input) =>
  p.events.filter((e) => e.fromDomestic).map((e) => [e.qty, e.mode, e.date]);
function change(p: Input, edit: (q: Input) => void) {
  const q = structuredClone(p);
  edit(q);
  return refreshTransport(p, q);
}
test("现货 60 米先发，后补 40 米按可发日期单独选路，一次或分两次回投一致", () => {
  const p = partial(),
    base = structuredClone(p);
  const a = preview(p, "2027-01-15");
  assert.equal(a.result?.summary[0].ship, 100);
  assert.deepEqual(
    a.lots.map((l) => [l.qty, l.mode, l.depart, l.eta]),
    [
      [60, "快递", today, "2027-01-06"],
      [40, "快陆", "2027-01-15", "2027-01-23"],
    ],
  );
  assert.equal(a.result!.stocks.B.domestic, 0);
  assert.equal(a.result!.stocks.B.facts!.domesticGross, 60);
  assert.deepEqual(preview(preview(p).after!, "2027-01-15").after, a.after);
  assert.deepEqual(preview(a.after!).after, a.after);
  validate(JSON.parse(JSON.stringify(a.after)), p.version);
  assert.deepEqual(p, base);
});
test("同一需求跨两批，合并策略和全局可发日也不能提前动用补料", () => {
  const p = partial();
  p.segments = [segment("one", "B", 100, "2027-01-13")];
  p.shipping.strategy = "合并批次";
  p.shipping.ready = today;
  const a = preview(p, "2027-01-15");
  assert.deepEqual(
    a.lots.map((l) => [l.qty, l.depart]),
    [
      [60, today],
      [40, "2027-01-15"],
    ],
  );
  assert.equal(a.result?.summary[0].ship, 60);
  assert.equal(a.result!.stocks.B.domestic, 0);
});
test("色序拆段释放旧陆运，取消尾段后释放占用，再加回时自动重算", () => {
  const a = withTransport(colors());
  assert.deepEqual(lots(a), [[3, "陆运", "2027-01-12"]]);
  const b = change(a, (x) => {
    x.segments[0].qty = 97;
    x.segments.push(segment("last", "B", 3));
  });
  assert.deepEqual(lots(b), [[3, "海运", "2027-01-20"]]);
  assert.equal(calculate(b).stocks.B.domestic, 7);
  const c = change(b, (x) => {
    x.segments.pop();
    x.orders[0].qty = 97;
  });
  assert.deepEqual(lots(c), []);
  assert.equal(calculate(c).stocks.B.domestic, 10);
  const d = change(c, (x) => {
    x.orders[0].qty = 100;
    x.segments.push(segment("last", "B", 3));
  });
  assert.deepEqual(d, b);
  assert.deepEqual(withTransport(d), d);
});
test("在途提前、延期、工时、用量与期初变化均和干净重算相同，不吞人工到货", () => {
  const p = colors();
  p.events[0].qty = 94;
  p.events[1].qty = 13;
  p.segments[0].qty = 97;
  p.segments.push(segment("last", "B", 3));
  p.events.push(
    {
      id: "eta",
      material: "B",
      unit: "米",
      kind: "ship",
      date: today,
      eta: "2027-01-17",
      qty: 3,
    },
    {
      id: "manual",
      material: "K",
      unit: "米",
      kind: "plan",
      date: today,
      qty: 1,
    },
  );
  const a = withTransport(p);
  assert.deepEqual(lots(a), [[3, "海运", "2027-01-20"]]);
  const b = change(a, (x) => {
    x.events[3].eta = "2027-01-22";
  });
  assert.deepEqual(lots(b), [[3, "陆运", "2027-01-12"]]);
  for (const edit of [
    (x: Input) => {
      x.events[3].eta = "2027-01-17";
    },
    (x: Input) => {
      x.usage[0].gross = 1.02;
    },
    (x: Input) => {
      x.events[0].qty = 100;
    },
    (x: Input) => {
      x.groups[0].off = ["2027-01-25", "2027-01-26", "2027-01-27"];
    },
  ]) {
    const q = change(b, edit);
    assert.deepEqual(q, withTransport(q));
    assert.deepEqual(
      q.events.find((e) => e.id === "manual"),
      p.events[4],
    );
  }
});
test("手动改期的到货不被重算覆盖，不重复占用，恢复自动后重新建议", () => {
  const a = withTransport(colors());
  const b = change(a, (x) => {
    x.events.find((e) => e.fromDomestic)!.date = "2027-01-14";
  });
  const c = change(b, (x) => {
    x.groups[0].capacity = 200;
  });
  assert.deepEqual(lots(c), [[3, "陆运", "2027-01-14"]]);
  assert.equal(calculate(c).stocks.B.domestic, 7);
  const d = change(c, (x) => {
    delete x.events.find((e) => e.fromDomestic)!.pinned;
  });
  assert.deepEqual(lots(d), lots(a));
  const e = change(d, (x) => {
    x.basis = "expected";
  });
  assert.deepEqual(lots(e), []);
  assert.deepEqual(
    change(e, (x) => {
      x.basis = "simulation";
    }),
    d,
  );
});
test("模拟补料只在模拟口径可用，不得抵消已超用的真实台账", () => {
  const a = preview(partial(), "2027-01-15").after!;
  const b = change(a, (x) => {
    x.basis = "expected";
  });
  assert.equal(calculate(b).stocks.B.domestic, 60);
  const c = change(a, (x) =>
    x.events.push({
      id: "excess",
      kind: "dispatch",
      date: today,
      qty: 61,
      material: "B",
      unit: "米",
    }),
  );
  assert.deepEqual(lots(c), []);
  assert.equal(calculate(c).stocks.B.domestic, null);
});
test("同一批在途虽延误也不重复补运，未发缺口和库存占用保持一致", () => {
  const p = colors();
  p.events[1].qty = 13;
  p.events.push({
    id: "moving",
    material: "B",
    unit: "米",
    kind: "ship",
    date: today,
    eta: "2027-01-17",
    qty: 3,
  });
  const b = change(withTransport(p), (x) => {
    x.events[3].eta = "2027-01-22";
  });
  assert.deepEqual(lots(b), []);
  assert.equal(calculate(b).summary[0].ship, 97);
  assert.equal(calculate(b).stocks.B.domestic, 10);
  const c = change(b, (x) => {
    x.events[3].qty = 1;
  });
  assert.deepEqual(lots(c), [[2, "陆运", "2027-01-12"]]);
  assert.equal(calculate(c).stocks.B.domestic, 10);
});
test("自定义上限在现货与多笔补料之间共享，模拟切换不重复添加", () => {
  const p = preview(partial(), "2027-01-15").after!;
  const b = change(p, (x) => {
    x.shipping.strategy = "自定义";
    x.shipping.customQty = 70;
    x.shipping.customMode = "快递";
    x.materials[0].supplements = [
      { qty: 20, ready: "2027-01-15" },
      { qty: 20, ready: "2027-01-16" },
    ];
  });
  assert.deepEqual(
    lots(b).map((a) => a[0]),
    [60, 10],
  );
  assert.equal(calculate(b).stocks.B.domestic, 30);
  const c = change(p, (x) => {
    x.basis = "expected";
  });
  const trial = preview(c, "2027-01-15").after!;
  assert.deepEqual(trial.materials[0].supplements, [
    { qty: 40, ready: "2027-01-15" },
  ]);
  assert.equal(calculate(trial).stocks.B.domestic, 0);
});
test("发运对比按单位统计，回投前后各计一次，历史批次保持原值", () => {
  const p = colors();
  p.events[2].qty = 347;
  p.events[2].unit = p.materials[1].unit = "个";
  p.events.push({
    id: "labels",
    material: "K",
    qty: 3,
    kind: "domestic",
    date: today,
    unit: "个",
  });
  const a = withTransport(p);
  const orig = transportBreakdown(p, calculate(p));
  assert.equal(orig.batches, 2);
  assert.equal(orig.totals.get("陆运")?.get("米"), 3);
  assert.deepEqual(orig, transportBreakdown(a, calculate(a)));
  const b = change(a, (x) => {
    x.segments[0].qty = 97;
    x.segments.push(segment("last", "B", 3));
  });
  const after = transportBreakdown(b, calculate(b));
  assert.equal(after.totals.get("海运")?.get("米"), 3);
  assert.equal(after.totals.get("海运")?.get("个"), 3);
  assert.deepEqual(orig, transportBreakdown(a, calculate(a)));
});
