import assert from "node:assert/strict";
import { test } from "node:test";
import { coverage } from "../cargo/follow-coverage.ts";
import { followFacts, materialGroupKey } from "../cargo/follow-up.ts";
import { bindTracking, materialsByTrack } from "../cargo/tracking-index.ts";
import { available, values } from "../cargo/tracking-values.ts";

const day = "2026-12-24",
  plan = "2027-01-07";
const purchase = (id, no, n) => ({ id, no, n, unit: "米", supplier: "工厂甲" });
const receipt = (id, buy, n) => ({
  id,
  no: "IN-" + id,
  buy,
  n,
  unit: "米",
  e: 50,
});
const batch = (id, n, props = {}) => ({
  id,
  n,
  day: "2026-12-18",
  unit: "米",
  status: "生效",
  review: false,
  eta: "2026-12-28",
  src: "",
  arr: "",
  ...props,
});
const logged = (id, n, arr) => batch(id, n, { arr, src: "recorded" });
function row(props = {}) {
  return {
    id: "r1",
    contract: "C-001",
    order: "o",
    style: "ST01",
    name: "斜纹布",
    color: "711 藏青",
    kind: "面料",
    brand: "演练",
    spec: "全棉",
    unit: "米",
    d: [
      {
        id: "1",
        code: "TW-90",
        way: "自购",
        n: 100,
        info: "内部备注",
        purchaseIds: ["p"],
      },
    ],
    demand: { quantity: 100, status: "confirmed" },
    ps: [purchase("p", "P01", 100)],
    i: [receipt("i", "P01", 60)],
    o: [],
    b: [],
    review: [],
    incomplete: false,
    ...props,
  };
}
const follow = (props, start = "") =>
  followFacts(row(props), day, start, false);

test("the final shipment arriving does not imply production demand was covered", () => {
  const r = row({ b: [logged("b", 60, day)] });
  const v = values(r, { trim: false, extra: false }, day);
  assert.equal(v[11], -40);
  assert.equal(v[20], "已发批次均到厂");
  const f = followFacts(r, day, "", false);
  assert.equal(f.arrived, 60);
  assert.equal(f.arrivalGap, 40);
  assert.equal(f.covered, "");
  assert.equal(f.gap, 40);
  assert.equal(f.risk, "");
  assert.equal(f.deadline, "");
  assert.equal(f.chase, true);
});

test("the arrival label distinguishes ETA backfills from dated arrivals and unverified shipments", () => {
  const label = (props) =>
    values(
      row({ b: [logged("a", 30, day), { ...logged("b", 30, day), ...props }] }),
      { trim: false, extra: false },
      day,
    )[20];
  assert.equal(label({ src: "eta" }), "含预计日补录");
  for (const props of [
    { status: "草拟" },
    { status: "" },
    { src: "" },
    { review: true },
    { unit: "码" },
    { arr: "2026-12-10" },
  ])
    assert.equal(label(props), "待核");
});

test("V5 demand changes, strict purchase threshold, actual dispatch and reservations remain independent", () => {
  const check = (n, need, b = []) =>
    follow({
      i: [receipt("i", "P01", n)],
      demand: { quantity: need, status: "confirmed" },
      b,
    });
  assert.equal(check(98.99, 100).chase, true);
  assert.equal(check(99, 100).chase, false);
  assert.equal(check(99, 100).gap, 1);
  assert.equal(check(98, 98).chase, false);
  assert.equal(check(98, 98).outstanding, 2);
  assert.equal(check(98, 100, [batch("s", 100)]).chase, false);
  assert.equal(
    check(98, 100, [batch("r", 100, { day: "2026-12-25" })]).chase,
    true,
  );
  assert.equal(check(110, 100).gap, 0);
  assert.equal(follow({ i: [] }).outstanding, 100);
  assert.equal(follow({ i: [] }).chase, true);
});

test("each purchase number receives its own receipts once and cannot offset a different purchase", () => {
  const f = follow({
    ps: [
      purchase("1", "A", 10),
      purchase("2", "A", 20),
      purchase("3", "B", 30),
      purchase("4", "C", 20),
    ],
    i: [receipt("1", "A", 10), receipt("2", "B", 33), receipt("3", "C", 15)],
  });
  assert.equal(f.gap, 42);
  assert.equal(f.outstanding, 25);
  assert.equal(f.copy.length, 2);
  assert.match(
    f.copy[0],
    /采购单 A，.*已入库 10 米，采购余量 20 米，.*需求缺口 42 米/,
  );
  assert.match(f.copy[1], /采购单 C，.*已入库 15 米，采购余量 5 米/);
  assert.doesNotMatch(f.copy[1], /需求缺口/);
  assert.doesNotMatch(f.copy.join(" "), /采购单 B/);
});

