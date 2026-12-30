import assert from "node:assert/strict";
import test from "node:test";
import { confirmationIssues } from "./confirmation-readiness.js";
import { quoteSnapshotFromBrowser } from "./model.js";
import { createSyntheticQuoteFixture } from "../integration/quote-fixture.js";
import { planInputs } from "../../features/quote-center/model/plan-estimate.js";
import { sourceKey } from "../../features/quote-center/model/fx-ledger.js";
import { validException } from "../../features/quote-center/model/confirmation-readiness.js";

function example() {
  const draft = createSyntheticQuoteFixture("first-confirmation");
  const current = draft.revisions[1];
  current.baseInfo.quoteStyleNo = "example";
  current.baseInfo.styleName = "外套";
  for (const plan of current.priceVersions) {
    plan.quantity = 50;
    plan.trims = [];
    plan.confirmation = null;
    plan.fabrics.forEach(f => { f.segmentLengthCm = 130; f.netWidthCm = 160; });
  }
  const revision = quoteSnapshotFromBrowser(draft).revisions[1];
  const [a,b] = revision.priceVersions;
  const ref = { quoteId: draft.id, revisionId: revision.revisionId, priceVersionId: a.id };
  const stored = new Map(revision.priceVersions.map(p => [
    sourceKey({...ref, priceVersionId:p.id}), { values:planInputs(p), manuallyReviewed:true, estimateVersion:1 },
  ]));
  return { revision, ref, stored, a, b, issues: (first = true) => confirmationIssues(revision, ref, stored, first) };
}

test("a complete, reviewed pair with actual zero amounts can be confirmed", () => {
  const {issues} = example();
  assert.deepEqual(issues(), []);
});

test("missing dimensions block even if the other amount is calculable and reviewed", () => {
  const {issues, stored, ref, a} = example();
  a.fabrics[0].gsm = null;
  stored.get(sourceKey(ref))!.values.fabrics[1].netWidthCm = null;
  assert.deepEqual(issues().map(i => [i.page, i.field, i.blocking]), [
    ["price", "fabric.fabric-a.gsm.required", true], ["cost", "fabric.fabric-b.netWidthCm.required", true],
  ]);
});

test("brother plans are listed only on first lock, with no customer or cost details", () => {
  const {issues, stored, ref, b} = example();
  stored.delete(sourceKey({...ref, priceVersionId:b.id}));
  b.fabrics[0].segmentLengthCm = null;
  assert.deepEqual(issues().map(i => [i.planId, i.field, i.blocking]), [
    [b.id, "fabric.fabric-a.segmentLengthCm.required", false], [b.id, "review", false],
  ]);
  assert.deepEqual(issues(false), []);
});

test("a stored USD cost cannot be frozen using a domestic price's dummy exchange rate", () => {
  const {issues, stored, ref, a} = example();
  a.pricingParameters.laborCurrency = "CNY";
  stored.get(sourceKey(ref))!.values.pricingParameters.laborCurrency = "USD";
  assert.ok(issues().some(i => i.page === "cost" && i.field === "rate" && i.blocking));
});

test("a meaningful short reason is mandatory for a lock exception", () => {
  assert.ok(validException("同面料一次锁定"));
  for (const input of ["", "   ", "a".repeat(201), "abc\n123", null, true, "data:image/jpeg,foo"])
    assert.equal(validException(input), false);
});
