import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { PlanEstimateDetail } from "../../features/quote-center/model/plan-estimate.js";
import { createSalesOrder } from "../sales-orders/repository.js";
import {
  updateConfirmedCommercialTermsByQuote,
  updateQuoteTermsInTransaction,
} from "../confirmed-commercial-terms/service.js";
import { fxEvent } from "../quotes/fx.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { confirmFixturePlan, ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";

const locked = { status: 409, code: "quote_pricing_locked" };

function pricing(f: Awaited<ReturnType<typeof ledgerFixture>>) {
  const { run } = ledgerOperations(f);
  const { q, r, pv } = f;
  const target = { quoteId: q.id, revisionId: r.revisionId };
  const lock = (revisionId = r.revisionId) => run("pricingLock", { quoteId: q.id, revisionId });
  const estimate = (priceVersionId = pv.id, revisionId = r.revisionId) =>
    run<PlanEstimateDetail>("planEstimate", { quoteId: q.id, revisionId, priceVersionId });
  const review = (d: PlanEstimateDetail) =>
    run("savePlanEstimate", {
      quoteId: d.quoteId,
      revisionId: d.revisionId,
      priceVersionId: d.priceVersionId,
      priceId: d.priceId,
      requestId: randomUUID(),
      expectedVersion: d.version,
      estimateVersion: d.estimateVersion,
      values: { ...d.values, labor: { ...d.values.labor, value: "3.4" } },
    });
  return { target, lock, estimate, review };
}

test("a single confirmed plan locks the entire revision, while a new revision starts editable", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { pool, actor, q, r, pv, repo } = f;
  const { target, lock, estimate, review } = pricing(f);
  const service = createTrustedQuoteService(pool);
  const sibling = r.priceVersions[1].id;
  const old = q.revisions[0].revisionId;
  assert.deepEqual(await lock(), { locked: false });
  assert.deepEqual(await lock(old), { locked: true });
  await assert.rejects(lock("foreign"), { status: 404 });
  const limited = {
    ...actor,
    permissions: actor.permissions.filter(
      (p) => !["quote.revision.view", "quote.cost.view", "commercial.sale.view", "commercial.labor.view"].includes(p),
    ),
  };
  await assert.rejects(fxEvent(pool, limited, { action: "v5.pricingLock", ...target, revisionId: old }), { status: 403 });
  const pending = await estimate(sibling);
  assert.equal(pending.canEdit, true);
  await confirmFixturePlan(f, 1, 0, "0");
  assert.deepEqual(await fxEvent(pool, limited, { action: "v5.pricingLock", ...target }), { locked: true });
  assert.equal((await estimate()).canEdit, false);
  assert.equal((await estimate(sibling)).canEdit, false);
  await assert.rejects(review(pending), locked);
  await assert.rejects(review(await estimate(sibling)), locked);
  await assert.rejects(confirmFixturePlan(f, 2), locked);

  const record = (await repo.getById(q.id))!;
  const changes: Array<(rev: (typeof record.quote.revisions)[number]) => void> = [
    (rev) => (rev.baseInfo.styleName = "changed"),
    (rev) => (rev.priceVersions[0].confirmation = null),
    (rev) => (rev.priceVersions[0].pricingParameters.usdCnyRate = "6.5"),
    (rev) => (rev.priceVersions[1].labor.value = "3"),
    (rev) => (rev.priceVersions[1].otherCosts[0].amount = "1"),
  ];
  for (const change of changes) {
    const modified = structuredClone(record.quote);
    change(modified.revisions[1]);
    await assert.rejects(repo.save(modified, 2), locked);
  }
  const plan = { expectedVersion: 2, revisionId: r.revisionId, priceVersionId: sibling };
  const input = { ...plan, name: "另一个方案", quantity: "5000", description: "" };
  await assert.rejects(
    service.versionWorkflow(actor, q.id, { ...input, action: "price.create", shortName: "大货价" }),
    locked,
  );
  await assert.rejects(service.versionWorkflow(actor, q.id, { ...input, action: "price.update" }), locked);
  await assert.rejects(service.versionWorkflow(actor, q.id, { ...plan, action: "price.delete" }), locked);
  await assert.rejects(
    service.estimateWorkflow(actor, q.id, {
      action: "estimate.generate",
      expectedVersion: 2,
      sourceRevisionId: r.revisionId,
      sourcePriceVersionId: pv.id,
    }),
    { code: "estimate_legacy_read_only" },
  );
  assert.deepEqual(await repo.getById(q.id), record);

  await confirmFixturePlan(f, 2, 1, "26");
  const confirmed = (await repo.getById(q.id))!.quote.revisions[1];
  assert.deepEqual(
    confirmed.priceVersions.map((p) => p.confirmation?.confirmedGarmentPrice),
    ["0", "26"],
  );
  await service.versionWorkflow(actor, q.id, {
    action: "revision.create",
    expectedVersion: 3,
    sourceRevisionId: r.revisionId,
    reason: "面料价格变化",
    shortName: "换面料",
    note: "Synthetic",
  });
  const next = (await repo.getById(q.id))!;
  const fresh = next.quote.revisions.at(-1)!;
  assert.deepEqual(next.quote.revisions[1], { ...confirmed, readOnly: true });
  assert.ok(fresh.priceVersions.every((p) => p.confirmation === null));
  assert.deepEqual(await lock(fresh.revisionId), { locked: false });
  assert.deepEqual(await lock(), { locked: true });
  await assert.rejects(review(await estimate()), /历史报价版本不可修改/);
  const editable = await estimate(pv.id, fresh.revisionId);
  assert.equal(editable.canEdit, true);
  assert.equal(editable.atConfirmation, null);
  await review(editable);
  fresh.priceVersions[1].quantity = "300";
  await repo.save(next.quote, next.version);
  assert.equal((await estimate(pv.id, fresh.revisionId)).values.labor.value, "3.4");
  assert.equal((await estimate()).values.labor.value, "2");
});

