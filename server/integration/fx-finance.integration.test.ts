import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { closingCode } from "./closing-fixture.js";
import { previewClosingCommand, executeClosingCommand } from "../closing/service.js";
import { readClosingPeriodDetail } from "../closing/read-service.js";
import {
  executeClosingMonthMove,
  previewClosingMonthMove,
  readOrderClosingMonthPlan,
} from "../closing/month-plan-service.js";
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.js";
import { projectOrderCommercialState } from "../sales-orders/commercial-projection.js";
import { previewSaleAdjustment } from "../sales-orders/sale-adjustment-service.js";
import { closingAmount } from "../closing/contract.js";
import { outputDelta } from "../../features/closing-center/components/month-sale-review.js";
import { parseClosingPreview } from "../../features/closing-center/server/closing-projection.js";

async function openPeriod(f: Awaited<ReturnType<typeof ledgerFixture>>, month = "2026-12") {
  const { pool, actor } = f;
  const prepare = async (intent: unknown) => {
    const p = await previewClosingCommand(pool, actor, intent);
    parseClosingPreview(p, p.intent, { sale: true, work: true });
    return { p, cmd: { intent: p.intent, previewHash: p.previewHash, requestId: randomUUID() } };
  };
  const { cmd } = await prepare({
    action: "create_period",
    month,
    taxRatePercent: "13",
    taxRateConfirmed: true,
    remark: "",
  });
  const make = await executeClosingCommand(pool, actor, cmd);
  assert.ok(make.status === "applied");
  const periodId = make.periodId;
  const detail = () => readClosingPeriodDetail(pool, actor, periodId);
  const operation = async (action: string, salesOnly = true) =>
    prepare({
      action,
      periodId,
      expectedPeriodVersion: (await detail()).period.version,
      reason: "Synthetic review",
      ...(action === "sync_month_outputs" ? { channels: { sales: true, work: !salesOnly } } : {}),
    });
  const commit = async (action: string, salesOnly = true) => {
    const { p, cmd } = await operation(action, salesOnly);
    const result = await executeClosingCommand(pool, actor, cmd);
    assert.equal(result.status, "applied", JSON.stringify(result));
    return p;
  };
  return { detail, operation, commit };
}

test(
  "open finance preserves adopted amounts until explicit update, including same price new provenance and a partial freeze",
  { timeout: 120000 },
  async (t) => {
    const f = await ledgerFixture(t),
      { pool, actor } = f;
    const { draft, publish, review, preview, decide, line } = ledgerOperations(f);
    const id = await f.order();
    const owner = async () => (await readOrderClosingMonthPlan(pool, actor, id)).plan!;
    const plan = await owner();
    const move = await previewClosingMonthMove(pool, actor, {
      action: "move_months",
      orderId: id,
      expectedVersion: plan.version,
      targetMonth: "2027-01",
      reason: "Independent split of revenue",
      selection: {
        mode: "partial",
        items: [{ lineId: plan.lines.find((l) => l.quantity === "60")!.id, quantity: "50" }],
      },
    });
    assert.equal(
      (
        await executeClosingMonthMove(pool, actor, {
          requestId: randomUUID(),
          intent: move.intent,
          previewHash: move.previewHash,
        })
      ).status,
      "applied",
    );
    const before = await owner();
    const { operation, commit, detail } = await openPeriod(f);
    const initial = await commit("sync_month_outputs", false);
    assert.equal(initial.monthSync?.counts.created, 4);
    const frozenBefore = (await detail()).items.map((i) => i.snapshot);
    const stale = await operation("confirm_period");
    const next = await draft("6.50", "2026-12-01", "28.55");
    await publish(next, [id]);
    const current = await readOrderCommercialState(pool, id);
    assert.equal(current.version, 2);
    const fx = projectOrderCommercialState(actor, current).current!.lines![0].fx!;
    assert.ok(fx && fx.cost && Number(fx.cost) > 0);
    const redacted = projectOrderCommercialState(
      { ...actor, permissions: actor.permissions.filter((k) => k !== "quote.cost.view") },
      current,
    );
    assert.equal(redacted.current!.lines![0].fx!.cost, undefined);
    assert.equal(
      (await pool.query("select count(*)::int n from quote_fx_decisions where kind='finance'")).rows[0].n,
      1,
    );
    assert.deepEqual(await owner(), before);
    assert.deepEqual(
      (await detail()).items.map((i) => i.snapshot),
      frozenBefore,
    );
    await assert.rejects(operation("confirm_period"), closingCode("closing_sale_reconciliation_required"));
    const rejected = await executeClosingCommand(pool, actor, stale.cmd);
    assert.ok(rejected.status === "rejected" && rejected.error.code === "closing_sale_reconciliation_required");
    const sync = await commit("sync_month_outputs");
    assert.equal(sync.monthSync?.counts.updated, 2);
    assert.equal(outputDelta(closingAmount("40", "29", "13"), closingAmount("40", "28.55", "13")), "−15.929204");
    for (const item of sync.monthSync!.items) {
      assert.equal(item.before?.outputs.garmentSale?.price, "29");
      assert.equal(item.after?.outputs.garmentSale?.price, "28.55");
    }
    assert.deepEqual(
      (await detail()).items.filter((i) => i.snapshot.channels.work).map((i) => i.snapshot),
      frozenBefore.filter((s) => s.channels.work),
    );
    const amount = (await detail()).summary.garmentSalesCny;
    assert.equal(amount.visibility, "allowed");
    assert.deepEqual(amount.amount, closingAmount("50", "28.55", "13"));
    const same = await draft("6.30", "2026-12-01", "28.55");
    await publish(same, [id]);
    await assert.rejects(operation("confirm_period"), closingCode("closing_sale_reconciliation_required"));
    await commit("sync_month_outputs");
    assert.deepEqual((await detail()).summary.garmentSalesCny, amount);
    await publish(await draft("6.10", "2027-01-01", "27.65"), []);
    // Synthetic delivery change only. Do not touch the monthly plan.
    await pool.query(
      "UPDATE ainuoke_sales_order_contract_mirrors SET contract_delivery_date='2027-01-01' WHERE sales_order_id=$1",
      [id],
    );
    assert.equal((await review(id)).proposal.pending, true);
    await assert.rejects(operation("confirm_period"), closingCode("closing_pending_sale_review"));
    assert.ok((await operation("sync_month_outputs")).p.warnings.includes("closing_pending_sale_review"));
    await decide(id, "keep");
    await commit("confirm_period");
    const after = await detail();
    const d = await draft("6.00", "2027-01-01", "27.2");
    const blocked = (await preview(d)).orders.find((o) => o.id === id)!;
    assert.equal(blocked.frozen, true);
    assert.deepEqual(blocked.months, ["2026-12", "2027-01"]);
    await assert.rejects(publish(d, [id]), /可执行/);
    const manual = await previewSaleAdjustment(pool, actor, {
      rule: { kind: "amount", value: "-1" },
      items: [{ salesOrderId: id }],
    });
    assert.notEqual(manual.items[0].status, "ready");
    await commit("lock_period");
    assert.equal((await review(id)).proposal.frozen, true);
    assert.deepEqual(
      (await detail()).items.map((i) => i.snapshot),
      after.items.map((i) => i.snapshot),
    );
    assert.equal((await line(id))[0].salePrice, "28.55");
  },
);

