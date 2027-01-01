import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { confirmFixturePlan, ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { fxEvent } from "../quotes/fx.js";
import { applyQuoteConfirmation } from "../quotes/confirmation-workflows.js";
import { previewOrderBusinessSource, adoptOrderBusinessSource } from "../sales-orders/business-source-service.js";
import { projectPricingLines } from "../sales-orders/color-commercial.js";
import { planEstimateMetrics, type PlanEstimateDetail } from "../../features/quote-center/model/plan-estimate.js";
import type { QuotePriceSummary } from "../../features/quote-center/model/quote-price-summary.js";
import type {
  FxDraft,
  FxPreviewV5,
  FxDesk,
  FxSave,
  FxBatch,
  FxRange,
  PlanAdjustmentBasis,
} from "../../features/quote-center/model/fx-ledger.js";

function singlePlan(b: PlanAdjustmentBasis, rate: string, amount: string, day: string, ack = true): FxDraft {
  const o = b.option;
  return {
    id: b.draft?.id ?? randomUUID(),
    version: b.draft?.version ?? 0,
    shortReason: "客户议价",
    reason: "客户确认新价格",
    rate,
    startsOn: day,
    lines: [
      {
        quoteId: o.quoteId,
        revisionId: o.revisionId,
        priceVersionId: o.priceVersionId,
        version: o.version,
        previousId: o.previous.id,
        originHash: o.originHash,
        brandVersion: o.brandVersion,
        delta: "0",
        confirmed: amount,
        confirmedOn: "2026-10-21",
        evidence: ack ? "ref-002" : "",
        ack,
      },
    ],
  };
}
test("single-plan price changes isolate drafts, estimates, immutable prior confirmations, brands and existing orders", async (t) => {
  const context = await ledgerFixture(t),
    { pool, actor, q, r, pv, order } = context;
  const { run } = ledgerOperations(context);
  const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id };
  const id = await order();
  const state = () =>
    pool.query("SELECT * FROM sales_order_commercial_heads WHERE sales_order_id=$1", [id]).then((res) => res.rows);
  const beforeOrder = await state();
  const read = () => run<PlanAdjustmentBasis>("planAdjustment", ref);
  const first = await read();
  assert.equal(first.option.previous.confirmed, "29");
  assert.equal(first.currency, "USD");
  const payload = { draft: singlePlan(first, "6.70", "28.50", "2026-11-01", false), estimateVersion: first.estimateVersion };
  const save = { ...payload, requestId: randomUUID() };
  const held = await run<FxSave>("planAdjustmentSave", save);
  assert.equal(held.version, 1);
  assert.equal((await run<FxSave>("planAdjustmentSave", save)).replayed, true);
  assert.equal((await run<FxDesk>("desk")).drafts.length, 0);
  const checkPending = () =>
    run<QuotePriceSummary>("priceSummary", { quoteId: q.id, includeOrders: true }).then(
      (s) => s.groups.find((g) => g.current && g.priceVersionId === pv.id)!,
    );
  assert.equal((await checkPending()).pendingAdjustment, true);
  assert.equal((await checkPending()).rows[0].confirmed, "29");
  const pending = await read();
  assert.equal(pending.draft?.lines[0].confirmed, "28.50");
  const other = (
    await pool.query(
      "INSERT INTO app_users(username,password_hash,display_name,role) VALUES('other','unused','Other','viewer') RETURNING id::text,public_id::text",
    )
  ).rows[0];
  const second = { ...actor, internalUserId: other.id, userId: other.public_id };
  const ownDraft = (await fxEvent(pool, second, { action: "v5.planAdjustment", ...ref })) as PlanAdjustmentBasis;
  assert.equal(ownDraft.draft, undefined);
  const stolenId = { ...singlePlan(ownDraft, "6.70", "28.50", "2026-11-01"), id: held.draftId };
  await assert.rejects(
    fxEvent(pool, second, {
      action: "v5.planAdjustmentPreview",
      draft: stolenId,
      estimateVersion: ownDraft.estimateVersion,
    }),
    /草稿已变化/,
  );
  await assert.rejects(run("save", { draft: pending.draft, requestId: randomUUID() }), /范围不符/);
  await assert.rejects(run("planAdjustmentSave", { ...payload, requestId: randomUUID() }), /暂存已变化/);
  const negotiated = { draft: singlePlan(pending, "6.7", "28.50", "2026-11-01"), estimateVersion: pending.estimateVersion };
  const preview = await run<FxPreviewV5>("planAdjustmentPreview", negotiated);
  assert.deepEqual(preview.orders, []);
  assert.deepEqual(preview.brands, []);
  assert.equal(preview.changes[0].before.quoted, preview.changes[0].after.quoted);
  assert.equal(preview.changes[0].before.rate, preview.changes[0].after.rate);
  const publish = { ...negotiated, fingerprint: preview.fingerprint, requestId: randomUUID() };
  await assert.rejects(run("planAdjustmentPublish", { ...publish, selected: [id] }), /不支持/);
  await assert.rejects(
    run("planAdjustmentPublish", { ...publish, draft: { ...publish.draft, shortReason: "换依据" } }),
    /重新预览/,
  );
  await assert.rejects(run("planAdjustmentPreview", { ...negotiated, estimateVersion: 999 }), /估算/);
  await assert.rejects(
    run("planAdjustmentPreview", { ...negotiated, draft: { ...negotiated.draft, shortReason: "一二三四五六" } }),
    /调价原因/,
  );
  await assert.rejects(
    run("planAdjustmentPreview", {
      ...negotiated,
      draft: { ...negotiated.draft, lines: [{ ...negotiated.draft.lines[0], evidence: " " }] },
    }),
    /凭据/,
  );
  await assert.rejects(
    fxEvent(
      pool,
      { ...actor, permissions: actor.permissions.filter((p) => p !== "quote.confirm") },
      { action: "v5.planAdjustmentPublish", ...publish },
    ),
    /权限/,
  );
  assert.equal((await run<FxSave>("planAdjustmentPublish", publish)).updated, 0);
  assert.equal((await run<FxSave>("planAdjustmentPublish", publish)).replayed, true);
  assert.equal((await checkPending()).pendingAdjustment, undefined);
  const active = await read();
  assert.equal(active.option.previous.confirmed, "28.5");
  assert.equal(active.estimateVersion, first.estimateVersion);
  assert.equal(active.draft, undefined);
  const next = { draft: singlePlan(active, "6.60", "28.35", "2026-11-01"), estimateVersion: active.estimateVersion };
  next.draft.shortReason = "汇率下调";
  const nextPreview = await run<FxPreviewV5>("planAdjustmentPreview", next);
  await run("planAdjustmentPublish", { ...next, fingerprint: nextPreview.fingerprint, requestId: randomUUID() });
  const current = await checkPending();
  assert.equal(current.rows.length, 3);
  assert.equal(current.rows[0].shortReason, "汇率下调");
  assert.equal(current.rows[0].confirmed, "28.35");
  assert.equal(current.rows[0].frozenEstimate, planEstimateMetrics(first.values!, "6.6").total);
  assert.equal(current.rows[1].frozenEstimate, planEstimateMetrics(first.values!, "6.7").total);
  assert.equal(current.rows[1].replaced, true);
  assert.equal(current.rows[2].confirmed, "29");
  assert.deepEqual(await state(), beforeOrder);
  assert.equal((await pool.query("SELECT count(*)::int n FROM quote_fx_brand_rates")).rows[0].n, 0);
  assert.equal((await pool.query("SELECT count(*)::int n FROM quote_fx_decisions")).rows[0].n, 0);
  assert.equal((await run<FxDesk>("desk")).events.length, 0);
  const basis = await read();
  await assert.rejects(
    run("planAdjustmentPreview", {
      draft: singlePlan(basis, "6.60", "28.35", "2026-12-01"),
      estimateVersion: basis.estimateVersion,
    }),
    /请先修改/,
  );
  await assert.rejects(
    run("planAdjustmentPreview", {
      draft: singlePlan(basis, "6.60", "28.25", "2026-10-01"),
      estimateVersion: basis.estimateVersion,
    }),
    /更晚/,
  );
  const last = await run<FxSave>("planAdjustmentSave", {
    draft: singlePlan(basis, "6.6", "28", "2026-12-01", false),
    estimateVersion: basis.estimateVersion,
    requestId: randomUUID(),
  });
  await run("planAdjustmentDiscard", { ...ref, draftId: last.draftId, version: last.version, requestId: randomUUID() });
  assert.equal((await read()).draft, undefined);
  assert.equal((await checkPending()).rows.length, 3);
});

