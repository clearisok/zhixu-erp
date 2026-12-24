import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decision,
  demandView,
  unitSuggestions,
} from "../cargo/demand-model.ts";
import { materialsByTrack } from "../cargo/tracking-index.ts";
import { values, ways } from "../cargo/tracking-values.ts";

const at = "2026-01-01 08:30:11";
const invalid = { code: "invalid_demand_selection" };
const select = (...ids) => ({ kind: "lines", ids });
function line(id, n, extra = {}) {
  return {
    id,
    n,
    code: "SKU",
    date: at.slice(0, 10),
    createdAt: at,
    way: "自购",
    requestUnit: "千克",
    part: "",
    info: "",
    w: "160",
    g: "200",
    ...extra,
  };
}
function fabric(d, extra = {}) {
  return {
    id: d[0].id,
    contract: "TEST",
    style: "STYLE-1",
    brand: "B",
    kind: "面料",
    name: "演练布",
    spec: "棉",
    color: "700棕",
    unit: "千克",
    applicable: "",
    supplier: "",
    d,
    ps: [],
    i: [],
    o: [],
    b: [],
    review: [],
    incomplete: false,
    unverified: false,
    ...extra,
  };
}
function feed(...rows) {
  const track = { sourceId: "source" };
  materialsByTrack.set(track, rows);
  return track;
}
function get(track, records = [], rules = []) {
  return demandView(records, rules).items(track, "order")[0];
}
function save(b, selection) {
  const { key, orderId, version } = b.row;
  return { key, orderId, version: version + 1, value: decision(b, selection) };
}
function numbers(track, records) {
  const [projected] = demandView(records, []).project(track, "order");
  return values(projected, { trim: false, extra: false }, "2026-01-02");
}

test("Factory main fabric takes precedence, strips alone never replace a self purchase", () => {
  const own = line("1", 100),
    strip = line("2", 4, { way: "厂供", part: "捆条" });
  const body = line("3", 92, { way: "厂供", part: "大身", info: "已含条料" });
  const row = (...d) => get(feed(fabric(d))).row;
  assert.equal(row(own, strip).quantity, 100);
  assert.equal(row(strip).quantity, null);
  assert.equal(row(own, strip, body).quantity, 92);
  const newer = { ...body, id: "4", n: 95, createdAt: "2026-01-01 11:05:01" };
  const ambiguous = row(own, newer, body, strip);
  assert.equal(ambiguous.status, "review");
  assert.deepEqual(ambiguous.recommended, select("4"));
  const overseas = feed(fabric([strip], { kind: "辅料" }));
  assert.equal(get(overseas).row.status, "overseas");
  assert.throws(() => decision(get(overseas), select("2")), invalid);
  assert.equal(
    ways(demandView([], []).project(overseas, "order")[0]),
    "海外采购",
  );
});

test("An ambiguous factory line can be selected without merging another SKU or style", () => {
  const own = fabric([line("1", 100)]),
    other = line("2", 85, { way: "厂供", part: "前幅", info: "待确认" });
  const factory = fabric([other], { color: "７００-棕", unverified: true });
  const track = feed(
    own,
    factory,
    fabric([{ ...other, id: "3", code: "SKU2" }]),
    fabric([other], { style: "STYLE-1-1" }),
  );
  const all = demandView([], []).items(track, "order");
  assert.equal(all.length, 3);
  const first = all[0];
  assert.equal(first.row.status, "review");
  assert.equal(first.row.choices.length, 2);
  const record = save(first, select("2"));
  assert.equal(get(track, [record]).row.quantity, 85);
  assert.equal(get(track, [record]).row.status, "confirmed");
  assert.equal(get(track).row.status, "review");
  assert.equal(
    demandView([record], []).items(track, "order2")[0].row.status,
    "review",
  );
  for (const sel of [
    select("3"),
    select("2", "2"),
    select(),
    { kind: "purchase" },
  ])
    assert.throws(() => decision(first, sel), invalid);
});

test("A revision can follow purchase quantity once, with a signed balance and reversible confirmation", () => {
  const d = [
    line("1", 100, { purchaseIds: ["p"] }),
    line("2", 90, { createdAt: "2026-01-02 08:30:11", info: "修订" }),
  ];
  const source = (n) =>
    feed(
      fabric(d, {
        ps: [{ id: "p", n, no: "P", unit: "千克" }],
        i: [{ id: "i", n: 70 }],
      }),
    );
  const t = source(80),
    b = get(t);
  assert.equal(b.row.status, "review");
  assert.equal(numbers(t, [])[11], null);
  const record = save(b, { kind: "purchase" });
  assert.deepEqual(numbers(t, [record]).slice(7, 12), [80, 80, 80, 70, -10]);
  const changed = get(source(79), [record]);
  assert.equal(changed.row.status, "changed");
  assert.equal(changed.row.quantity, 80);
  assert.equal(numbers(source(79), [record])[11], null);
  const undo = save(changed, { kind: "undo" });
  assert.equal(undo.value, null);
  assert.equal(get(t, [undo]).row.status, "review");
  assert.equal(get(t, [undo]).row.version, 2);
});

