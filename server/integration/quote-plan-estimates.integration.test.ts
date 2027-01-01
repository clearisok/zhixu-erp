import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { type FxSource } from "../../features/quote-center/model/fx-ledger.js";
import { planEstimateMetrics, type PlanEstimateDetail } from "../../features/quote-center/model/plan-estimate.js";
import type { QuotePriceSummary } from "../../features/quote-center/model/quote-price-summary.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { priceRecords } from "../quotes/price-records.js";
import { fxEvent } from "../quotes/fx.js";

function editor(f: Awaited<ReturnType<typeof ledgerFixture>>) {
  const { q, r, pv } = f;
  const { run } = ledgerOperations(f);
  const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id };
  const detail = (extra: Partial<FxSource> & { priceId?: string } = {}) =>
    run<PlanEstimateDetail>("planEstimate", { ...ref, ...extra });
  const save = (d: PlanEstimateDetail, requestId = randomUUID(), useSource = false) =>
    run<{ estimateVersion: number; replayed?: boolean }>("savePlanEstimate", {
      quoteId: d.quoteId,
      revisionId: d.revisionId,
      priceVersionId: d.priceVersionId,
      priceId: d.priceId,
      requestId,
      expectedVersion: d.version,
      estimateVersion: d.estimateVersion,
      values: d.values,
      useSource,
    });
  const group = async () =>
    (await run<QuotePriceSummary>("priceSummary", { quoteId: q.id })).groups.find(
      (g) => g.revisionId === r.revisionId && g.priceVersionId === pv.id,
    )!;
  return { ref, detail, save, group };
}

test("a first explicit cost review is independent even when its initial values equal the quote", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { detail, save } = editor(f);
  const start = await detail();
  assert.deepEqual(start.source, start.values);
  await save(start);
  const record = (await f.repo.getById(f.q.id))!;
  record.quote.revisions[1].priceVersions[0].pricingParameters.markupRate = "17";
  await f.repo.save(record.quote, record.version);
  const reviewed = await detail();
  assert.equal(reviewed.manuallyReviewed, true);
  assert.equal(reviewed.source.pricingParameters.markupRate, "17");
  assert.equal(reviewed.estimateVersion, start.estimateVersion + 1);
  assert.deepEqual(reviewed.values, start.values);
});

