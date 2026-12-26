import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deskLinks,
  purchases,
  sourceOf,
  similarDemands,
  manualLinePath,
  followPath,
  totalQty,
  margin,
  trialBasis,
  adoptedCnyPrice,
  moveQueue,
  spacePath,
} from "../features/next-desk/flow-model.ts";
const base = {
  id: "1",
  supply: "自购",
  name: "拉链",
  variant: "黑",
  supplier: "甲",
  unit: "条",
  demand: "100.0001",
  purchased: null,
  purchase_gap: null,
  inbound: "100",
};
test("consolidation keeps unknown values and does not offset shortages across orders", () => {
  const [g] = purchases([
    base,
    { ...base, id: "2", purchased: "80.0000", purchase_gap: "20.0001" },
    { ...base, id: "3", purchased: "125", purchase_gap: "-24.9999" },
  ]);
  assert.equal(g.unknown, 1);
  assert.equal(g.demand, "300.0003");
  assert.equal(g.purchased, "205");
  assert.equal(g.shortage, "20.0001");
  assert.equal(purchases([base])[0].purchased, null);
  assert.equal(totalQty(["99999999999999.9999", "0.0001"]), "100000000000000");
});
test("separate unit, specification, supplier, unspecified variants and exclude customer/factory supply", () => {
  const other = [
    { supplier: "乙" },
    { unit: "米" },
    { variant: "白" },
    { variant: "" },
    { variant: "" },
    { supply: "厂供" },
    { supply: "客供" },
  ];
  assert.equal(
    purchases([
      base,
      ...other.map((l, i) => ({ ...base, ...l, id: String(i + 2) })),
    ]).length,
    6,
  );
});
test("drag cannot cross fixed or executed rows", () => {
  const ids = ["a", "b", "c"];
  assert.equal(moveQueue(ids, 0, 2, [false, true, false]), null);
  assert.deepEqual(moveQueue(ids, 2, 0, [false, false, false]), [
    "c",
    "a",
    "b",
  ]);
  assert.deepEqual(ids, ["a", "b", "c"]);
});
test("null cost never produces profit, zero revenue has no margin", () => {
  assert.deepEqual(margin(100, null), { profit: null, rate: null });
  assert.deepEqual(margin(0, 40), { profit: -40, rate: null });
  assert.deepEqual(margin(100, 115), { profit: -15, rate: -15 });
  assert.equal(
    spacePath("buy", "a & b", "ignored"),
    "/workbench?space=buy&focus=a+%26+b",
  );
});

test("desk links keep the selected contract across workbench and ledgers, without stale details", () => {
  const links = (path, query, orders = true) =>
    deskLinks(path, new URLSearchParams(query), orders);
  assert.deepEqual(
    links(
      "/workbench",
      "space=pricing&quote=q&focus=a+%26+b&source=gps&gpsItem=old&gpsAllocation=old",
    ),
    {
      activeSpace: "pricing",
      follow: "/workbench?focus=a+%26+b&source=gps",
      workflow: "/workbench?space=orders&focus=a+%26+b&source=gps",
      materials: "/materials?order=a+%26+b&source=gps",
      transit: "/transit?order=a+%26+b&source=gps",
    },
  );
  for (const page of ["/materials", "/transit"]) {
    const scope = links(
      page,
      "order=222&focus=670&batch=old&filter=late&space=buy",
    );
    assert.equal(scope.activeSpace, undefined);
    assert.equal(
      scope.workflow,
      "/workbench?space=orders&focus=222&source=manual",
    );
    assert.equal(scope.materials, "/materials?order=222&source=manual");
    assert.equal(scope.transit, "/transit?order=222&source=manual");
  }
  const all = links("/workbench", "");
  assert.equal(all.materials, "/materials");
  assert.equal(all.transit, "/transit");
  assert.deepEqual(links("/workbench", "space=unknown&order=222"), all);
  assert.deepEqual(
    links("/quote-center", "focus=222&order=222&source=gps"),
    all,
  );
  assert.equal(
    links("/workbench", "focus=222&source=gps", false).workflow,
    "/workbench?space=pricing",
  );
});