test("New receipts leave a selected line intact, a new demand preserves the last confirmation for review", () => {
  const d = [line("1", 100), line("2", 100)];
  const record = save(get(feed(fabric(d))), select("1"));
  const arrival = feed(fabric(d, { i: [{ id: "i", n: 101 }] }));
  assert.equal(get(arrival, [record]).row.status, "confirmed");
  assert.equal(numbers(arrival, [record])[11], 1);
  const later = feed(fabric([...d, line("3", 5, { info: "补料" })]));
  const changed = get(later, [record]);
  assert.equal(changed.row.status, "changed");
  assert.equal(changed.row.quantity, 100);
  assert.equal(changed.row.choices.length, 3);
  assert.equal(numbers(later, [record])[11], null);
  assert.equal(decision(changed, select("1", "3")).quantity, 105);
});

test("An explicit addition cannot settle a duplicate pair that predates it", () => {
  const original = line("1", 100);
  const extra = line("3", 5, {
    info: "追加",
    createdAt: "2026-01-03 09:00:00",
  });
  const clear = get(feed(fabric([original, extra])));
  assert.equal(clear.row.status, "auto");
  assert.equal(clear.row.quantity, 105);
  const duplicate = line("2", 100, { createdAt: "2026-01-02 09:00:00" });
  const t = feed(fabric([extra, original, duplicate]));
  const unresolved = get(t);
  assert.equal(unresolved.row.status, "review");
  assert.deepEqual(unresolved.row.recommended, select("2", "3"));
  assert.equal(numbers(t, [])[11], null);
  assert.equal(decision(unresolved, select("2", "3")).quantity, 105);
});

test("Equal allocations for disjoint colors or sizes remain additive, overlapping or unclear scopes require review", () => {
  function allocation(first, second) {
    const d = [
      line("1", 40, { ...first, purchaseIds: ["p"] }),
      line("2", 40, { ...second, createdAt: "2026-01-02 11:00:00" }),
    ];
    return get(feed(fabric(d))).row;
  }
  for (const [first, second] of [
    [{ styleColor: "７００-棕，800黑" }, { styleColor: "111蓝" }],
    [{ sizes: "S,M" }, { sizes: "L、XL" }],
  ]) {
    const row = allocation(first, second);
    assert.equal(row.status, "auto");
    assert.equal(row.quantity, 80);
  }
  assert.equal(
    allocation({ styleColor: "700棕" }, { styleColor: "７００-棕" }).status,
    "review",
  );
  assert.equal(allocation({ sizes: "S,M" }, { sizes: "M,L" }).status, "review");
  assert.equal(allocation({ sizes: "XXL" }, { sizes: "2XL" }).status, "review");
  assert.equal(allocation({ sizes: "S-XL" }, { sizes: "M" }).status, "review");
});

test("Only the same factory version, part and fabric link across colors, never the quantity", () => {
  const body = line("1", 100, { way: "厂供", part: "大身" });
  function option(color, changes = {}, material = {}) {
    const t = feed(fabric([{ ...body, ...changes }], { color, ...material }));
    return get(t).row.choices[0];
  }
  const pivot = option("700棕"),
    peer = option("111蓝", { id: "2", n: 55 });
  assert.ok(pivot.link);
  assert.equal(peer.link, pivot.link);
  assert.equal(peer.amount, 55);
  const sameColor = option("700棕", { styleColor: "７００-棕" }).link;
  assert.equal(option("111蓝", { styleColor: "111蓝" }).link, sameColor);
  assert.notEqual(
    option("111蓝", { styleColor: "111蓝,700棕" }).link,
    sameColor,
  );
  for (const change of [
    { part: "袖子" },
    { code: "SKU2" },
    { info: "改版" },
    { createdAt: "2026-01-01 08:31:00" },
    { w: "150" },
  ])
    assert.notEqual(option("111蓝", change).link, pivot.link);
  assert.notEqual(option("111蓝", {}, { contract: "OTHER" }).link, pivot.link);
  assert.equal(option("通用").link, "");
  assert.equal(option("111蓝", { createdAt: "2026-01-01" }).link, "");
  assert.equal(option("111蓝", { way: "自购" }).link, "");
});