test("supplier text allowlists PO facts and cannot create executable spreadsheet cells", () => {
  const f = follow(
    { name: "纹布\t+4", color: "711\n=2", spec: "全棉\r@1\u2028-2" },
    plan,
  );
  assert.equal(f.copy.length, 1);
  assert.match(f.copy[0], /^采购单 P01/);
  assert.doesNotMatch(
    f.copy[0],
    /[\s]*[\t\r\n\u2028]|内部备注|工厂甲|2026-|ST01|C-001/,
  );
});

test("stale, unverified allocation, unit, negative, incomplete and confirmation changes never produce a supplier line", () => {
  for (const props of [
    { demand: { status: "changed", quantity: 100 } },
    { demand: { status: "review", quantity: 100, issue: "待确认" } },
    { demand: { status: "blocked", quantity: null } },
    { i: [receipt("1", "other", 10)] },
    { i: [{ ...receipt("1", "P01", 10), unit: "" }] },
    { ps: [{ ...purchase("p", "P01", 100), unit: "码" }] },
    { ps: [{ ...purchase("p", "P01", 100), supplier: "" }] },
    {
      ps: [
        purchase("p", "P01", 100),
        { ...purchase("q", "P02", 100), supplier: "乙" },
      ],
    },
    { i: [receipt("1", "P01", -10)] },
    { b: [batch("s", 50, { unit: "码" })] },
    { b: [batch("s", 50, { status: "草拟" })] },
    { o: [{ n: -20, sid: "" }] },
    { incomplete: true },
    { name: "" },
    { spec: "" },
    { unitMixed: true },
    { d: [{ way: "自购", rawWay: "" }] },
  ]) {
    const f = follow(props);
    assert.ok(f.reason);
    assert.deepEqual(f.copy, []);
    assert.equal(f.chase, false);
  }
  const stale = followFacts(row(), day, plan, true);
  assert.ok(stale.reason);
  assert.equal(stale.gap, null);
  assert.equal(stale.risk, "");
  assert.deepEqual(stale.copy, []);
});

test("factory, overseas, customer and mixed sourcing do not delegate unproven purchase obligations", () => {
  for (const way of ["客供", "厂供"])
    assert.equal(follow({ d: [{ way }] }).chase, false);
  const overseas = follow(
    { demand: { quantity: 100, status: "overseas" } },
    plan,
  );
  assert.equal(overseas.chase, false);
  assert.equal(overseas.risk, "");
  const own = row().d[0],
    factory = { way: "厂供", part: "大身" };
  assert.equal(follow({ d: [own, factory] }).chase, true);
  assert.equal(
    follow({ d: [own, { ...factory, purchaseIds: ["p"] }] }).chase,
    false,
  );
  assert.equal(
    follow({ d: [{ ...own, purchaseIds: [] }, factory] }).chase,
    false,
  );
});

test("one purchase detail joined to conflicting suppliers is withheld without changing V5 totals", () => {
  const track = { contract: "SC", style: "ST" };
  const line = {
    id: 1,
    QtyUnit: "米",
    cgmxid: 7,
    cgdh: "PO",
    cgnum: 100,
    SupplyType: "自购",
    GoodsNo: "SKU",
  };
  bindTracking({}, [
    {
      track,
      item: {
        id: "a",
        kind: "面料",
        name: "布",
        spec: "棉",
        unit: "米",
        color: "白",
        supply: "自购",
        need: 100,
        purchase: 100,
        inbound: 0,
        outbound: 0,
        batches: [],
      },
      entries: [
        { ...line, SupplierName: "甲" },
        { ...line, SupplierName: "乙" },
      ],
    },
  ]);
  const [r] = materialsByTrack.get(track);
  assert.equal(r.incomplete, false);
  assert.equal(r.ps.length, 1);
  assert.equal(r.ps[0].n, 100);
  const f = follow(r);
  assert.equal(f.supplier, "");
  assert.deepEqual(f.copy, []);
  assert.match(f.reason, /供应商/);
});

