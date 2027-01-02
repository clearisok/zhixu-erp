import { test } from "node:test";
import assert from "node:assert/strict";
import { columns } from "../features/next-desk/model.ts";
import { arrivalWindow, addDay } from "../features/next-desk/transit-model.ts";
import {
  amount,
  compareShipments,
  gpsPriority,
  followAlerts,
  gpsText,
  materialState,
  mode,
  pendingReason,
  receipt,
  reviewLabel,
  shipmentFields,
  shipmentMatches,
  stamp,
} from "../features/next-desk/gps-model.ts";

test("calendar counts searched tickets before slicing and covers calendar boundaries", () => {
  const d = "2026-12-26";
  const dates = { a:"2026-12-25", b:d, c:"2026-12-27", d:"2027-01-02", e:"2027-01-03", f:null };
  const rows = Object.keys(dates).concat("unresolved").map(id=>({id}));
  const view = (key, items=rows)=>arrivalWindow(items,{dates},d,key);
  const ids = key=>view(key).list.map(s=>s.id).join("");
  assert.deepEqual(["late","today","next","unknown","2026-12-29","2027-01-03"].map(ids),
    ["a","b","cd","f","","e"]);
  assert.equal(view("today").count("2026-12"),3);
  assert.equal(view("today").count("2027-01"),2);
  assert.equal(view("today",rows.slice(3)).count("next"),1);
  assert.equal(addDay("2028-03-01",-1),"2028-02-29");
  const many = Array.from({length:31},(_,i)=>({id:"g"+i}));
  const full=arrivalWindow(many,{dates:Object.fromEntries(many.map(s=>[s.id,d]))},d,"today");
  assert.equal(full.count("today"),31);
  assert.equal(full.list.slice(25).length,6);
});

test("snapshot time, zero and unknown quantities, and dispatch vs actual receipt stay distinguishable", () => {
  assert.equal(stamp("2026-01-01T16:00:01Z"), "2026-01-02 00:00");
  assert.equal(amount(null), "—");
  assert.equal(amount(0), "0");
  assert.equal(amount(1001.1000000000003), "1,001.1");
  assert.equal(receipt({ undated: true }), "历史已记，日期未录");
  assert.equal(receipt({ review: true, eta: "2026-05-02" }), "待复核");
  assert.equal(receipt({ outbound: "waiting", review: true }), "待出库");
  assert.equal(receipt({ outbound: "conflict" }), "待核对");
  assert.equal(receipt({ outbound: "shipped", ledgerIssue: "出运单数量与分配不一致" }), "出运单数量与分配不一致");
  assert.equal(receipt({ eta: "2026-05-03" }), "未记到厂");
  const d = {
    need: 2,
    unit: "件",
    supply: "自购",
    stocked: false,
    dispatched: true,
  };
  assert.equal(materialState(d), "出运已满足");
  assert.equal(materialState({ ...d, unit: "" }), "单位待核");
  assert.equal(materialState({ ...d, failed: true }), "追踪异常");
  assert.equal(
    materialState({ ...d, review: true, accepted: null }),
    "数量待核",
  );
  assert.match(
    pendingReason({ ...d, unitConflict: true, mergeMember: true }),
    /合并成员.*冲突/,
  );
});
test("shipment review actions and priority use ticket evidence, independent of approval status", () => {
  const ticket = {
    phase: "待出库", invoices: ["DEMO"], day: "2026-05-04", status: "草稿",
    eta: [], arrivals: [], checkCount: 0, removedCount: 0,
  };
  assert.equal(reviewLabel(ticket), "");
  const check = { ...ticket, phase: "待核对", checkCount: 2, removedCount: 1 };
  assert.equal(reviewLabel(check), "处理待核对（2）");
  assert.equal(shipmentFields({ ...check, unitWarnings: 3 })[9],
    "2 行待核对 · 已移出 1 行 · 3 行单位不同，未换算");
  assert.equal(reviewLabel({ ...check, checkCount: 0 }), "已移出（1）");
  assert.equal(reviewLabel({ ...ticket, hasActions: true }), "处理记录");
  const rows = [
    ticket, { ...ticket, phase: "在途" }, check, { ...ticket, day: "2026-05-03" },
    { ...ticket, phase: "逾期待核实" }, { ...ticket, phase: "全部到厂" },
  ].sort(compareShipments);
  assert.deepEqual(rows.map(row => shipmentFields(row)[8]),
    ["逾期待核实", "待核对", "在途", "待出库", "待出库", "全部到厂"]);
  assert.equal(rows[3].day, "2026-05-03");
});
test("shipment search and ten-column export use only the current subset and never substitute ETA for actual", () => {
  const s = {
    orderIds: ["1"],
    day: "2026-06-13",
    invoices: ["A-1", "A-2"],
    mode: "Land quickly",
    lines: 4,
    confirmed: 3,
    unmatched: 2,
    undated: 2,
    phase: "部分到厂",
    eta: ["2026-06-15", "2026-06-16", "2026-06-17"],
    arrivals: ["2026-06-14"],
  };
  const index = new Map([
    ["1", { contract: "TRIAL-670", styles: ["白衬衣"] }],
    ["2", { contract: "OTHER", styles: ["裙"] }],
  ]);
  assert.ok(shipmentMatches(s, index, "Ａ-２ 白衬衣 陆运"));
  assert.ok(!shipmentMatches(s, index, "OTHER"));
  assert.equal(mode("Unknown"), "Unknown");
  assert.equal(shipmentFields(s).length, columns.length);
  assert.deepEqual(shipmentFields(s), [
    "A-1 / A-2",
    "2026-06-13",
    "陆运快线",
    4,
    2,
    3,
    "2026-06-15 至 2026-06-17",
    "2026-06-14",
    "部分到厂",
    "2 行历史到厂未录日期",
  ]);
  assert.equal(shipmentFields({ ...s, arrivals: [] })[7], "");
});
test("copied summaries retain source, business day, scope and unknown dates", () => {
  const o = {
    items: 6,
    needsCheck: 2,
    chase: 3,
    batches: 2,
    late: 1,
    confirmed: 4,
    lines: 7,
    undated: 2,
  };
  assert.equal(gpsPriority(o).rank, 0);
  assert.match(
    gpsText(o, "2026-06-15"),
    /Cargo-GPS · 2026-06-15 快照.*\n.*\n.*4\/7 行已记到厂（含 2 行无日期）/,
  );
  assert.match(gpsText({ ...o, failed: true }, "2026-06-15"), /追踪异常/);
});