test("domestic labor accepts price-only negotiation, preserves original CNY terms, hides the conversion identity", async (t) => {
  const context = await ledgerFixture(t, { domestic: true }),
    { q, r, pv, pool, actor, order } = context;
  const { run, line, review } = ledgerOperations(context);
  const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id };
  const b = await run<PlanAdjustmentBasis>("planAdjustment", ref);
  assert.equal(b.currency, "CNY");
  assert.equal(b.option.previous.rate, "");
  const payload = { draft: singlePlan(b, "1", "25", "2026-11-20"), estimateVersion: b.estimateVersion };
  await assert.rejects(
    run("planAdjustmentPreview", { ...payload, draft: { ...payload.draft, rate: "6.90" } }),
    /人民币工价/,
  );
  const preview = await run<FxPreviewV5>("planAdjustmentPreview", payload);
  assert.equal(preview.changes[0].after.rate, "");
  await run("planAdjustmentPublish", { ...payload, fingerprint: preview.fingerprint, requestId: randomUUID() });
  const current = await run<PlanAdjustmentBasis>("planAdjustment", ref);
  assert.equal(current.option.previous.confirmed, "25");
  assert.equal(current.option.previous.rate, "");
  assert.equal(current.values?.pricingParameters.usdCnyRate, null);
  assert.deepEqual(planEstimateMetrics(current.values!, null), planEstimateMetrics(b.values!, null));
  const batches = await run<FxBatch[]>("detail", { eventId: payload.draft.id });
  assert.equal(batches[0].rate, "");
  const orderId = await order(r, 40, 60, 0, "2026-12-01", false);
  const options = await run<FxRange>("ranges", { quoteId: q.id, orderId });
  const selected = options.options.find(
    (p) => p.revisionId === ref.revisionId && p.priceVersionId === ref.priceVersionId,
  )!.price!;
  assert.equal(selected.rate, "");
  assert.equal(selected.confirmed, "25");
  const selection = { ...ref, kind: "quote", priceId: selected.id };
  const { fingerprint } = await previewOrderBusinessSource(pool, actor, orderId, selection);
  await adoptOrderBusinessSource(pool, actor, orderId, {
    selection,
    fingerprint,
    expectedVersion: 0,
    reason: "Synthetic",
    requestId: randomUUID(),
  });
  const lines = await line(orderId);
  assert.equal(lines[0].laborCurrency, "CNY");
  assert.equal(lines[0].salePrice, "25");
  assert.equal(projectPricingLines(actor, lines)[0].fx?.rate, "");
  assert.equal((await review(orderId)).proposal.lines[0].rate, null);
});

