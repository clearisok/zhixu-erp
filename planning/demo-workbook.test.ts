import assert from "node:assert/strict";
import test from "node:test";
import { followOrders, stage } from "../features/next-desk/model.ts";
import { readiness } from "../features/next-desk/readiness.ts";
import { demoWorkbook } from "./demo-workbook.ts";
import { calculate } from "./engine.ts";
import type { StockEvent } from "./stock.ts";
import { sample } from "./sample.ts";
import { plus } from "./model.ts";

const material = "F01",
  line = "A1/F01";
const today = sample().today,
  day = (n: number) => plus(today, n);
const event = (
  kind: StockEvent["kind"],
  id: string,
  qty: number,
  fields: Partial<StockEvent> = {},
): StockEvent => ({
  kind,
  id,
  qty,
  material,
  unit: "米",
  date: today,
  ...fields,
});
const ship = event("ship", "SHIP", 900, {
  date: day(-6),
  eta: day(-1),
  mode: "陆运",
});
const receive = (id: string, n: number, date = today) =>
  event("receive", id, n, { ref: ship.id, date });

function project(...events: StockEvent[]) {
  const p = sample();
  p.events = [
    event("opening", "O", 0),
    event("domestic", "D", 1000),
    ...events,
  ];
  const book = demoWorkbook(p, calculate(p));
  return {
    line: book.lines.find((r) => r.id === line)!,
    batches: book.shipments.filter((b) => b.items.some((i) => i.line === line)),
    follow: followOrders(book, today).find((row) => row.order.id === "A1")!,
    readiness: readiness(book, "A1", day(1), today).rows.find(
      (row) => row.line.id === line,
    )!,
  };
}

test("已全收的逾期票进入全部到厂，按原发运和有效签收日期核对", () => {
  const { batches, line, follow, readiness } = project(receive("R", 900), ship);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].id, ship.id);
  assert.equal(batches[0].departed, ship.date);
  assert.equal(batches[0].items[0].arrived, today);
  assert.equal(stage(batches[0], today), "全部到厂");
  assert.equal(follow.late.length, 0);
  assert.equal(line.arrived, "900");
  assert.equal(readiness.received, "900");
});

test("同一票多次实收只保留未收余量，期初日前签收仍核销出运，重复联表不累加", () => {
  const first = receive("R1", 300, day(-1));
  const { batches, line, follow } = project(
    first,
    receive("R2", 200),
    { ...first },
    ship,
    { ...ship },
  );
  assert.equal(batches.length, 3);
  assert.equal(new Set(batches.map((b) => b.id)).size, 3);
  assert.equal(
    batches.flatMap((b) => b.items).reduce((n, i) => n + Number(i.amount), 0),
    900,
  );
  assert.deepEqual(
    batches.map((b) => b.items[0].arrived),
    [day(-1), today, null],
  );
  assert.equal(follow.late.length, 1);
  assert.equal(follow.late[0].items[0].amount, "400");
  assert.equal(line.arrived, "500");
  assert.equal(line.shipped, "900");
});

test("按转出后的净预约量投影未来预约，已出库和实发只扣一次", () => {
  const booking = event("reserve", "BOOK", 800, {
    date: day(3),
    booked: day(-3),
    mode: "快陆",
    eta: day(11),
  });
  const dispatch = event("dispatch", "OUT", 500, { ref: booking.id });
  const partial = event("ship", "ACT", 300, {
    ref: dispatch.id,
    mode: "快陆",
    eta: day(8),
  });
  const direct = event("ship", "DIRECT", 100, {
    ref: booking.id,
    mode: "陆运",
    eta: day(10),
  });
  const { batches, line, readiness } = project(
    booking,
    dispatch,
    partial,
    direct,
    { ...booking },
  );
  const held = batches.filter((b) => stage(b, today) === "预约出运");
  assert.equal(held.length, 1);
  assert.equal(held[0].items[0].amount, "200");
  assert.equal(held[0].departed, booking.date);
  assert.equal(held[0].eta, booking.eta);
  assert.equal(line.reserved, "200");
  assert.equal(line.staged, "200");
  assert.equal(line.shipped, "400");
  assert.equal(line.available, "200");
  assert.equal(
    readiness.events.reduce((n, e) => n + Number(e.amount), 0),
    400,
  );
});

test("过期未发不能冒充在途，模拟计划不能当作实发或到厂", () => {
  const booking = event("reserve", "OLD", 100, {
    date: day(-1),
    mode: "陆运",
    eta: day(9),
  });
  const plan = event("plan", "P", 300, { date: day(2) });
  const { batches, line, readiness } = project(booking, plan);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].departed, "");
  assert.match(batches[0].invoice, /预约未发/);
  assert.ok(batches[0].invoice.includes(booking.date));
  assert.equal(batches[0].eta, null);
  assert.equal(readiness.events.length, 0);
  assert.equal(line.shipped, "0");
  assert.equal(line.arrived, "0");
});

test("未知关联、跨池同号、签收超量、签收单位冲突均不展示可靠到厂", () => {
  for (const extra of [
    { ...receive("R", 400), ref: "bad" },
    { ...ship, material: "Z01" },
    receive("R", 1000),
    { ...receive("R", 100), unit: "KG" },
  ]) {
    const { batches, line } = project(ship, extra);
    assert.equal(line.arrived, null);
    assert.ok(!batches.some((b) => b.items.some((i) => i.arrived)));
  }
  const unlinked = project(ship, event("receive", "外来", 500));
  assert.equal(unlinked.line.arrived, "0");
  assert.equal(unlinked.batches[0].items[0].amount, "900");
});

test("米码按既有换算口径投影，实发与实收数量均以物料单位显示", () => {
  const { batches, line } = project(
    { ...ship, unit: "码", qty: 500 },
    { ...receive("R", 100), unit: "码" },
  );
  assert.equal(line.shipped, "457.2");
  assert.equal(line.arrived, "91.44");
  assert.deepEqual(
    batches.map((b) => b.items[0].amount),
    ["91.44", "365.76"],
  );
});