test("journal and GPS risk links retain separate dates, priorities and line ownership", () => {
  const order = {
    order: { id: "a" },
    rank: 0,
    label: "逾期待核",
    attention: { id: "b", eta: "2026-06-06" },
  };
  const calm = { order: order.order, rank: 7, label: "跟进中" };
  const day = "2026-06-08",
    snapshot = "2026-06-05";
  const [manual, gps] = followAlerts(order, { late: 1 }, day, snapshot);
  assert.equal(manual.href, "/workbench?focus=a&source=manual&batch=b");
  assert.match(manual.label, /本站 · 逾期 2 天 · 2026-06-06/);
  assert.equal(gps.href, "/workbench?focus=a&source=gps&gpsRisk=late");
  assert.match(gps.label, /GPS · 1 批逾期待核 · 2026-06-05/);
  assert.deepEqual(followAlerts(order, { late: 0 }, day, snapshot), [manual]);
  assert.deepEqual(followAlerts(calm, { late: 1 }, day, snapshot), [gps]);
  assert.deepEqual(followAlerts(calm, undefined, day, snapshot), []);
  assert.deepEqual(followAlerts(order, undefined, day), [manual]);
  const [bad] = followAlerts(calm, { failed: true, late: 1 }, day, snapshot);
  assert.match(bad.label, /追踪异常/);
  assert.doesNotMatch(bad.href, /gpsRisk/);
  for (const [key, risk] of [
    ["reviewLines", "review"],
    ["chase", "chase"],
    ["needsCheck", "check"],
  ]) {
    const [link] = followAlerts(calm, { [key]: 1 }, day, snapshot);
    assert.equal(link.href, "/workbench?focus=a&source=gps&gpsRisk=" + risk);
  }
});

test("waiting work highlights due, overdue and recent unmatched freight without promoting estimated history", async () => {
  const { freightRows, factoryProgress } = await import("../features/next-desk/freight-model.ts");
  const day = "2027-01-02";
  const row = {
    lines: 1,
    confirmed: 0,
    eta: [],
    arrivals: [],
    invoices: ["SEA"],
    phase: "待核对",
    checkCount: 1,
  };
  const shipments = [
    { ...row, id: "estimate", arrivalSource: "eta", confirmed: 1, eta: ["2026-12-12"] },
    { ...row, id: "unnamed", unresolved: "pending", invoices: [] },
    { ...row, id: "done", phase: "全部到厂", confirmed: 1, checkCount: 0 },
    { ...row, id: "late", eta: ["2027-01-01"] },
    { ...row, id: "now", eta: [day] },
    { ...row, id: "prior" },
    { ...row, id: "port", phase: "在途", checkCount: 0 },
    { ...row, id: "part", factoryProgress: { unit: "米", received: 25, total: 60 } },
  ];
  const flow = freightRows(shipments, {
    shipments,
    day,
    freight: {
      prior: { historical: true },
      port: { port: day },
      part: { port: day, last: day, complete: 0 },
    },
  });
  const ids = (k) =>
    shipments
      .filter((s) => flow.matches(s, k))
      .sort(flow.compare)
      .map((s) => s.id);
  assert.deepEqual(ids("待到货"), ["late", "now", "part", "port", "unnamed"]);
  assert.deepEqual(ids("已到厂"), ["done"]);
  assert.deepEqual(ids("历史待确认").sort(), ["estimate", "prior"]);
  assert.equal(ids("单据核对").length, 6);
  assert.equal(ids("全部批次").length, 8);
  assert.equal(factoryProgress(shipments[0]), "0 / 1 行");
  assert.equal(factoryProgress(shipments.at(-1)), "25 / 60 米");
});