test("direct transit navigation carries the explicit contract only, independent of the manual journal", () => {
  for (const [page, scope] of [
    ["/workbench", "space=ship&focus=a+%26+b&order=wrong&source=manual"],
    ["/materials", "order=a+%26+b&focus=wrong&line=old"],
  ]) {
    const params = new URLSearchParams(scope + "&filter=late&q=old");
    const links = deskLinks(page, params, true, true);
    assert.equal(links.transit, "/transit?order=a+%26+b");
    assert.equal(links.materials, "/materials?order=a+%26+b&source=manual");
    assert.equal(links.follow, "/workbench?focus=a+%26+b&source=manual");
    assert.equal(deskLinks(page, params, false, true).transit, "/transit");
  }
  const all = new URLSearchParams("space=ship&source=manual&batch=old");
  assert.equal(deskLinks("/workbench", all, true, true).transit, "/transit");
  assert.equal(deskLinks("/workbench", all, true).transit, "/transit?source=manual");
});

test("stage navigation only carries the chosen order and explicit source", () => {
  const query = new URLSearchParams(
    "focus=670&source=manual&line=old&batch=stale&gpsRisk=late",
  );
  assert.equal(
    spacePath("buy", "222", "", sourceOf(query)),
    "/workbench?space=buy&focus=222&source=manual",
  );
  assert.equal(
    spacePath("buy", "", "", sourceOf(query)),
    "/workbench?space=buy&source=manual",
  );
  assert.equal(followPath("", ""), "/workbench");
  assert.equal(
    followPath("a & b", "gps"),
    "/workbench?focus=a+%26+b&source=gps",
  );
  assert.equal(sourceOf(new URLSearchParams("source=other")), "");
  assert.equal(sourceOf(new URLSearchParams("batch=b")), "manual");
  assert.equal(
    manualLinePath("a", "x&y"),
    "/materials?order=a&source=manual&line=x%26y",
  );
});

test("advisory duplicate comparison respects exact quantities and independent demand identity", () => {
  const row = { ...base, order_id: "one", demand: "120.0000" };
  const form = { ...base, name: " 拉链 ", order: "one", demand: "120" };
  assert.deepEqual(similarDemands([row], form), [row]);
  for (const k of [
    "name",
    "variant",
    "unit",
    "supply",
    "supplier",
    "order",
    "demand",
  ]) {
    assert.deepEqual(
      similarDemands([row], {
        ...form,
        [k]: k === "demand" ? "120.0001" : "other",
      }),
      [],
    );
  }
  const large = { ...row, demand: "99999999999999.0001" };
  assert.equal(
    similarDemands([large], { ...form, demand: "99999999999999.0002" }).length,
    0,
  );
  for (const demand of ["", "0", "0.0000", "12.00001", "1.2e2", "NaN"]) {
    assert.deepEqual(similarDemands([row], { ...form, demand }), []);
  }
});

test("quote trial distinguishes missing, zero and edits without rounding unit cost", () => {
  assert.deepEqual(trialBasis(0, "30.0"), {
    input: "0",
    source: "客户确认价",
    sale: 0,
  });
  assert.deepEqual(trialBasis(null, "30.0"), {
    input: "30.0",
    source: "基础报价",
    sale: 30,
  });
  assert.equal(trialBasis(undefined, "—").sale, null);
  assert.equal(trialBasis(29, "30.0", "29").source, "模拟价");
  for (const value of ["", " ", "NaN", "-2"])
    assert.equal(trialBasis(29, "30.0", value).sale, null);
  for (const [edit, expected] of [
    [undefined, "-104.20"],
    ["32", "195.80"],
  ]) {
    const { sale } = trialBasis(29, "30.0", edit);
    assert.equal((margin(sale, 30.042).profit * 100).toFixed(2), expected);
  }
});
test("only disclosed CNY values enter an order estimate, with zero distinct from missing", () => {
  assert.equal(adoptedCnyPrice("0", "CNY"), 0);
  assert.equal(adoptedCnyPrice("29.018", "CNY"), 29.018);
  for (const value of [null, undefined, "", " ", "NaN", "Infinity"])
    assert.equal(adoptedCnyPrice(value, "CNY"), null);
  for (const currency of [null, "USD", ""])
    assert.equal(adoptedCnyPrice(29, currency), null);
});
