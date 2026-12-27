import assert from "node:assert/strict";
import { test } from "node:test";
import { allocationId } from "../cargo/tracking-values.ts";
import { startPage } from "../cargo/start-page.ts";
import { followPage, followQuery } from "../cargo/follow-page.ts";

const order = "33685300-29fd-4de9-a909-000000000001";
const now = Date.parse("2026-12-28T16:00:00Z"); // 12/29 in Shanghai
const key = "a".repeat(64);
const unit = "米";
const arrival = (id, n, changes) => ({
  id, group: id.padStart(32, "0"), n, inv: "INV-" + id, unit, no: "CY" + id,
  day: "2026-12-20", eta: "2026-12-30", arr: "", status: "生效",
  review: false, src: "", orig: [], ...changes,
});
const received = arrival("1", 60, { arr: "2026-12-25", src: "manual" });
const shipments = [received, arrival("2", 25), arrival("3", 15)];
const material = (changes) => ({
  id: "row", style: "F-106", contract: "SO-106", name: "斜纹布",
  color: "711 藏青", applicable: "", kind: "面料", unit, supplier: "织造甲",
  spec: "全棉", review: [], d: [{ id: "1", code: "TW", way: "自购" }],
  ps: [{ id: "P", n: 100, unit, supplier: "织造甲", no: "PO-01" }],
  i: [{ id: "R", n: 100, unit, no: "RK-01", buy: "PO-01" }],
  o: [], b: shipments, demand: { key, status: "confirmed", quantity: 100 },
  ...changes,
});
const plan = (id, start, color = null) => ({ id, order, start, color, planVersion: 15 });
const plans = [
  plan("other", "2026-12-29", "800 银灰"),
  plan("line1", "2027-01-04", "藏青"),
  plan("line2", "2027-01-04", "711"),
  plan("later", "2027-01-06", "711 藏青"),
];
const query = (p) => followQuery(new URLSearchParams({ follow: "start", ...p }));
const focus = { demandKey: key, focusOrder: order };
function read(p = {}, { data = [material()], schedule = plans, age = 0, version = 1 } = {}) {
  const snapshot = {
    day: "2026-12-29",
    capturedAt: new Date(now - age).toISOString(),
  };
  const track = { items: data.map((m) => ({ ...m, batches: m.batches ?? [] })) };
  const linked = [{ id: order, contract: "SO-106", tracks: [track] }];
  const view = { project: (t) => t.items.map(m => ({ ...m, batches: undefined })), revision: () => version };
  return (p.follow === "supplier" ? followPage : startPage)(
    snapshot, linked, query(p), schedule, view, now,
  );
}
const detail = (params, options) => {
  const list = read(params, options);
  return read({ ...params, revision: list.revision, group: list.groups[0].id }, options).detail;
};

test("A single V5 requirement sees all earliest applicable segments and all contributions on a day", () => {
  const list = read();
  assert.equal(list.day, "2026-12-29");
  assert.equal(list.total, 1);
  assert.equal(list.groups[0].start, "2027-01-04");
  assert.equal(list.groups[0].count, 1);
  assert.equal(list.groups[0].label, "备料偏紧");
  const { rows: [row] } = detail();
  assert.deepEqual(row.assignments.map((r) => r.id), ["line1", "line2"]);
  assert.equal(row.planVersion, 15);
  assert.equal(row.facts.expected, "2026-12-30");
  assert.equal(row.facts.deadline, "2026-12-28");
  assert.equal(row.facts.arrivalGap, 40);
  assert.equal(row.facts.chase, false);
  assert.ok(!("copy" in row.facts));
  assert.deepEqual(row.lots.map((l) => l.cumulative), [60, 100, 100]);
  const focusRow = read(focus);
  assert.deepEqual(focusRow.detail.rows[0], row);
  assert.equal(focusRow.scopeRevision, list.scopeRevision);
  const sameTicket = read(focus, { data: [material({
    b: [received, shipments[1], { ...shipments[2], group: shipments[1].group }],
  })] }).detail.rows[0];
  assert.deepEqual(sameTicket.lots.map((l) => l.n), [60, 40]);
});