test("separate plan estimates survive whole quote writes, source changes and reused plan ids", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { ref, detail, save } = editor(f);
  const { q, r, actor, pool, repo } = f;
  const initial = await repo.getById(q.id);
  const draft = await detail();
  assert.equal(draft.estimateVersion, 1);
  assert.equal(draft.values.labor.value, "2");
  assert.equal(draft.atConfirmation, null, "pending plans have no confirmation snapshot");
  draft.values.labor.value = "3.2";
  draft.values.otherCosts[0].amount = "14";
  draft.values.pricingParameters.markupRate = "5";
  const id = randomUUID();
  assert.equal((await save(draft, id)).estimateVersion, 2);
  assert.equal((await save(draft, id)).replayed, true);
  assert.deepEqual(await repo.getById(q.id), initial);
  assert.equal((await detail({ priceVersionId: r.priceVersions[1].id })).values.labor.value, "2");
  assert.equal((await detail({ revisionId: q.revisions[0].revisionId })).values.labor.value, "2");
  await assert.rejects(save(draft), /重新核对/);
  draft.values.labor.value = "4";
  await assert.rejects(save(draft, id), /同一请求/);
  const forged = await detail();
  forged.values.otherCosts[0].id = "foreign";
  await assert.rejects(save(forged), /Invalid Estimate/);
  for (const missing of ["quote.cost.view", "estimate.view", "commercial.labor.view"]) {
    const denied = { ...actor, permissions: actor.permissions.filter((p) => p !== missing) };
    await assert.rejects(fxEvent(pool, denied, { ...ref, action: "v5.planEstimate" }));
    const summary = (await fxEvent(pool, denied, { action: "v5.priceSummary", quoteId: q.id })) as QuotePriceSummary;
    assert.equal(summary.groups[0]?.rows[0]?.estimateTotal, undefined);
  }
  const denied = { ...actor, permissions: actor.permissions.filter((p) => p !== "quote.revision.view") };
  await assert.rejects(fxEvent(pool, denied, { ...ref, action: "v5.planEstimate", revisionId: q.revisions[0].revisionId }));
  assert.deepEqual(((await fxEvent(pool, denied, { ...ref, action: "v5.planEstimate" })) as PlanEstimateDetail).history, []);
  const changed = initial!.quote;
  changed.revisions[1].priceVersions[0].labor.value = "4";
  changed.revisions[1].priceVersions[1].labor.value = "5";
  await repo.save(changed, initial!.version);
  const cost = await detail();
  assert.equal(cost.source.labor.value, "4");
  assert.equal(cost.values.labor.value, "3.2");
  assert.equal(cost.sourceChanged, true);
  assert.equal((await detail({ priceVersionId: r.priceVersions[1].id })).values.labor.value, "5");
  cost.values = cost.source;
  await save(cost, randomUUID(), true);
  assert.deepEqual(
    (await detail()).history.map((h) => h.values.labor.value),
    ["3.2", "2"],
  );
  await assert.rejects(pool.query("UPDATE quote_plan_estimates SET version=42"), /immutable/);
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int AS n FROM operation_logs WHERE metadata->>'workflowAction'='estimate.plan.review'",
      )
    ).rows[0].n,
    2,
  );
});

test("confirmation and later FX changes freeze only the cost version used at that time", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { q, pool, actor } = f;
  const { ref, detail, save, group } = editor(f);
  const { draft, publish } = ledgerOperations(f);
  const service = createTrustedQuoteService(pool);
  const initial = await detail();
  initial.values.labor.value = "3";
  await save(initial);
  const confirm = (estimateVersion: number) =>
    service.confirmationWorkflow(actor, q.id, {
      action: "confirmation.save", lockExceptionReason: "演示已核价，其他方案按原资料锁定",
      expectedVersion: 1,
      estimateVersion,
      revisionId: ref.revisionId,
      priceVersionId: ref.priceVersionId,
      confirmedLaborPrice: "2",
      confirmedGarmentPrice: "30",
      note: "example",
      businessDate: "2026-11-05",
      confirmationEvidence: "sample confirmation",
    });
  await assert.rejects(confirm(initial.estimateVersion), /估算已复核/);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM quote_price_records")).rows[0].n, 0);
  await confirm(2);
  assert.equal(
    (await priceRecords(pool, actor, q.id, { ...ref, kind: "confirmation", action: "history" }))[0].confirmationEvidence,
    "sample confirmation",
  );
  const reviewed = await detail();
  assert.equal(reviewed.atConfirmation?.labor.value, "3");
  assert.equal((await group()).rows[0].frozenEstimate, 37.61);
  reviewed.values.labor.value = "4";
  await assert.rejects(save(reviewed), { code: "quote_pricing_locked" });
  assert.equal(reviewed.canEdit, false);
  assert.equal((await detail()).atConfirmation?.labor.value, "3");
  assert.equal((await group()).rows[0].estimateTotal, 37.61);
  await publish(await draft("6.6", "2027-01-01", "31"), []);
  const [newPrice, previous] = (await group()).rows;
  assert.equal(newPrice.frozenEstimate, 37.27);
  assert.equal(previous.frozenEstimate, 37.61);
  assert.equal(newPrice.estimateTotal, 37.27);
  const old = await detail({ priceId: previous.id });
  assert.equal(old.atConfirmation?.labor.value, "3");
  assert.equal(old.canEdit, false);
  const after = await detail();
  assert.equal(after.rate, "6.6");
  assert.equal(after.estimateVersion, 2);
  assert.equal(after.atConfirmation?.labor.value, "3");
  const noSale = { ...actor, permissions: actor.permissions.filter((p) => p !== "commercial.sale.view") };
  const noSaleSummary = (await fxEvent(pool, noSale, { action: "v5.priceSummary", quoteId: q.id })) as QuotePriceSummary;
  const visibleId = noSaleSummary.groups.find(
    (g) => g.revisionId === ref.revisionId && g.priceVersionId === ref.priceVersionId,
  )!.rows[0].id;
  const hidden = (await fxEvent(pool, noSale, {
    ...ref,
    action: "v5.planEstimate",
    priceId: visibleId,
  })) as PlanEstimateDetail;
  assert.equal(hidden.rate, "6.6");
  assert.equal(hidden.priceId, visibleId);
  assert.equal("atConfirmation" in hidden, false);
  await assert.rejects(fxEvent(pool, noSale, { ...ref, action: "v5.planEstimate", priceId: newPrice.id }), /重新读取/);
  after.values.labor.value = "5";
  assert.equal(after.canEdit, false);
  await assert.rejects(save(after), { code: "quote_pricing_locked" });
  assert.equal((await detail()).atConfirmation?.labor.value, "3");
  await assert.rejects(pool.query("DELETE FROM quote_plan_estimate_confirmations"), /immutable/);
  const inputs = after.atConfirmation!;
  inputs.pricingParameters.laborCurrency = "CNY";
  assert.equal(planEstimateMetrics(inputs, "7").total, 17.9);
  inputs.labor.value = null;
  assert.equal(planEstimateMetrics(inputs, "7").total, null);
  inputs.labor.value = "0";
  inputs.otherCosts[0].amount = "0";
  assert.equal(planEstimateMetrics(inputs, "7").total, 0);
});

