import assert from "node:assert/strict";
import { test } from "node:test";
import { followPage, followQuery } from "../cargo/follow-page.ts";

const now = Date.parse("2026-12-24T16:00:00Z");
function material(id, n, supplier = "织造甲", unit = "米") {
  return {
    id,
    style: "ST-01-" + id,
    contract: "C-" + id,
    name: "斜纹布",
    kind: "面料",
    color: "711 藏青",
    brand: "演练",
    spec: "全棉",
    unit,
    d: [{ id, code: "TW", way: "自购" }],
    review: [],
    o: [],
    b: [],
    ps: [{ id, supplier, no: "P" + id, unit, n: 100 }],
    i: [{ id, no: "I" + id, buy: "P" + id, n, unit, e: 50 }],
    demand: { key: id, quantity: 100, status: "auto" },
  };
}
const rows = [material("01", 110), material("02", 90)];
function query(
  params = {},
  items = rows,
  { age = 0, version = 1, plans = null } = {},
) {
  return followPage(
    { capturedAt: new Date(now - age).toISOString(), day: "2026-12-24" },
    items.map((row) => ({ id: row.id, tracks: [{ items: [row] }] })),
    followQuery(new URLSearchParams({ follow: "supplier", ...params })),
    plans,
    { project: (t) => t.items, revision: () => version },
    now,
  );
}
test("cross-order shortage uses only positive comparable deficits and a single supplier's text", () => {
  const {
    groups: [g],
    revision,
  } = query();
  assert.equal(g.chase, 1);
  assert.deepEqual(g.gaps, [{ unit: "米", gap: 10 }]);
  const { detail, preview } = query({ revision, group: g.id, preview: 1 });
  assert.equal(detail.rows.length, 2);
  assert.ok(detail.rows.every((r) => !("copy" in r.facts)));
  assert.match(
    preview.text,
    /采购单 P02，.*入库 90 米，采购余量 10 米，.*需求缺口 10 米/,
  );
  assert.doesNotMatch(preview.text, /P01|织造甲/);
  assert.deepEqual(preview.excluded, [{ reason: "入库已满足", count: 1 }]);
  const mixed = [...rows, material("03", 1, "织造甲", "码")];
  assert.deepEqual(query({}, mixed).groups[0].gaps, []);
  assert.equal(query({ follow: "material" }, mixed).total, 2);
  assert.equal(
    query({ follow: "material" }, [...rows, material("04", 80, "乙")]).groups[0]
      .gaps[0].gap,
    30,
  );
});
test("match only full contracts or styles, intersect with search, then filter and page", () => {
  const result = query({
    batch: "Ｃ-０１，c-01\nst-01-02; ST-01、C-99",
    filter: "chase",
  });
  assert.deepEqual(result.unmatched, ["ST-01", "C-99"]);
  assert.equal(result.groups[0].count, 1);
  assert.deepEqual(query({ batch: "C-01 C-02", q: "P02" }).unmatched, ["C-01"]);
  const many = Array.from({ length: 33 }, (_, i) =>
    material(String(i), 99, "供应商" + i),
  );
  many.push(material("34", 98, "供应商34"));
  assert.equal(query({}, many).groups[0].name, "供应商34");
  assert.equal(query({ page: 3, filter: "gap" }, many).groups.length, 3);
  assert.equal(query({ page: 2, filter: "chase" }, many).page, 0);
});
test("the Shanghai day and inclusive freshness boundaries apply even on a previous-day snapshot", () => {
  for (const age of [3600000, -60000]) {
    const result = query({}, rows, { age });
    assert.equal(result.day, "2026-12-25");
    assert.equal(result.groups[0].chase, 1);
  }
  for (const age of [3600001, -60001]) {
    const result = query({}, rows, { age });
    assert.equal(result.stale, true);
    assert.equal(result.groups[0].check, 2);
    assert.equal(result.groups[0].chase, 0);
  }
});
test("rechecks quantities, revision, plan visibility and exact scope before serving detail or copy", () => {
  const {
    groups: [g],
    revision,
  } = query();
  const params = { group: g.id, revision, preview: 1 };
  for (const result of [
    query(params, [rows[0], material("02", 91)]),
    query(params, rows, { version: 2 }),
    query(params, rows, { plans: [] }),
    query({ ...params, batch: "C-02" }),
    query(params, rows, { age: 1 }),
  ]) {
    assert.ok(result.changed);
    assert.equal(result.detail, undefined);
    assert.equal(result.preview, undefined);
  }
  assert.throws(() => query({ ...params, group: "a".repeat(64) }), {
    status: 404,
  });
});
test("rejects invalid pagination, long lists and preview outside a versioned supplier group", () => {
  for (const p of [
    { page: -1 },
    { part: 0 },
    { page: "1.1" },
    { batch: "A ".repeat(101) },
    { batch: "A".repeat(101) },
    { batch: "A\0B" },
    { group: "a".repeat(64) },
    { filter: "send" },
    { follow: "material", preview: 1 },
    { preview: 1 },
  ])
    assert.throws(() => query(p), { status: 400 });
});