test("Week uses inclusive local day through +6, all spans other dates, none never fabricates a deadline", () => {
  for (const [date, total] of [
    ["2026-12-28", 0], ["2026-12-29", 1], ["2027-01-04", 1], ["2027-01-05", 0],
  ]) {
    const options = { schedule: [plan("P", date)] };
    assert.equal(read({ riskOnly: 0 }, options).total, total);
    assert.equal(read({ window: "all", riskOnly: 0 }, options).total, 1);
    assert.equal(read({ window: "none" }, options).total, 0);
  }
  const noPlan = read({ window: "none" }, { schedule: [plans[0]] });
  assert.equal(noPlan.groups[0].deadline, "");
  assert.equal(noPlan.groups[0].label, "未排单");
  assert.equal(read({}, { data: [material({ color: "通用" })] }).groups[0].start, "2026-12-29");
  const timely = { data: [material({ name: "树脂纽扣" })] };
  assert.equal(read({}, timely).allTotal, 1);
  assert.equal(read({}, timely).total, 0);
  assert.equal(read({ riskOnly: 0 }, timely).groups[0].label, "预计按时");
  assert.equal(read({ riskOnly: 0 }, {
    data: [material({ b: [{ ...received, n: 105 }] })],
  }).groups[0].label, "已登记覆盖");
  const sameDate = (eta) => read({}, {
    data: [material({ b: [received, arrival("2", 40, { eta })] })],
  }).groups[0].label;
  assert.equal(sameDate("2027-01-04"), "备料偏紧");
  assert.equal(sameDate("2027-01-05"), "预计晚于上线");
});

test("Unshipped demand uses four calendar-day cutoffs without inventing coverage", () => {
  // Shanghai 12/29, fabric is due seven days before the earliest matching start.
  for (const [start, mode, label, limit, eta, tooLate] of [
    ["2027-01-24", "海运", "常规运输", "2026-12-30", "2027-01-16", false],
    ["2027-01-23", "海运", "常规运输", "2026-12-29", "2027-01-16", false],
    ["2027-01-22", "陆运", "需加急", "2027-01-05", "2027-01-08", false],
    ["2027-01-15", "陆运", "需加急", "2026-12-29", "2027-01-08", false],
    ["2027-01-14", "快陆", "紧急出运", "2026-12-30", "2027-01-06", false],
    ["2027-01-13", "快陆", "紧急出运", "2026-12-29", "2027-01-06", false],
    ["2027-01-12", "快递", "开工风险", "2027-01-01", "2027-01-02", false],
    ["2027-01-09", "快递", "开工风险", "2026-12-29", "2027-01-02", false],
    ["2027-01-08", "快递", "开工风险", "2026-12-28", "2027-01-02", true],
    ["2026-12-29", "快递", "开工风险", "2026-12-18", "2027-01-02", true],
  ]) {
    const options = { schedule: [plan("a", start), plan("b", start)], data: [material({ b: [] })] };
    const params = { window: "all", riskOnly: 0 };
    const list = read(params, options);
    assert.equal(list.groups[0].count, 1);
    assert.equal(list.groups[0].label, label);
    assert.deepEqual(list.groups[0].dispatch, { mode, tooLate });
    const row = detail(params, options).rows[0];
    assert.deepEqual(row.dispatch, { mode, urgency: label, quantity: 100, limit, eta, tooLate, transitRisk: "" });
    assert.equal(row.facts.expected, "");
    assert.equal(row.facts.covered, "");
    assert.equal(row.facts.arrivalGap, 100);
    assert.equal(row.facts.risk, mode === "海运" ? "" : label);
    const risks = read({ window: "all" }, options);
    assert.equal(risks.allTotal, 1);
    assert.equal(risks.total, mode === "海运" ? 0 : 1);
  }
});

