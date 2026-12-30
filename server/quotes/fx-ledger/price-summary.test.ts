import assert from "node:assert/strict";
import test from "node:test";
import type { PoolClient } from "pg";
import { PERMISSION_KEYS } from "../../../features/permissions/model/permissions.js";
import { sourceKey } from "../../../features/quote-center/model/fx-ledger.js";
import type { TrustedIdentity } from "../../auth/session.js";
import { createSyntheticQuoteFixture } from "../../integration/quote-fixture.js";
import { quoteSnapshotFromBrowser } from "../model.js";
import type { Entry } from "./books.js";
import { adjusted, ordinaryPriceId, original, type Price } from "./calendar.js";
import { labelPriceGroups, projectPriceGroup } from "./price-summary.js";

const actor: TrustedIdentity = {
  permissions: [...PERMISSION_KEYS], internalUserId: "1", userId: "1", username: "test", userName: "test",
};
async function fixture() {
  const quote = quoteSnapshotFromBrowser(createSyntheticQuoteFixture("sample"));
  const revision = quote.revisions[1], plan = revision.priceVersions[0];
  plan.fabrics = [];
  plan.trims = [];
  plan.otherCosts[0].amount = "18.03";
  plan.pricingParameters = { ...plan.pricingParameters, laborCurrency: "USD", markupRate: "13", usdCnyRate: "7.1" };
  plan.labor.value = "2";
  plan.confirmation = {
    confirmedAt: "2026-01-01T00:00:00Z", confirmedGarmentPrice: "35", quotedGarmentPrice: "36.4",
    confirmedLaborPrice: "2", quotedLaborPrice: "2", note: "private",
  };
  const base = (await original({} as PoolClient, quote.id, revision, plan, null))!;
  const source = { quoteId: quote.id, revisionId: revision.revisionId, priceVersionId: plan.id };
  const entry: Entry = {
    ...source, current: true, code: quote.quoteCode, version: 1, brand: "test", brandVersion: 1, active: true, deleted: false,
    confirmed: base.confirmed, confirmedComplete: true, revision, plan, origin: base, conflict: false,
  };
  function adjust(previous: Price, rate: string, seq: number) {
    const next = adjusted(previous, {
      ...source, previousId: previous.id, version: 1, brandVersion: 1, ack: true, originHash: previous.originHash,
      confirmed: "0", confirmedOn: "2026-02-01", evidence: "secret", delta: "0.11",
    }, rate, "2026-03-01", "change-" + seq);
    next.seq = seq;
    return next;
  }
  const second = adjust(base, "7.05", 9), third = adjust(second, "6.99", 24);
  const prices = [third, base, second];
  const project = (who = actor, rows = prices) => projectPriceGroup(who, entry, rows,
    new Map([[plan.id, "0"]]), new Map([[third.id, { id: third.id, shortReason: "大货让利", seq: 52 }]]));
  return { prices, base, second, third, entry, project };
}

test("price rows use the frozen plan with markup, excluding sales offset, in date/sequence order", async () => {
  const { project, entry, base, second, third } = await fixture();
  entry.plan.otherCosts[0].amount = "400";
  const group = project();
  assert.equal(group.conflict, false);
  const [latest, replaced, first] = group.rows;
  assert.deepEqual(group.rows.map(r => r.id), [third.id, second.id, base.id]);
  assert.equal(first.until, second.startsOn);
  assert.equal(replaced.replaced, true);
  assert.equal(latest.replaced, false);
  assert.equal(latest.confirmed, "0");
  assert.equal(latest.quoteDelta, "-0.11");
  assert.equal(latest.laborCny?.toFixed(2), "15.80");
  assert.equal(latest.cost?.toFixed(2), "38.22");
  assert.equal(latest.costDelta, -0.16);
  assert.equal(latest.previousRate, "7.05");
  assert.equal(first.quoteDelta, undefined);
  assert.equal(latest.batchSeq, 52);
  assert.equal(latest.shortReason, "大货让利");
  assert.equal(replaced.shortReason, null);
  assert.equal(group.target, "0");
  assert.doesNotMatch(JSON.stringify(group), /secret|private|evidence|snapshot|originHash/);
});

test("broken chains and unavailable historical plans never borrow live inputs or compute changes", async () => {
  const { project, second } = await fixture();
  second.predecessor = "missing";
  const bad = project();
  assert.ok(bad.conflict);
  assert.ok(bad.rows.every(r => !("previousRate" in r || "costDelta" in r || "quoteDelta" in r)));
  Reflect.deleteProperty(second.snapshot, "plan");
  const row = project().rows[1];
  assert.equal(row.cost, null);
  assert.equal(row.missingSnapshot, true);
  assert.equal(row.quoted, second.quoted);
});