test("shared confirmation locks apply even without an inline price or a quote version change", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { pool, actor, r, pv, q, repo } = f;
  const { target, lock, estimate, review } = pricing(f);
  const ref = { ...target, priceVersionId: pv.id };
  await createSalesOrder(pool, {
    creationSource: "quote",
    sourceQuoteId: q.id,
    sourceRevisionId: r.revisionId,
    sourcePriceVersionId: pv.id,
  });
  const sibling = await estimate(r.priceVersions[1].id);
  const terms = {
    lockExceptionReason: "本批订单已复核，保留平行方案原资料",
    expectedQuoteVersion: 1,
    expectedVersion: 0,
    confirmedLaborPrice: "0",
    customerConfirmedPrice: "29",
    laborCurrency: "USD" as const,
  };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await updateQuoteTermsInTransaction(client, actor, ref, terms);
    const concurrent = Promise.allSettled([review(sibling)]);
    const deadline = Date.now() + 2000;
    while (
      !(await client.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid))"))
        .rowCount
    ) {
      assert.ok(Date.now() < deadline, "cost writer should wait for the shared confirmation");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await client.query("COMMIT");
    const [result] = await concurrent;
    assert.equal(result.status, "rejected");
    assert.equal(result.reason.code, locked.code);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
  assert.deepEqual(await lock(), { locked: true });
  await assert.rejects(review(sibling), locked);
  await assert.rejects(
    updateConfirmedCommercialTermsByQuote(pool, actor, ref, { ...terms, expectedVersion: 1, customerConfirmedPrice: null }),
    locked,
  );
  const record = (await repo.getById(q.id))!;
  assert.equal(record.version, 1);
  record.quote.revisions[1].priceVersions[1].labor.value = "1";
  await assert.rejects(repo.save(record.quote, 1), locked);
  await confirmFixturePlan(f, 1, 1);
  assert.equal((await estimate(r.priceVersions[1].id)).canEdit, false);
});

test("the ledger lock never applies to processing quotes", async (t) => {
  const f = await ledgerFixture(t);
  const { repo } = f;
  const { run } = ledgerOperations(f);
  const q = structuredClone(f.q);
  q.id = "synthetic-processing";
  q.quoteCode = "QT-SYNTHETIC-PROCESSING";
  q.activeEstimateCost = null;
  q.estimateCostHistory = [];
  for (const rev of q.revisions) rev.baseInfo.quoteType = "processing";
  const record = await repo.create(quoteSnapshotFromBrowser(q));
  await assert.rejects(run("pricingLock", { quoteId: q.id, revisionId: q.defaultRevisionId }), { status: 404 });
  record.quote.revisions[1].priceVersions[0].labor.value = "5";
  const saved = await repo.save(record.quote, record.version);
  assert.equal(saved.quote.revisions[1].priceVersions[0].labor.value, "5");
});