test("Only the residual gets a shipping estimate. Issued or unreliable amounts never turn into a new dispatch", () => {
  const row = (changes, options = {}) => read(focus, {
    schedule: [plan("a", "2027-01-15")], data: [material(changes)], ...options,
  }).detail.rows[0];
  const partial = row({ b: [received, shipments[1]] });
  assert.equal(partial.dispatch.mode, "陆运");
  assert.equal(partial.dispatch.quantity, 15);
  assert.equal(partial.facts.arrivalGap, 40);
  assert.equal(partial.facts.expected, "");
  assert.equal(row({ b: [received, arrival("3", 40, { mode: "空运" })] }).dispatch, undefined);
  const late = row({ b: [arrival("2", 30, { eta: "2027-01-16" })] });
  assert.equal(late.label, "预计晚于上线");
  assert.equal(late.dispatch.urgency, "需加急");
  assert.equal(late.dispatch.quantity, 70);
  assert.equal(row({ b: [received], name: "纸箱" }).dispatch.limit, "2027-01-05");
  for (const changes of [
    { o: [{ sid: "", n: 20 }] }, { o: [{ sid: "missing", n: 15 }] },
    { incomplete: true }, { unitMixed: true }, { unit: "" },
    { demand: { key, status: "overseas", quantity: 100 } },
    { demand: { key, status: "review", quantity: 100 } },
  ]) assert.equal(row({ b: [], ...changes }).dispatch, undefined);
  assert.equal(row({ b: [] }, { schedule: [] }).dispatch, undefined);
  assert.equal(row({ b: [] }, { age: 3600001 }).dispatch, undefined);
  assert.equal(row({ b: [arrival("1", 100, { arr: "2026-12-25", src: "manual" })] }).dispatch, undefined);
});

test("Same start groups keep the most urgent material and filter standard sea shipments before counting", () => {
  const data = ["纸箱", "拉链", "里料", "面料"].map((name, i) => material({ id: "m" + i, name, b: [] }));
  const options = { data, schedule: [plan("a", "2027-01-12")] };
  const page = detail({ window: "all" }, options);
  assert.deepEqual(page.rows.map(r => r.dispatch.mode), ["快递", "快陆", "陆运", "陆运"]);
  const later = { data, schedule: [plan("b", "2027-01-16")] };
  assert.equal(read({ window: "all", riskOnly: 0 }, later).groups[0].count, 4);
  assert.equal(read({ window: "all" }, later).groups[0].count, 3);
});

test("Excluded allocations remain visible with a reason but never complete a requirement", () => {
  for (const change of [
    { day: "2026-12-30" }, { status: "草拟" }, { n: -85 }, { unit: "码" },
    { eta: "2026-12-28" }, { eta: "" }, { review: true },
    { arr: "2026-12-21", src: "eta" },
  ]) {
    const row = read(focus, {
      data: [material({ b: [received, arrival("2", 40, change)] })],
    }).detail.rows[0];
    assert.equal(row.facts.expected, "");
    assert.equal(row.facts.arrivalGap, 40);
    assert.equal(row.label, "尚未覆盖需求");
    assert.equal(row.dispatch, undefined);
    const held = row.lots.find(l => l.group === "2".padStart(32, "0"));
    assert.ok(held.reason);
    assert.equal(held.cumulative, null);
  }
  const stale = read(focus, { age: 3600001 }).detail.rows[0];
  assert.equal(stale.label, "快照已过期");
  assert.equal(stale.facts.expected, "");
  assert.equal(stale.facts.arrivalGap, null);
  assert.ok(stale.lots.every(l => l.cumulative === null));
  for (const change of [
    { unitMixed: true }, { unit: "" }, { unitStatus: "shipment" },
    { incomplete: true }, { demand: { key, status: "confirmed", quantity: 10, issue: "单位不统一" } },
  ]) {
    const item = read(focus, { data: [material({ ...change, name: "树脂纽扣" })] }).detail.rows[0];
    assert.equal(item.label, "待核");
    assert.equal(item.facts.expected, "");
    assert.equal(item.facts.covered, "");
    assert.equal(item.facts.arrivalGap, null);
  }
});

