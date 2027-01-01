import assert from "node:assert/strict";
import test from "node:test";
import { createSyntheticQuoteFixture } from "../../../../server/integration/quote-fixture";
import { quoteSnapshotFromBrowser } from "../../../../server/quotes/model";
import { createQuoteMasterServerClient } from "../../../basic-settings/server/quote-master-server-client";
import { getDefaultRevision } from "../../model/quote-view-model";
import { applyDraftBrandRate, isCorrectableDraftRejection, missingDraftTrim, rateReviewPlans, readDraftBrandRate } from "../quote-draft-recovery";
import { createQuoteEditorPersistence } from "../quote-editor-persistence";
import { createQuoteServerClient, QuoteServerError, quoteServerClient } from "../quote-server-client";
import { createQuoteServerEditorAdapter } from "../quote-server-editor-adapter";
import { createQuoteServerRepository } from "../quote-server-repository";

test("品牌默认汇率变更后，保留各方案及原版本，用户核对并主动再保存", async () => {
  const quote = createSyntheticQuoteFixture("changed-rate");
  const original = getDefaultRevision(quote);
  for (const plan of original.priceVersions) for (const line of plan.trims) line.usage = 1;
  const versions: number[] = [];
  const client = createQuoteServerClient({
    async fetchImpl(_url, init) {
      assert.equal(init?.method, "PUT");
      const payload = JSON.parse(String(init.body));
      versions.push(payload.expectedVersion);
      const plan = payload.quote.revisions.at(-1).priceVersions[1];
      if (plan.pricingParameters.usdCnyRate !== "6.3") {
        return Response.json({ error: { code: "fx_default_changed", message: "该报价日品牌汇率为 6.3" } }, { status: 409 });
      }
      return Response.json({ quote: { quote: { ...quoteSnapshotFromBrowser(quote), ...payload.quote }, version: 8 } });
    },
  });
  const adapter = createQuoteServerEditorAdapter(createQuoteServerRepository(client));
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, adapter);
  const draft = structuredClone(quote);
  const revision = getDefaultRevision(draft);
  revision.priceVersions[0].trims[0].usage = 2.5;
  revision.priceVersions[1].pricingParameters.usdCnyRate = 6.5;
  await assert.rejects(persistence.save(draft), isCorrectableDraftRejection);
  assert.deepEqual(versions, [7]);
  assert.equal(persistence.getVersion(), 7);
  assert.deepEqual(persistence.getBaseline(), quote);
  const defaultsClient = createQuoteMasterServerClient({
    async fetchImpl(url, init) {
      assert.equal(init?.cache, "no-store");
      const expected = new URLSearchParams({ brandId: revision.baseInfo.brandId, salespersonId: revision.baseInfo.salespersonId,
        quoteDate: revision.baseInfo.quoteDate! });
      assert.equal(url, "/api/v1/quote-settings/resolved-defaults?" + expected);
      return Response.json({ defaults: { usdCnyRate: "6.3", source: { usdCnyRate: "brand" }, trims: [], otherCost: null } });
    },
  });
  const rate = await readDraftBrandRate(revision, defaultsClient);
  assert.equal(rate, 6.3);
  assert.equal(revision.priceVersions[1].pricingParameters.usdCnyRate, 6.5);
  const corrected = applyDraftBrandRate(revision, original, rate);
  assert.equal(corrected.priceVersions[0], revision.priceVersions[0]);
  assert.equal(corrected.priceVersions[1].pricingParameters.usdCnyRate, 6.3);
  assert.equal(corrected.priceVersions[1].trims, revision.priceVersions[1].trims);
  assert.equal(corrected.priceVersions[1].otherCosts, revision.priceVersions[1].otherCosts);
  draft.revisions[draft.revisions.indexOf(revision)] = corrected;
  assert.deepEqual(versions, [7]);
  const saved = await persistence.save(draft);
  assert.deepEqual(versions, [7, 7]);
  assert.equal(saved.expectedVersion, 8);
  assert.deepEqual(saved.quote.revisions.at(-1)?.priceVersions, corrected.priceVersions);
  assert.deepEqual(saved.quote.revisions.at(-1)?.baseInfo, corrected.baseInfo);
});

