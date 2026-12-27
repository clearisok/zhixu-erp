import test from "node:test";
import assert from "node:assert/strict";
import { available, sum, values } from "../server/cargo/tracking-values.ts";
import { demoTracking, demoOrders, demoDemand } from "./demo-tracking.ts";
import { sample } from "./sample.ts";
import { calculate } from "./engine.ts";
import { plus, type Input } from "./model.ts";

const options = { extra: false, trim: false };
const page = (input: Input, query = "flat=1") =>
  demoTracking(input, calculate(input), new URLSearchParams(query));
const find = (input: Input, id: string) =>
  page(input).items.find((item) => item.id === id)!;

test("原追踪查询与销售合同抽屉共用一份分色合同，仍按 V4 的两款分页、搜索和排序", () => {
  const p = sample(),
    before = structuredClone(p);
  const orders = demoOrders(p);
  assert.equal(orders.length, new Set(p.orders.map((o) => o.contract)).size);
  assert.equal(orders.find((o) => o.id === "B1")!.quantity, 5000);
  assert.equal(page(p, "view=tracking-v4&page=0").size, 2);
  assert.equal(page(p, "page=1").page, 1);
  assert.equal(page(p, "flat=1").size, 25);
  const list = page(p, "orderId=B2&flat=1&desc=1&sort=7");
  assert.deepEqual(
    list.items.map((t) => [t.order, t.id, t.demand?.quantity]),
    [
      ["B1", "L02", 5000],
      ["B1", "Z03", 3000],
      ["B1", "Z02", 2000],
    ],
  );
  assert.equal(list.contracts.B1.source, 4);
  // The common label has a white request too, and is therefore searchable.
  assert.deepEqual(
    page(p, "q=２６３２+白色").items.map((t) => t.id),
    ["Z03", "L02"],
  );
  assert.deepEqual(
    page(p, "q=２６３２+白色拉链").items.map((t) => t.id),
    ["Z03"],
  );
  assert.equal(page(p, "orderId=missing").total, 0);
  assert.deepEqual(p, before);
});

test("同合同通用料只列一次；跨合同不复制共用仓数量，按单查询也不重新认领", () => {
  const p = sample();
  const common = find(p, "L02");
  assert.equal(common.d.length, 2);
  assert.equal(common.i.length, 1);
  const shared = page(p, "flat=1&q=共用洗标");
  assert.equal(shared.items.length, 2);
  assert.equal(
    shared.items.reduce((sum, t) => sum + t.demand!.quantity!, 0),
    11000,
  );
  for (const id of ["D1", "E1"]) {
    const [row] = page(p, "orderId=" + id).items;
    assert.equal(row.order, id);
    assert.equal(row.i.length, 0);
    assert.equal(available(row, options, p.today), null);
    assert.match(row.demand!.issue!, /共用池/);
  }
  p.materials.find((m) => m.id === "L04")!.contracts.pop();
  assert.match(page(p, "orderId=E1").items[0].demand!.issue!, /未授权/);
});

test("国内入库不加工厂期初、模拟计划或预计批次，过期预约不计已发", () => {
  const p = sample();
  const cloth = find(p, "F01"),
    tag = find(p, "T03");
  assert.equal(sum(cloth.i), 840);
  assert.equal(values(cloth, options, p.today)[19], 0);
  assert.equal(values(tag, options, p.today)[17], null);
  assert.equal(tag.b[0].n, 3000);
  assert.match(tag.b[0].status, /预约未发/);
  assert.equal(available(tag, options, p.today), null);
  assert.equal(find(p, "Z08").b.length, 0);
  assert.ok(page(p, "review=1").items.length > 0);
  assert.match(find(p, "F06").demand!.issue!, /单位/);
  const upcoming = p.events.find(
    (e) => e.material === "T03" && e.kind === "reserve",
  )!;
  upcoming.date = plus(p.today, 1);
  const held = find(p, "T03");
  assert.equal(values(held, options, p.today)[16], 3000);
  assert.equal(values(held, options, p.today)[17], 0);
  assert.equal(available(held, options, p.today), 0);
  assert.ok(
    page(p, "advice=1").items.some(
      (t) => t.id === "F05" && t.start === plus(p.today, 6),
    ),
  );
});

test("出库关联实发、分批签收和重复联表不能占两次库存", () => {
  const p = sample(),
    ship = p.events.find((e) => e.material === "Z01" && e.kind === "ship")!;
  ship.ref = "派单";
  p.events.push(
    { ...ship },
    {
      id: "派单",
      kind: "dispatch",
      material: ship.material,
      qty: 900,
      date: ship.date,
      unit: ship.unit,
    },
    ...[200, 300].map((qty, i) => ({
      id: "签收" + i,
      kind: "receive" as const,
      ref: ship.id,
      material: ship.material,
      date: p.today,
      qty,
      unit: ship.unit,
    })),
  );
  const row = find(p, "Z01");
  assert.equal(sum(row.o), 900);
  assert.equal(sum(row.b), 900);
  assert.equal(values(row, options, p.today)[19], 500);
  assert.equal(available(row, options, p.today), 200);
  p.events.push({ ...ship, material: "Z02" });
  for (const id of ["Z01", "Z02"]) {
    const conflicting = find(p, id);
    assert.equal(conflicting.b.length, 0);
    assert.equal(conflicting.i.length, 0);
    assert.match(conflicting.demand!.issue!, /跨池/);
  }
});

test("需求、采购和设置仅可查阅，物料凭证与合同必须同时吻合", () => {
  const p = sample();
  p.materials.find((m) => m.id === "F01")!.purchase = 2800;
  const result = calculate(p);
  const item = find(p, "F01");
  const params = new URLSearchParams({
    orderId: item.order,
    key: item.demand!.key,
  });
  const panel = demoDemand(p, result, params);
  assert.ok(panel && "row" in panel);
  assert.equal(panel.canEdit, false);
  assert.equal(panel.row.received, 840);
  assert.equal(panel.row.purchase, 2800);
  assert.equal(panel.row.choices[0].id, "REQ-A1-F01");
  assert.equal(panel.row.quantity, 2160);
  params.set("orderId", "B2");
  assert.equal(demoDemand(p, result, params), null);
  assert.equal(demoDemand(p, result, new URLSearchParams())!.canEdit, false);
});