test("Ticket lookups preserve the list scope and reject unpaired or duplicated V5 allocations", () => {
  const mapped = { ...shipments[1], [allocationId]: "paired-2" };
  const ticket = {
    ...mapped, id: mapped[allocationId], invoice: mapped.inv, qty: mapped.n, dispatch: mapped.no,
  };
  const options = (...projected) => ({
    data: [material({ b: [received, ...projected, shipments[2]], batches: [ticket] })],
  });
  const params = { shipmentGroup: mapped.group };
  const list = read({ window: "all", riskOnly: 0 }, options(mapped));
  const lookup = read(params, options(mapped));
  assert.equal(lookup.scopeRevision, list.scopeRevision);
  assert.equal(lookup.detail.id, mapped.group);
  assert.deepEqual(lookup.detail.rows[0].lots.map(l => l.n), [60, 25, 15]);
  assert.ok(!JSON.stringify(lookup).includes("paired-2"));
  for (const changed of [
    options(), options(shipments[1]), options(mapped, mapped), options({ ...mapped, n: 26 }),
  ]) assert.throws(() => read(params, changed), { status: 409 });
});

test("Start groups sort and filter before pagination, and exact batch lookup never broadens scope", () => {
  const data = Array.from({ length: 37 }, (_, i) =>
    material({ id: "r" + i, color: String(100 + Math.max(0, i - 20)), b: [] }));
  const opts = { data, schedule: [plan("line1", "2027-01-02")] };
  const list = read({ batch: "SO-106 F-106 Z-999" }, opts);
  assert.deepEqual(list.unmatched, ["Z-999"]);
  assert.equal(list.total, 17);
  assert.equal(list.groups.length, 15);
  assert.equal(read({ page: 1 }, opts).groups.length, 2);
  const first = read({}, opts);
  const group = first.groups.find(g => g.count === 21).id;
  const d = { group, revision: first.revision };
  assert.equal(read(d, opts).detail.rows.length, 20);
  assert.equal(read({ ...d, part: 1 }, opts).detail.rows.length, 1);
  assert.throws(() => read({ ...d, page: 1 }, opts), { status: 404 });
  assert.equal(read({ batch: "SO-1" }, opts).total, 0);
  const priority = read({}, { data: [
    material({ id: "first" }),
    material({ id: "second", name: "里布", b: [arrival("4", 100, { eta: "2027-01-06" })] }),
  ] });
  assert.equal(priority.groups[0].count, 2);
  assert.equal(priority.groups[0].name, "里布");
});

test("Version checks bind the day, demand, window, grants and matching plan segments before revealing detail", () => {
  assert.throws(() => read({}, { schedule: null }), { status: 403 });
  const list = read();
  const params = { revision: list.revision, group: list.groups[0].id };
  for (const changed of [
    read({ ...params, window: "all" }),
    read({ ...params, riskOnly: 0 }),
    read(params, { version: 2 }),
    read(params, { age: 1 }),
    read(params, { schedule: plans.map(p => ({ ...p, planVersion: 16 })) }),
    read(params, { schedule: plans.filter(p => p.id !== "line2") }),
  ]) {
    assert.equal(changed.changed, true);
    assert.equal(changed.detail, undefined);
  }
  const supplier = read({ follow: "supplier", ...focus });
  assert.equal(supplier.scopeRevision, list.scopeRevision);
  assert.throws(() => read({ ...focus, demandKey: "d".repeat(64) }), { status: 404 });
  for (const invalid of [
    { window: "month" }, { riskOnly: "false" }, { preview: "1" },
    { ...focus, window: "all" }, { shipmentGroup: "CX630" },
    { ...focus, shipmentGroup: "e".repeat(32) }, { demandKey: key },
    { focusOrder: order }, { ...focus, follow: "material" },
    { follow: "supplier", riskOnly: 0 },
    { follow: "material", shipmentGroup: "a".repeat(32) },
  ]) assert.throws(() => query(invalid), { status: 400 });
});