test("仅处理该报价日的品牌汇率，禁止套用个人或系统默认值、已锁定方案及调价历史", async () => {
  const baseline = getDefaultRevision(createSyntheticQuoteFixture("rate-scope"));
  const draft = structuredClone(baseline);
  assert.deepEqual(rateReviewPlans(draft, baseline), []);
  draft.baseInfo.brandId = "new-brand";
  assert.equal(rateReviewPlans(draft, baseline).length, 2);
  draft.priceVersions[1].pricingParameters.fxOffset = "0.02";
  assert.deepEqual(rateReviewPlans(draft, baseline), [draft.priceVersions[0]]);
  for (const locked of [
    { ...draft, readOnly: true },
    { ...draft, revisionId: "another" },
    { ...draft, confirmationSummary: { confirmedCount: 1, totalCount: 2 } },
    { ...draft, baseInfo: { ...draft.baseInfo, quoteDate: null } },
  ]) assert.equal(applyDraftBrandRate(locked, baseline, 6.4), locked);
  assert.equal(applyDraftBrandRate(draft, baseline, 0), draft);
  const client = (source: string, usdCnyRate: string) => createQuoteMasterServerClient({
    async fetchImpl() { return Response.json({ defaults: { usdCnyRate, source: { usdCnyRate: source } } }); },
  });
  assert.equal(await readDraftBrandRate(draft, client("system", "6")), null);
  assert.equal(await readDraftBrandRate(draft, client("salesperson", "6")), null);
  assert.equal(await readDraftBrandRate(draft, client("brand", "0")), null);
  await assert.rejects(readDraftBrandRate(draft, client("brand", "6.300000000000000000001")));
});

test("切换前优先提示当前方案缺用量的辅料，其他方案同样校验，0 和加工报价不误拦", () => {
  const revision = getDefaultRevision(createSyntheticQuoteFixture("missing-usage"));
  const [first, active] = revision.priceVersions;
  const before = structuredClone(revision);
  const issue = missingDraftTrim(revision, active.id, true);
  assert.equal(issue?.priceVersionId, active.id);
  assert.equal(issue?.target, "trim-costs");
  assert.equal(issue?.code, "trim." + active.trims[0].id + ".usage.required");
  assert.deepEqual(revision, before);
  assert.equal(missingDraftTrim(revision, active.id, false), undefined);
  assert.equal(missingDraftTrim({ ...revision, baseInfo: { ...revision.baseInfo, quoteType: "processing" } }, active.id, true), undefined);
  Reflect.deleteProperty(active.trims[0], "usage");
  assert.equal(missingDraftTrim(revision, active.id, true)?.code, issue?.code);
  for (const line of active.trims) line.usage = 0;
  assert.equal(missingDraftTrim(revision, active.id, true)?.priceVersionId, first.id);
  for (const line of first.trims) line.usage = 1;
  assert.equal(missingDraftTrim(revision, active.id, true), undefined);
});

test("仅明确拒绝的草稿校验允许修正，网络、身份、并发和部分写入继续拦截", async () => {
  assert.ok(isCorrectableDraftRejection(new QuoteServerError(400, "trim_usage_required", "missing")));
  assert.ok(isCorrectableDraftRejection(new QuoteServerError(403, "fx_default_changed", "override denied")));
  for (const error of [
    new QuoteServerError(409, "quote_version_conflict", "stale"),
    new QuoteServerError(403, "forbidden", "denied"),
    new QuoteServerError(500, "fx_default_changed", "unexpected"),
    Object.assign(new Error("connection lost"), { status: 409, code: "fx_default_changed" }),
  ]) assert.equal(isCorrectableDraftRejection(error), false);

  const quote = createSyntheticQuoteFixture("partial-save");
  const draft = structuredClone(quote);
  getDefaultRevision(draft).baseInfo.note = "Change in first write";
  draft.activeEstimateCost!.labor.value = 2;
  let attempts = 0;
  const persistence = createQuoteEditorPersistence({ quote, expectedVersion: 7 }, {
    async load() { throw new Error("unused"); },
    async save(target, version) { attempts++; return { quote: target, expectedVersion: version + 1 }; },
  }, { ...quoteServerClient, async estimateWorkflow() { throw new QuoteServerError(409, "fx_default_changed", "second step"); } });
  await assert.rejects(persistence.save(draft), (error: unknown) =>
    error instanceof QuoteServerError && "quoteSavedVersion" in error && !isCorrectableDraftRejection(error));
  assert.equal(persistence.getVersion(), 8);
  await assert.rejects(persistence.save(draft));
  assert.equal(attempts, 1);
});
