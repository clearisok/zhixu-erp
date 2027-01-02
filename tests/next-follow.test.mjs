import assert from "node:assert/strict";
import { test } from "node:test";
import {
  followOrders,
  focusLink,
  followText,
  covers,
} from "../features/next-desk/model.ts";
const now = "2026-12-21";
const order = (id) => ({
  id,
  orderNo: id,
  styleNo: "同款",
  attribution: { historicalDuplicate: false },
  businessSource: true,
  quantity: 30,
});
const line = (order_id) => ({
  id: "l" + order_id,
  order_id,
  name: "棉布",
  variant: "白",
  supplier: "布行",
  supply: "自购",
  unit: "米",
  demand: "15",
  inbound: "5",
  gap: "10",
  outbound: "0",
  arrived: null,
  purchased: null,
  purchase_gap: null,
  staged: "0",
});
const cargo = {
  orders: [order("X"), order("B"), order("A")],
  lines: [line("A"), line("B"), line("X")],
  quotes: [{ id: "q", summary: { styleName: "上衣" } }],
  links: [{ orderId: "B", quoteId: "q" }],
  shipments: [
    {
      id: "1",
      invoice: "TEST123",
      departed: "2026-12-01",
      eta: "2026-12-20",
      items: [
        { line: "lA", arrived: null },
        { line: "lB", arrived: now },
      ],
    },
    {
      id: "2",
      invoice: "TEST234",
      departed: "2026-12-01",
      eta: null,
      items: [{ line: "lB", arrived: null }],
    },
  ],
};
test("partial overdue alerts only affect outstanding allocations and join by order, not style", () => {
  const [a, b, x] = followOrders(cargo, now);
  assert.deepEqual([a.order.id, b.order.id, x.order.id], ["A", "B", "X"]);
  assert.equal(a.attention.id, "1");
  assert.equal(b.attention.id, "2");
  assert.equal(b.due.length, 1);
  assert.equal(a.quote, undefined);
  assert.equal(b.quote.id, "q");
  assert.ok(!x.index.includes("test123"));
  assert.match(followText(a, now), /尚缺 10米/);
  assert.match(followText(a, now), /采购 待核/);
  assert.doesNotMatch(followText(b, now), /TEST123/);
});
test("future departure, cancelled work and missing quantities do not create actionable reminders", () => {
  const remaining = followOrders(
    {
      ...cargo,
      orders: [
        { ...order("A"), lifecycleState: "cancelled" },
        order("B"),
        order("X"),
      ],
    },
    "2026-11-29",
  );
  assert(remaining.every(row=>row.due.length === 0));
  assert.deepEqual(remaining.map(row=>row.order.id).sort(), ["B", "X"]);
  assert.equal(
    focusLink("1/2", "abc&x"),
    "/workbench?focus=1%2F2&line=abc%26x",
  );
});
test("coverage respects the database precision", () => {
  assert.equal(covers("99999999999999.9998", "99999999999999.9999"), false);
  assert.equal(covers("123.4", "123.4000"), true);
});