test(
  "skipping an applicable price cannot confirm the month until the sale is reviewed",
  { timeout: 120000 },
  async (t) => {
    const f = await ledgerFixture(t);
    const id = await f.order();
    const { draft, publish, review, decide, line } = ledgerOperations(f);
    const { commit, operation, detail } = await openPeriod(f);
    await commit("sync_month_outputs");
    const before = (await detail()).items.map((i) => i.snapshot);
    const stale = await operation("confirm_period");
    await publish(await draft("6.50", "2026-12-01", "28.55"), []);
    const skipped = (await review(id)).proposal;
    assert.equal(skipped.skipped, true);
    assert.equal(skipped.kept, false);
    assert.equal(skipped.applicable, true);
    assert.equal(skipped.reason, null);
    await assert.rejects(operation("confirm_period"), closingCode("closing_pending_sale_review"));
    assert.ok((await operation("sync_month_outputs")).p.warnings.includes("closing_pending_sale_review"));
    const result = await executeClosingCommand(f.pool, f.actor, stale.cmd);
    assert.ok(result.status === "rejected" && result.error.code === "closing_pending_sale_review");
    assert.equal((await detail()).period.status, "open");
    assert.deepEqual(
      (await detail()).items.map((i) => i.snapshot),
      before,
    );
    await decide(id, "lock");
    await operation("confirm_period");
    await decide(id, "unlock");
    await assert.rejects(operation("confirm_period"), closingCode("closing_pending_sale_review"));
    await decide(id, "keep");
    await commit("confirm_period");
    assert.equal((await line(id))[0].salePrice, "29");
    assert.deepEqual(
      (await detail()).items.map((i) => i.snapshot),
      before,
    );
  },
);

test(
  "same-amount skipped pricing requires a decision and adoption requires an explicit financial sync",
  { timeout: 120000 },
  async (t) => {
    const f = await ledgerFixture(t);
    const id = await f.order();
    const { draft, publish, decide, line } = ledgerOperations(f);
    const { commit, operation } = await openPeriod(f);
    await commit("sync_month_outputs");
    await publish(await draft("6.50", "2026-12-01", "29"), []);
    await assert.rejects(operation("confirm_period"), closingCode("closing_pending_sale_review"));
    await decide(id, "apply");
    assert.equal((await line(id))[0].salePrice, "29");
    await assert.rejects(operation("confirm_period"), closingCode("closing_sale_reconciliation_required"));
    await commit("sync_month_outputs");
    await commit("confirm_period");
  },
);

test("confirmation and repricing in separate transactions cannot both win", { timeout: 120000 }, async (t) => {
  const f = await ledgerFixture(t),
    { pool, actor } = f;
  const id = await f.order();
  const { draft, preview, run, line } = ledgerOperations(f);
  const { commit, operation, detail } = await openPeriod(f);
  await commit("sync_month_outputs");
  const { cmd } = await operation("confirm_period");
  const d = await draft("6.50", "2026-12-01", "28.55");
  const fingerprint = (await preview(d)).fingerprint;
  const [a, b] = await Promise.allSettled([
    executeClosingCommand(pool, actor, cmd),
    run("publish", { draft: d, selected: [id], requestId: randomUUID(), fingerprint }),
  ]);
  const closed = (await detail()).period.status === "confirmed";
  const updated = (await line(id))[0].salePrice === "28.55";
  assert.equal(a.status === "fulfilled" && a.value.status === "applied", closed);
  assert.equal(b.status === "fulfilled", updated);
  assert.notEqual(closed, updated, JSON.stringify([a, b]));
  assert.equal((await pool.query("SELECT count(*)::int n FROM quote_fx_batches")).rows[0].n, updated ? 1 : 0);
});
