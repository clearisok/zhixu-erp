import test from "node:test";
import assert from "node:assert/strict";
import {
  compareJournal,
  consumption,
  exposure,
} from "../features/next-desk/reconciliation.ts";
import { projectMaterialProgress } from "../features/ainuoke-material-progress/projection.ts";
const order = {
  salesContractNo: "SYN-1",
  insideOrderNo: "IN-1",
  styleNo: "SYN",
};
const now = "2026-12-21";
const ledger = () => ({
  contract: order.salesContractNo,
  orderId: "one",
  orderVersion: 1,
  today: now,
  lines: [
    {
      id: "a",
      order_id: "one",
      name: "主布",
      variant: "蓝",
      unit: "米",
      supplier: "甲",
      supply: "自购",
      demand: "100.0000",
    },
  ],
  documents: [
    {
      line: "a",
      kind: "purchase",
      reference: "PO-1",
      amount: "80.0001",
      happened: now,
    },
  ],
  shipments: [],
});
function source(shared = false) {
  const page = (reportId, values, queryContext) => ({
    schemaVersion: "ainuoke-direct-read.v2",
    reportId,
    fetchedAt: now + "T00:00:00Z",
    page: 1,
    pageSize: 50,
    total: values.length,
    queryContext,
    snapshotHash: "synthetic",
    rows: values.map((v, i) => ({
      sourceRowIdentity: reportId + ":sha256:" + String(i).padStart(64, "0"),
      values: v,
    })),
  });
  const raw = {
    id: 5001,
    ExpContractNo: "SYN-1",
    insideorderno: "IN-1",
    styleno: "SYN",
    lx: "面料",
    SupplyType: "自购",
    CnName: "主布",
    CnColor: "蓝",
    StyleColor: "蓝",
    StyleNum: 100,
    TotalNum: 100,
    GoodsNo: "FABRIC",
    SupplierName: "甲",
    cgid: 1,
    cgmxid: 200,
    cgdh: "PO-1",
    cgnum: 90,
    rkid: 81,
    rkmxid: 10,
    rkdh: "IN-1",
    rknum: 50,
  };
  const rows = [raw, { ...raw, rkmxid: 11, rknum: 40 }];
  if (shared) rows.push({ ...raw, id: 5002 });
  const progress = projectMaterialProgress(order, [
    page("6087051", rows, { salesContractNo: "SYN-1" }),
    page(
      "6086405",
      [
        {
          id: 200,
          PurContractID: 1,
          PurContractNo: "PO-1",
          OrderNum: 90,
          QtyUnit: "米",
        },
      ],
      { insideOrderNo: "IN-1" },
    ),
  ]);
  assert.equal(progress.sourceStatus, "ready");
  return {
    salesOrderId: "one",
    orderVersion: 1,
    provenance: "synthetic",
    progress,
  };
}

test("6087051 repeated purchase references stay one document, two receipts stay separate and demand unit stays unknown", () => {
  const original = source(),
    before = structuredClone(original);
  const result = compareJournal(ledger(), original);
  assert.equal(result.current, true);
  assert.equal(
    result.comparisons.filter((r) => r.item.flow === "inbound").length,
    2,
  );
  const po = result.comparisons.filter((r) => r.item.flow === "purchase");
  assert.equal(po.length, 1);
  assert.equal(po[0].item.quantity, 90);
  assert.equal(po[0].delta, "-9.9999", JSON.stringify(po));
  assert.equal(po[0].candidate.amount, "80.0001");
  assert.match(po[0].reason, /未合并/);
  assert.equal(result.source.progress.rows[0].unit, null);
  assert.deepEqual(original, before);
  assert.deepEqual(compareJournal(ledger(), original), result);
});