test("a domestic price cannot convert a retained USD estimate at the ledger identity rate", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { repo, q, r, pv, pool } = f;
  const { run } = ledgerOperations(f);
  const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id };
  const old = await run<PlanEstimateDetail>("planEstimate", ref);
  old.values!.labor.value = "3.2";
  await run("savePlanEstimate", {
    ...ref,
    expectedVersion: old.version,
    estimateVersion: old.estimateVersion,
    values: old.values,
    requestId: randomUUID(),
  });
  const original = (await repo.getById(q.id))!;
  const plan = original.quote.revisions.find((x) => x.revisionId === ref.revisionId)!.priceVersions[0];
  plan.pricingParameters.laborCurrency = "CNY";
  plan.pricingParameters.usdCnyRate = null;
  const changed = await repo.save(original.quote, original.version);
  // A freshly submitted confirmation, including an explicit lock exception,
  // cannot freeze this USD estimate without a usable conversion rate.
  await assert.rejects(confirmFixturePlan(f, changed.version), { code: "confirmation_cost_incomplete" });
  assert.deepEqual(await repo.getById(q.id), changed);
  assert.equal((await run<PlanEstimateDetail>("planEstimate", ref)).atConfirmation, null);

  // Model an already persisted historical confirmation from before the check.
  // No past cost evidence is invented. Later adjustments must keep it unknown.
  const historical = applyQuoteConfirmation(changed.quote, {
    action: "confirmation.save", expectedVersion: changed.version, revisionId: r.revisionId,
    priceVersionId: pv.id, confirmedLaborPrice: "2", confirmedGarmentPrice: "29", note: "historical",
  }, "2026-10-02T01:00:00.000Z");
  await repo.save(historical, changed.version);
  const b = await run<PlanAdjustmentBasis>("planAdjustment", ref);
  assert.equal(b.values!.pricingParameters.laborCurrency, "USD");
  const payload = { draft: singlePlan(b, "1", "25", "2026-11-20"), estimateVersion: b.estimateVersion };
  const preview = await run<FxPreviewV5>("planAdjustmentPreview", payload);
  await run("planAdjustmentPublish", { ...payload, fingerprint: preview.fingerprint, requestId: randomUUID() });
  const snapshot = await pool.query(
    "SELECT rate,total FROM quote_plan_estimate_confirmations WHERE quote_id=$1 ORDER BY seq DESC LIMIT 1",
    [q.id],
  );
  assert.deepEqual(snapshot.rows, [{ rate: null, total: null }]);
  const summary = await run<QuotePriceSummary>("priceSummary", { quoteId: q.id });
  assert.equal(summary.groups.find((g) => g.current && g.priceVersionId === pv.id)!.rows[0].estimateTotal, null);
});