test("draft, original and frozen prices use the same decimal quote without rewriting an earlier publication", async () => {
  const { project, entry } = await fixture();
  const plan = entry.plan;
  plan.pricingParameters.laborCurrency = "CNY";
  plan.pricingParameters.markupRate = "15";
  plan.otherCosts = [];
  plan.labor.value = "22";
  plan.confirmation!.confirmedLaborPrice = "22";
  const snapshot = structuredClone(plan);
  const base = (await original({} as PoolClient, entry.quoteId, entry.revision, plan, null, true))!;
  assert.equal(base.quoted, "25.30");
  assert.equal(project(actor, []).rows[0].quoted, "25.30");
  assert.equal(project(actor, [{ ...base, quoted: "25.20" }]).rows[0].quoted, "25.20");
  assert.deepEqual(plan, snapshot);
  plan.pricingParameters.fxOffset = "-0.03";
  assert.equal(project(actor, []).rows[0].quoted, "25.27");
});

test("draft quotes separate missing values, partially confirmed terms, explicit zero and ordinary synthetic IDs", async () => {
  const { project, entry } = await fixture();
  entry.plan.pricingParameters.laborCurrency = "CNY";
  entry.plan.otherCosts = [];
  entry.plan.labor.value = null;
  entry.confirmedComplete = false;
  const [row] = project(actor, []).rows;
  assert.equal(row.id, ordinaryPriceId(sourceKey(entry)));
  assert.equal(row.rate, null);
  assert.equal(row.cost, null);
  assert.equal(row.quoted, null);
  assert.equal(row.confirmed, null);
  entry.plan.labor.value = "0";
  entry.confirmed = "0";
  entry.confirmedComplete = true;
  const [zero] = project(actor, []).rows;
  assert.equal(zero.quoted, "0.00");
  assert.equal(zero.confirmed, "0");
  assert.equal(zero.cost, 0);
  entry.plan.labor.value = "2";
  assert.equal(project(actor, []).rows[0].quoted, "2.20");
});

test("visible revision and plan labels disambiguate only siblings, estimates match exact source IDs", async () => {
  const { project } = await fixture();
  const group = project();
  const old = { ...group, current: false, revisionId: "old", revision: "V1", revisionShortName: "核价" };
  const active = { ...group, revision: "V2", revisionShortName: "核价" };
  const parallel = { ...active, priceVersionId: "other" };
  const source = labelPriceGroups([active, parallel, old]);
  assert.equal(active.revisionShortName, "核价 · V2");
  assert.equal(old.revisionShortName, "核价 · V1");
  assert.equal(active.shortName, group.shortName + " · 1");
  assert.equal(source("old", old.priceVersionId), "核价 · V1");
  assert.equal(source(active.revisionId, "other"), "核价 · V2 · " + group.shortName + " · 2");
  assert.equal(source(active.revisionId, "removed"), "核价 · V2");
  assert.equal(source("hidden", "other"), "");
  const legacy = { ...old, revisionShortName: "" };
  const named = { ...active, revisionShortName: "V1" };
  labelPriceGroups([named, legacy]);
  assert.equal(legacy.revisionShortName, "V1");
  assert.equal(named.revisionShortName, "V1 · V2");
});

test("permissions remove values, derived changes, reasons and history rather than masking their text", async () => {
  const { project } = await fixture();
  const onlyCost = project({ ...actor, permissions: ["quote.view", "quote.cost.view"] });
  assert.equal(onlyCost.rows.length, 1);
  assert.ok(!("target" in onlyCost));
  assert.ok(!("labor" in onlyCost.rows[0]));
  assert.ok(!("confirmed" in onlyCost.rows[0]));
  const onlySale = project({ ...actor, permissions: ["quote.view", "commercial.sale.view"] });
  assert.equal(onlySale.target, "0");
  for (const row of onlySale.rows) {
    for (const key of ["cost", "quoted", "confirmed", "quoteDelta", "costDelta", "labor", "laborCny", "markup", "other", "shortReason", "batchSeq"]) {
      assert.ok(!(key in row), key);
    }
  }
  const noRevision = project({ ...actor, permissions: actor.permissions.filter(p => p !== "quote.revision.view") });
  assert.equal(noRevision.rows[0].costDelta, -0.16);
  assert.ok(!("shortReason" in noRevision.rows[0] || "batchSeq" in noRevision.rows[0]));
});