test("shared detail, ambiguous manual allocations, conflicting units and supplier are never offset", () => {
  const shared = compareJournal(ledger(), source(true));
  assert.equal(shared.source.progress.rows.length, 2);
  const rows = shared.comparisons.filter((r) => r.item.flow === "purchase");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].delta, null);
  assert.match(rows[0].reason, /分配/);
  for (const change of [
    { unit: "千克" },
    { supplier: "乙" },
    { variant: "黑" },
    { supply: "客供" },
    { supply: "厂供" },
  ]) {
    const l = ledger();
    Object.assign(l.lines[0], change);
    const po = compareJournal(l, source()).comparisons.find(
      (r) => r.item.flow === "purchase",
    );
    assert.equal(po.delta, null);
    assert.match(po.reason, /单位|待核/);
  }
  const l = ledger();
  l.lines.push({ ...l.lines[0], id: "b" });
  l.documents.push({ ...l.documents[0], line: "b" });
  const result = compareJournal(l, source());
  assert.equal(result.manualOnly.length, 2);
  assert.equal(result.comparisons[0].candidate, null);
});

test("wrong order, stale version and contract mismatch never project another order's evidence", () => {
  const view = source();
  for (const extra of [
    { orderId: "two" },
    { orderVersion: 2 },
    { contract: "OTHER" },
    { contract: null },
  ]) {
    const result = compareJournal({ ...ledger(), ...extra }, view);
    assert.equal(result.source, undefined);
    assert.equal(result.comparisons.length, 0);
    assert.equal(result.manualOnly.length, 1);
  }
  assert.equal(compareJournal(ledger()).current, false);
  for (const status of [
    "stale",
    "source_failed",
    "identity_mismatch",
    "incomplete",
    "not_connected",
  ]) {
    const stale = compareJournal(ledger(), {
      ...view,
      progress: { ...view.progress, sourceStatus: status },
    });
    assert.equal(stale.current, false);
    assert.ok(stale.comparisons.every((r) => r.delta === null));
    assert.equal(
      stale.comparisons.length,
      ["stale", "source_failed"].includes(status) ? 3 : 0,
    );
  }
  assert.equal(
    compareJournal({ ...ledger(), restricted: true }, view).current,
    false,
  );
});

test("100 dispatched, 60 arrived, 40 pending. ETA is compared to earliest live assignment and never changes it", () => {
  const l = ledger();
  l.lines.push(
    { ...l.lines[0], id: "b", supply: "厂供" },
    { ...l.lines[0], id: "c", supply: "客供" },
  );
  l.shipments = [
    {
      departed: "2026-12-18",
      invoice: "S-1",
      items: [{ line: "a", amount: "60", arrived: now }],
    },
    {
      departed: "2026-12-19",
      invoice: "S-2",
      eta: "2026-12-25",
      items: [{ line: "a", amount: "40", arrived: null }],
    },
    {
      departed: "2026-12-29",
      invoice: "S-3",
      eta: "2026-12-31",
      items: [{ line: "a", amount: "2", arrived: null }],
    },
  ];
  const plan = {
    order: { id: "one" },
    assignments: [
      { status: "cancelled", plannedStartDate: "2026-12-15" },
      { status: "planned", plannedStartDate: "2027-01-20" },
      { status: "planned", plannedStartDate: "2026-12-23" },
    ],
  };
  const before = structuredClone(plan);
  const r = exposure(l, plan);
  assert.equal(r.start, "2026-12-23");
  assert.equal(r.rows[0].pending, "40");
  assert.equal(r.rows[0].risk.received, "60");
  assert.equal(r.rows[0].risk.rank, 0);
  assert.equal(r.rows[1].risk, undefined);
  assert.equal(r.rows[2].risk.rank, 1);
  for (const [candidate, canSchedule, reason] of [
    [plan, false, "无排单查看权限"],
    [undefined, true, "排单读取失败"],
    [{ ...plan, order: { id: "other" } }, true, "排单读取失败"],
    [{ ...plan, assignments: [plan.assignments[0]] }, true, "暂无在排窗口"],
  ]) {
    const report = exposure(l, candidate, canSchedule);
    assert.equal(report.start, null);
    assert.equal(report.planStatus, reason);
    const { risk, pending } = report.rows[0];
    assert.equal(risk.rank, 1);
    assert.equal(risk.reason, reason);
    assert.equal(risk.received, "60");
    assert.equal(pending, "40");
    assert.equal(risk.deadline, null);
    assert.equal(report.rows[1].risk, undefined);
    assert.equal(report.rows[2].risk.reason, r.rows[2].risk.reason);
  }
  assert.deepEqual(plan, before);
  plan.assignments[2].plannedStartDate = "2027-01-10";
  assert.equal(exposure(l, plan).rows[0].risk.rank, 3);
  l.shipments[1].eta = "2026-12-20";
  assert.equal(exposure(l, plan).rows[0].risk.rank, 1);
  assert.match(exposure(l, plan).rows[0].risk.unverified[0].reason, /逾期/);
  assert.equal(exposure(l, { ...plan, order: { id: "two" } }).start, null);
});