test("a changed internal estimate invalidates a trial before publication and restricted readers never see costs", async (t) => {
  const context = await ledgerFixture(t),
    { pool, actor, q, r, pv } = context;
  const { run } = ledgerOperations(context);
  const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id };
  const b = await run<PlanAdjustmentBasis>("planAdjustment", ref);
  const masked = (await fxEvent(
    pool,
    { ...actor, permissions: actor.permissions.filter((p) => p !== "estimate.view") },
    { action: "v5.planAdjustment", ...ref },
  )) as PlanAdjustmentBasis;
  assert.equal("values" in masked, false);
  assert.equal("estimateVersion" in masked, false);
  const draft = singlePlan(b, "6.70", "28.80", "2026-11-01");
  const initial = { draft, estimateVersion: b.estimateVersion };
  const { fingerprint } = await run<FxPreviewV5>("planAdjustmentPreview", initial);
  await assert.rejects(run("preview", { draft }), /汇率未变化/);
  await assert.rejects(
    run("planAdjustmentPreview", { ...initial, draft: { ...draft, lines: [{ ...draft.lines[0], delta: "1" }] } }),
    /原报出价/,
  );
  const values = b.values!;
  values.labor.value = "3.3";
  await assert.rejects(run("savePlanEstimate", {
    ...ref,
    expectedVersion: b.option.version,
    estimateVersion: b.estimateVersion,
    priceId: b.option.previous.id,
    values,
    requestId: randomUUID(),
  }), { code: "quote_pricing_locked" });
  // Simulate a concurrent review from a pre-lock writer. Existing stale-preview
  // checks must still protect older clients during a rolling upgrade.
  const [saved] = (await pool.query(
    `INSERT INTO quote_plan_estimates (quote_id, revision_id, price_version_id, version, quote_version,
      source_values, estimate_values, actor_id, review_rate)
     SELECT quote_id,revision_id,price_version_id,version+1,quote_version,source_values,$4,$5,review_rate
     FROM quote_plan_estimates WHERE quote_id=$1 AND revision_id=$2 AND price_version_id=$3 AND version=$6
     RETURNING version AS "estimateVersion"`,
    [q.id, r.revisionId, pv.id, values, actor.internalUserId, b.estimateVersion],
  )).rows;
  await assert.rejects(run("planAdjustmentPublish", { ...initial, fingerprint, requestId: randomUUID() }), /方案估算已变化/);
  const fresh = { draft, estimateVersion: saved.estimateVersion };
  await assert.rejects(run("planAdjustmentPublish", { ...fresh, fingerprint, requestId: randomUUID() }), /重新预览/);
  assert.equal((await pool.query("SELECT count(*)::int n FROM quote_fx_batches")).rows[0].n, 0);
  const rechecked = await run<FxPreviewV5>("planAdjustmentPreview", fresh);
  await run("planAdjustmentPublish", { ...fresh, fingerprint: rechecked.fingerprint, requestId: randomUUID() });
  const summary = await run<QuotePriceSummary>("priceSummary", { quoteId: q.id });
  const current = summary.groups.find((g) => g.current && g.priceVersionId === pv.id)!;
  assert.equal(current.rows[0].frozenEstimate, planEstimateMetrics(values, "6.7").total);
  assert.equal(current.rows[1].frozenEstimate, null);
});