test("A conversion requires the exact material and direction and a changed rate invalidates the previous basis", () => {
  const t = feed(
    fabric([line("1", 500, { requestUnit: "克" })], {
      unverified: true,
      unitStatus: "conflict",
    }),
  );
  const [candidate] = unitSuggestions([t], []);
  assert.equal(candidate.factor, null);
  const reference = feed(
    fabric([line("1", 500, { requestUnit: "", purchaseUnit: "克" })]),
  );
  assert.deepEqual(unitSuggestions([reference, t], []), [candidate]);
  assert.equal(get(t).row.issue, "单位不统一");
  assert.throws(() => decision(get(t), select("1")), invalid);
  const rule = { ...candidate, factor: 0.001 };
  for (const other of [
    { name: "其他" },
    { kind: "辅料" },
    { from: "千克", to: "克" },
  ])
    assert.equal(get(t, [], [{ ...rule, ...other }]).row.status, "blocked");
  const converted = get(t, [], [rule]);
  assert.equal(converted.row.quantity, 0.5);
  assert.equal(converted.row.status, "auto");
  const record = save(converted, select("1"));
  const changed = get(t, [record], [{ ...rule, factor: 0.002 }]);
  assert.equal(changed.row.status, "changed");
  assert.equal(changed.row.quantity, 0.5);
});

test("Missing and mixed units, shipment discrepancies and incompatible purchases cannot generate a balance or confirmation", () => {
  const own = line("1", 20);
  const missing = feed(
    fabric([{ ...own, requestUnit: "" }], { unit: "", unitStatus: "missing" }),
  );
  assert.equal(get(missing).row.issue, "缺少单位");
  for (const extra of [{ unitMixed: true }, { unitStatus: "shipment" }]) {
    const t = feed(fabric([own], extra));
    assert.equal(get(t).row.issue, "单位不统一");
    assert.equal(numbers(t, [])[11], null);
    assert.throws(() => decision(get(t), select("1")), invalid);
  }
  const other = feed(fabric([own], { ps: [{ id: "p", unit: "箱", n: 10 }] }));
  assert.equal(get(other).row.purchase, null);
  assert.equal(numbers(other, [])[9], null);
  assert.throws(() => decision(get(other), { kind: "purchase" }), invalid);
  const shipping = feed(
    fabric([own], {
      unitStatus: "shipment",
      i: [{ id: "r", n: 20 }],
      b: [
        { id: "b", n: 200, unit: "米", day: "2026-01-01", arr: "2026-01-02" },
      ],
    }),
  );
  assert.equal(numbers(shipping, [])[18], null);
  assert.equal(numbers(shipping, [])[20], "待核");
});

test("Joined rows retain the original receipts without summing unlike units or an ambiguous receipt twice", () => {
  const first = fabric([line("1", 3)], { i: [{ id: "r1", n: 3 }] });
  const mixed = feed(
    first,
    fabric([line("2", 12, { requestUnit: "米" })], {
      i: [{ id: "r2", n: 10 }],
      unit: "米",
    }),
  );
  const conflict = get(mixed);
  assert.equal(conflict.row.issue, "单位不统一");
  assert.equal(conflict.material.i.length, 2);
  assert.equal(conflict.row.received, null);
  assert.equal(numbers(mixed, [])[10], null);
  const repeated = get(
    feed(first, fabric([line("2", 4)], { i: [{ id: "r1", n: 3 }] })),
  );
  assert.equal(repeated.row.issue, "单据待核");
  assert.equal(repeated.row.received, null);
  assert.throws(() => decision(repeated, select("2")), invalid);
});

test("Duplicate customer suborders require review and remain separate across size and unrelated specifications", () => {
  const child = (id, spec, sizes = "L") =>
    fabric([line(id, 100, { way: "客供", sizes })], {
      kind: "辅料",
      style: "101-N/102-N",
      color: "通用",
      spec,
    });
  const t = feed(
    child("1", "101-N"),
    child("2", "102-N"),
    child("3", "102-N", "S"),
    child("4", "103-N"),
  );
  const all = demandView([], []).items(t, "order");
  assert.equal(all.length, 3);
  assert.equal(all[0].row.status, "review");
  assert.equal(all[0].row.choices.length, 2);
  assert.equal(decision(all[0], select("2")).quantity, 100);
  assert.equal(numbers(t, [])[11], null);
});