test("CNY plans bind a single confirmation snapshot and simultaneous reviews have one winner", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { actor, pool, q, repo } = f;
  const { ref, detail, save, group } = editor(f);
  const first = (await repo.getById(q.id))!;
  const plan = first.quote.revisions[1].priceVersions[0];
  plan.pricingParameters.laborCurrency = "CNY";
  plan.pricingParameters.usdCnyRate = null;
  plan.confirmation = null;
  await repo.save(first.quote, first.version);
  const service = createTrustedQuoteService(pool);
  const confirm = (expectedVersion: number, estimateVersion: number, amount: string) =>
    service.confirmationWorkflow(actor, q.id, {
      action: "confirmation.save", lockExceptionReason: "演示已核价，其他方案按原资料锁定",
      expectedVersion,
      estimateVersion,
      revisionId: ref.revisionId,
      priceVersionId: ref.priceVersionId,
      confirmedLaborPrice: "2",
      confirmedGarmentPrice: amount,
      note: "test",
    });
  const cost = await detail();
  assert.equal(cost.rate, null);
  cost.values.labor.value = "3";
  const denied = { ...actor, permissions: actor.permissions.filter((k) => k !== "estimate.edit") };
  await assert.rejects(
    fxEvent(pool, denied, {
      action: "v5.savePlanEstimate",
      ...ref,
      requestId: randomUUID(),
      expectedVersion: cost.version,
      estimateVersion: cost.estimateVersion,
      values: cost.values,
    }),
    { status: 403 },
  );
  const results = await Promise.allSettled([save(cost), save(cost)]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  await confirm(2, cost.estimateVersion + 1, "24");
  const initial = (await group()).rows[0];
  assert.equal(initial.frozenEstimate, 17.9);
  await assert.rejects(confirm(3, cost.estimateVersion + 1, "25"), { code: "quote_pricing_locked" });
  assert.equal((await group()).rows[0].id, initial.id);
  assert.equal((await detail()).atConfirmation?.labor.value, "3");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM quote_plan_estimate_confirmations")).rows[0].n, 1);
});