function adopted() {
  const deal = {
    quoteId: "q",
    quoteVersion: 5,
    revisionId: "r",
    colors: [
      { id: "blue", quantity: "4000" },
      { id: "green", quantity: "5000" },
    ],
    lines: [
      { colorId: "blue", quantity: "4000", priceVersionId: "A" },
      { colorId: "green", quantity: "5000", priceVersionId: "A" },
    ],
  };
  const priceVersions = ["A", "B"].map((id, i) => ({
    id,
    name: id,
    quantity: 9000,
    fabrics: [],
    trims: [{ name: "拉链", usage: i + 1, unit: "条", lossRate: 5 }],
  }));
  return [
    { canEstimate: true, quantity: 9000, deal },
    {
      expectedVersion: 5,
      quote: {
        id: "q",
        quoteCode: "Q",
        revisions: [{ revisionId: "r", priceVersions }],
      },
    },
  ];
}
test("two 9000-piece alternatives use only adopted 4000 + 5000, including plan-specific waste", () => {
  const [l, q] = adopted();
  assert.equal(consumption(l, q).pieces, 9000);
  assert.deepEqual(
    consumption(l, q).rows.map((v) => v.amount),
    ["4200", "5250"],
  );
  l.deal.lines[1].priceVersionId = "B";
  assert.deepEqual(
    consumption(l, q).rows.map((v) => v.amount),
    ["4200", "10500"],
  );
  q.quote.revisions[0].priceVersions[0].trims[0].usage = null;
  assert.equal(consumption(l, q).rows[0].amount, null);
});
test("stale quote, missing authorization or ambiguous adoption never generates a partial requirement", () => {
  for (const mutate of [
    (l) => (l.canEstimate = false),
    (l) => (l.quantity = 100),
    (l) => (l.deal.colors[0].ambiguous = true),
    (l) => (l.deal.lines[1].colorId = "blue"),
    (l) => (l.deal.lines[1].priceVersionId = "missing"),
    (l) => (l.deal.quoteVersion = 4),
    (l) => (l.deal.lines[0].quantity = "5000"),
    (l) => (l.deal.revisionId = "other"),
    (l) => (l.deal = null),
  ]) {
    const [l, q] = adopted();
    mutate(l);
    assert.equal(consumption(l, q).rows.length, 0);
  }
});

test("demand comparison requires separate unit evidence and a unique document candidate in both directions", () => {
  const l = ledger(),
    view = source();
  const row = view.progress.rows[0];
  assert.equal(compareJournal(l, view).demands[0].delta, null);
  row.unit = "米";
  row.unitStatus = "known";
  row.demand.requiredQuantity = 97.5;
  assert.equal(compareJournal(l, view).demands[0].delta, "2.5");
  const another = structuredClone(row);
  another.demand.id = "second";
  another.purchases[0].relation.sourceDetailId = "2002";
  another.purchases[0].purchaseOrderNo = "PO-2";
  view.progress.rows.push(another);
  l.documents.push({ ...l.documents[0], reference: "PO-2" });
  assert.deepEqual(
    compareJournal(l, view).demands.map((d) => d.delta),
    [null, null],
  );
});

test("expired confirmations and factory responsibility keep document evidence but block comparisons", () => {
  for (const override of [
    { confirmationStatus: "stale" },
    { procurementResponsibility: "factory_confirmed" },
  ]) {
    const view = source();
    Object.assign(view.progress.rows[0], override);
    const { comparisons, demands } = compareJournal(ledger(), view);
    const purchase = comparisons.find((c) => c.item.flow === "purchase");
    assert.equal(purchase.item.quantity, 90);
    assert.equal(purchase.delta, null);
    assert.equal(demands[0].delta, null);
    assert.match(purchase.reason, /已过期|工厂自采/);
  }
});