test("first confirmation is checked in the transaction even for older clients and linked terms", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { pool, actor, q, r, pv, repo } = f;
  const { target, lock, estimate, review } = pricing(f);
  const ref = { ...target, priceVersionId: pv.id };
  const sibling = r.priceVersions[1].id;
  const service = createTrustedQuoteService(pool);
  const exception = "已核实试样，另一个方案保留原成本";
  const check = (user = actor) => fxEvent(pool, user, { action: "v5.confirmationReadiness", ...ref }) as
    Promise<import("../../features/quote-center/model/confirmation-readiness.js").ConfirmationReadiness>;
  const confirm = (lockExceptionReason?: string, user = actor) => service.confirmationWorkflow(user, q.id, {
    action: "confirmation.save", revisionId: r.revisionId, priceVersionId: pv.id,
    expectedVersion: 1, confirmedLaborPrice: "2", confirmedGarmentPrice: "31", note: "approval",
    businessDate: "2026-12-01", lockExceptionReason,
  });
  assert.equal((await check()).first, true);
  assert.deepEqual((await check()).issues.map(i => i.planId), [pv.id, sibling]);
  await review(await estimate());
  const siblingCheck = await check();
  assert.deepEqual(siblingCheck.issues.map(i => i.planId), [sibling]);
  assert.ok(siblingCheck.canExcept);
  const denied = { ...actor, permissions: actor.permissions.filter(p => p !== "estimate.edit") };
  assert.equal((await check(denied)).canExcept, false);
  const redacted = await check({ ...actor, permissions: actor.permissions.filter(p => p !== "estimate.view") });
  assert.equal(redacted.estimateVersion, undefined);
  assert.ok(!JSON.stringify(redacted).includes(sibling));
  await assert.rejects(confirm(), { code: "confirmation_review_required" });
  await assert.rejects(confirm("  "), { code: "confirmation_review_required" });
  await assert.rejects(confirm(exception, denied), { status: 403, code: "confirmation_exception_denied" });
  assert.deepEqual(await lock(), { locked: false });
  assert.equal((await repo.getById(q.id))!.version, 1);
  for (const table of ["quote_price_records", "quote_plan_estimate_confirmations"])
    assert.equal((await pool.query("SELECT 1 FROM " + table + " WHERE quote_id=$1", [q.id])).rowCount, 0);
  await createSalesOrder(pool, {
    creationSource: "quote", sourceQuoteId: q.id, sourceRevisionId: r.revisionId, sourcePriceVersionId: pv.id,
  });
  const linked = { expectedVersion: 0, expectedQuoteVersion: 1, confirmedLaborPrice: "2",
    customerConfirmedPrice: "31", laborCurrency: "USD" as const };
  await assert.rejects(updateConfirmedCommercialTermsByQuote(pool, actor, ref, linked), { code: "confirmation_review_required" });
  await updateConfirmedCommercialTermsByQuote(pool, actor, ref, { ...linked, lockExceptionReason: exception });
  assert.deepEqual(await lock(), { locked: true });
  const {rows} = await pool.query(
    "SELECT actor_user_id::text,after_data,metadata FROM operation_logs WHERE quote_id=$1 AND metadata->>'workflowAction'='estimate.confirmation.lockException'",
    [q.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_user_id, actor.internalUserId);
  assert.equal(rows[0].after_data.values["整版锁定例外原因"], exception);
  assert.deepEqual(rows[0].metadata.issues.map((issue: {planId:string}) => issue.planId), [sibling]);
  // Once locked, the sibling can still confirm without a second exception.
  await service.confirmationWorkflow(actor, q.id, {
    action: "confirmation.save", expectedVersion: 1, revisionId: r.revisionId, priceVersionId: sibling,
    confirmedLaborPrice: "2", confirmedGarmentPrice: "33", note: "",
  });
});

test("even an authorized exception cannot freeze an uncomputable cost", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { pool, actor, q, r, pv, repo } = f;
  const { lock, estimate } = pricing(f);
  const { run } = ledgerOperations(f);
  const d = await estimate();
  const {quoteId,revisionId,priceVersionId,priceId,estimateVersion,values} = d;
  values.labor.value = null;
  await run("savePlanEstimate", { quoteId,revisionId,priceVersionId,priceId,estimateVersion,values,
    expectedVersion:d.version, requestId:randomUUID() });
  const service = createTrustedQuoteService(pool);
  await assert.rejects(service.confirmationWorkflow(actor, q.id, {
    action:"confirmation.save",expectedVersion:1,revisionId:r.revisionId,priceVersionId:pv.id,
    confirmedLaborPrice:"2",confirmedGarmentPrice:"31",note:"",lockExceptionReason:"客户已确认",
  }), { code: "confirmation_cost_incomplete" });
  assert.deepEqual(await lock(), { locked: false });
  assert.equal((await repo.getById(q.id))!.version, 1);
  assert.equal((await estimate()).atConfirmation, null);
});