test("source detail IDs deduplicate within a contract and cannot merge unrelated contracts", () => {
  const a = { contract: "A", style: "ST" };
  const b = { contract: "B", style: "ST" };
  const supply = "自购";
  const origin = (track, id, color) => ({
    track,
    item: {
      id: String(id),
      kind: "面料",
      name: "布",
      spec: "棉",
      unit: "米",
      color,
      supply,
      need: 100,
      purchase: 100,
      inbound: 0,
      outbound: 0,
      batches: [],
    },
    entries: [
      {
        id,
        QtyUnit: "米",
        cgmxid: 7,
        cgdh: "PO-" + track.contract,
        cgnum: 100,
        SupplyType: supply,
        GoodsNo: "SKU",
        SupplierName: "甲",
      },
    ],
  });
  bindTracking({}, [
    origin(a, 1, "白"),
    origin(a, 2, "白"),
    origin(b, 1, "黑"),
  ]);
  for (const t of [a, b]) {
    const [r] = materialsByTrack.get(t);
    const f = follow(r);
    assert.equal(f.outstanding, 100);
    assert.equal(f.copy.length, 1);
    assert.ok(f.copy[0].startsWith("采购单 PO-" + t.contract));
  }
  bindTracking({}, [origin(a, 1, "白"), origin(a, 2, "黑")]);
  for (const r of materialsByTrack.get(a)) {
    const f = follow(r);
    assert.equal(f.outstanding, null);
    assert.equal(f.copy.length, 0);
  }
});

test("material grouping is color, SKU, type, spec and unit specific, with fallback per original row", () => {
  const first = materialGroupKey(row());
  const second = { contract: "C-002", style: "ST-02", color: "７１１-藏青" };
  assert.equal(materialGroupKey(row(second)), first);
  for (const props of [
    { d: [{ code: "TW-91" }] },
    { spec: "混纺" },
    { kind: "辅料" },
    { unit: "码" },
    { color: "712 藏青" },
    { applicable: "003 绿" },
    { d: [{ ...row().d[0], g: "120" }] },
  ])
    assert.notEqual(materialGroupKey(row(props)), first);
  const customerKey = (sizes) =>
    materialGroupKey(row({ d: [{ ...row().d[0], way: "客供", sizes }] }));
  assert.notEqual(customerKey("S"), customerKey("L"));
  for (const missing of [{ d: [{ code: "" }] }, { spec: "" }]) {
    assert.notEqual(
      materialGroupKey(row(missing)),
      materialGroupKey(row({ ...missing, ...second })),
    );
  }
});

test("coverage follows the first sufficient cumulative day and distinguishes scheduled risks", () => {
  const earlier = logged("early", 40, "2026-12-21");
  const later = logged("late", 60, day);
  const projected = (date, start = plan) =>
    coverage(
      row({
        b: [
          batch("last", 10, { eta: "2027-02-01" }),
          batch("next", 60, { eta: date }),
          earlier,
        ],
      }),
      day,
      start,
    );
  const f = projected("2026-12-31");
  assert.equal(f.arrived, 40);
  assert.equal(f.deadline, "2026-12-31");
  assert.equal(f.expected, f.deadline);
  assert.equal(f.covered, "");
  assert.equal(f.risk, "");
  assert.equal(f.transit, true);
  assert.equal(projected("2027-01-01").risk, "备料偏紧");
  assert.equal(projected("2027-01-08").risk, "预计晚于上线");
  assert.equal(projected("2027-01-08", "").risk, "");
  const actual = coverage(row({ b: [later, earlier] }), day, plan);
  assert.equal(actual.covered, day);
  assert.equal(actual.expected, "");
  assert.equal(actual.arrivalGap, 0);
  assert.equal(actual.transit, false);
});

test("reservations, drafts, overdue, historical imputation and unresolved freight never prove coverage", () => {
  for (const props of [
    { status: "草拟" },
    { day: "2026-12-25" },
    { day: "" },
    { eta: "2026-12-23" },
    { review: true },
    { unit: "码" },
    { src: "recorded", arr: "2026-12-01" },
    { src: "eta", day: "2026-12-01", arr: "2026-12-15", eta: "2026-12-15" },
  ]) {
    const c = coverage(row({ b: [batch("s", 100, props)] }), day, plan);
    assert.equal(c.covered, "");
    assert.equal(c.expected, "");
    assert.equal(c.arrived, 0);
  }
  const pending = coverage(
    row({
      demand: { status: "changed", quantity: 100 },
      b: [logged("s", 100, day)],
    }),
    day,
    plan,
  );
  assert.equal(pending.arrived, 100);
  assert.equal(pending.arrivalGap, null);
  assert.equal(pending.risk, "");
});

test("receipt deficit, actual dispatch and V5 available-to-ship deductions stay independent", () => {
  const r = row({
    i: [receipt("i", "P01", 90)],
    b: [batch("s", 60), batch("next", 15, { day: "2026-12-25" })],
    o: [{ id: "o", n: 10, sid: "" }],
  });
  const opt = { extra: false, trim: false };
  const before = available(r, opt, day);
  const facts = follow(r);
  assert.equal(facts.chase, true);
  assert.equal(facts.gap, 10);
  assert.equal(facts.outstanding, 10);
  assert.equal(before, 5);
  assert.equal(available(r, opt, day), before);
});
