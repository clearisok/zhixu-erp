import assert from "node:assert/strict";
import test from "node:test";
import { dualFixture } from "./fixtures/cost-dual.mjs";
import { byFactory, calculate, warnings } from "../server/cost/model.ts";
import {
  compareCosts,
  demandUsage,
  validRate,
} from "../server/cost/summary.ts";
import { Ledger } from "../tools/cost/ledger.ts";

test("cost • independent weighted scopes, clear on effective status even for short shipment", () => {
  const c = calculate(dualFixture());
  const { purchase, comparable, issue, active } = compareCosts(c, "7");
  assert.deepEqual(
    [
      byFactory(c).length,
      purchase.quantity,
      comparable.quantity,
      active.quantity,
      issue.quantity,
    ],
    [3, 40, 30, 36, 29],
  );
  assert.equal(issue.amount.fabric, 56);
  assert.equal(issue.amount.trim, 14);
  assert.equal(issue.amount.own, 70);
  assert.equal(issue.amount.customer, 7);
  assert.equal(issue.amount.freight, 2.469146);
  assert.equal(issue.amount.department, 2.469134);
  assert.equal(issue.amount.usd, 27.7);
  assert.equal(issue.amount.labor, 193.9);
  assert.equal(issue.amount.total, 266.369146);
  assert.equal(issue.amount.reference, 273.369146);
  assert.equal(comparable.amount.usd, 29);
  assert.equal(comparable.amount.total, 305.469146);
  assert.equal(purchase.amount.usd, 53);
  assert.equal(purchase.amount.total, 575.938292);
  assert.equal(comparable.usage.quantity, 20);
  assert.equal(issue.usage.quantity, 14);
  assert.equal(c[0].detail.issues[0].domestic, true);
  assert.equal(c[0].detail.issues[0].regularCents, 2400);
  assert.equal(c[0].detail.demands.filter((x) => x.reminder).length, 1);
  assert.equal(
    warnings(c[0]).some((x) => x.label === "未出完"),
    false,
  );
  assert.equal(demandUsage(c[0], c[0].detail.demands[0]).issue.perPiece, 0.875);
  assert.equal(compareCosts([c[2], c[3]], "7").issue, null);
  assert.equal(compareCosts(c, "").purchase.amount.total, null);
  assert.equal(compareCosts(c, "").purchase.amount.usd, 53);
});
test("cost • missing freight and unresolved work are explicit, legitimate zeros stay numeric", () => {
  const e = dualFixture();
  delete e.freight[0].feeamount;
  delete e.freight[1].yfbillno;
  e.freight[1].feeamount = "0.00";
  e.labor.at(-1).price = "2";
  const a = compareCosts([calculate(e)[0]], "7").purchase;
  assert.equal(a.amount.freight, null);
  assert.equal(a.pending, 2);
  assert.equal(a.amount.usd, null);
  assert.equal(a.amount.total, null);
  e.labor.pop();
  e.freight[0].feeamount = "0E-8";
  const b = compareCosts([calculate(e)[0]], "7").purchase;
  assert.equal(b.amount.freight, 0);
  assert.equal(b.amount.total, 127);
});
test("cost • precise joins, no ambiguous PO or allocation repeats, no unit mixing", () => {
  const e = dualFixture();
  e.labor[0].insideorderno = "D-A(alt)";
  assert.ok(calculate(e)[0].exceptions.some((x) => x.label === "外协款号差异"));
  e.labor[0].cncolor = "其他";
  assert.throws(() => calculate(e));
  const mixed = dualFixture();
  mixed.issues[0].qtyunit = "码";
  assert.equal(compareCosts(calculate(mixed), "7").issue.usage, null);
  for (const fn of [
    (a) => a.issues.pop(),
    (a) => (a.issues[0].num_dyc = "2"),
    (a) => a.issues.push(a.issues[0]),
    (a) => a.freight.push(a.freight[0]),
    (a) => (a.freight[0].currency = "USD"),
    (a) => (a.freight[0].insideorderno = "F"),
    (a) => (a.labor[0].currencyname = "CNY"),
    (a) => (a.labor[0].qtyunit = "打"),
    (a) => (a.labor[0].expcontractno = "B4"),
    (a) => (a.issues[0].status = "草拟"),
  ]) {
    const a = dualFixture();
    fn(a);
    assert.throws(() => calculate(a));
  }
});
test("cost • rate edit preserves evidence and historical contract basis, rejects stale and invalid edits", () => {
  const db = new Ledger(":memory:"),
    e = dualFixture();
  const old = db.sync({ ...e, schema: 1 }, "D");
  const first = db.sync(e, "D", "7");
  assert.throws(() => db.decide(first.id, "1", true, "无须人工确认"));
  for (const x of ["", "0", "-1", "2.22.2", "1e2", "1.0000001", null, 4]) {
    assert.ok(!validRate(x));
    assert.throws(() => db.changeRate(first.id, x));
  }
  const saved = db.changeRate(first.id, "7.123456");
  assert.deepEqual(saved.contracts, first.contracts);
  assert.equal(saved.syncedAt, first.syncedAt);
  assert.equal(db.get(first.id).exchangeRate, "7");
  assert.equal(db.get(old.id).version, 1);
  assert.throws(() => db.changeRate(first.id, "8"));
  assert.equal(db.sync(e, "D").exchangeRate, "7.123456");
  e.freight.push(e.freight[0]);
  assert.throws(() => db.sync(e, "D"));
  assert.equal(db.list().length, 4);
  db.close();
});
