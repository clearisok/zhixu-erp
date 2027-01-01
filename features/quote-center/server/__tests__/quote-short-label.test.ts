import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeShortLabel, shortLabelLength } from "../../model/quote-short-label";
import { createServerQuoteDraft } from "../../../../server/quotes/draft";
import { applyQuoteVersionCommand, parseQuoteVersionCommand, preserveVersionLabels } from "../../../../server/quotes/version-workflows";
import { projectQuoteResponse } from "../../../../server/quotes/quote-response";
import type { TrustedIdentity } from "../../../../server/auth/session";

const actor: TrustedIdentity = { internalUserId: "1", userId: "synthetic", username: "test", userName: "tester",
  permissions: ["quote.view", "quote.cost.view", "quote.edit"] };
const identity = { id: () => "created", actor: actor.userName, now: "2026-12-28T00:00:00Z" };
const first = { quoteId: "synthetic", revisionId: "revision", priceVersionId: "base", quoteCode: "QT-TEST" };
const plan = { action: "price.create", expectedVersion: 1, revisionId: "revision", priceVersionId: "base",
  name: "客户价格方案全名", quantity: "0", description: "详细说明" } as const;

test("short labels use NFC, trimmed grapheme clusters and visible characters", () => {
  assert.equal(normalizeShortLabel("  e\u0301款  "), "é款");
  assert.equal(shortLabelLength("   A 1👩🏽‍💻款 "), 5);
  assert.equal(normalizeShortLabel("   A 1👩🏽‍💻款 "), "A 1👩🏽‍💻款");
  assert.equal(normalizeShortLabel("👨‍👩‍👧‍👦"), "👨‍👩‍👧‍👦");
  assert.equal(shortLabelLength("大货批量让利"), 6);
  for (const invalid of ["", "   ", "大货批量让利", "abc 12", "\u200B", "\u0301", "A\u200DB", "款\u202E", "\u0000", "款\n号", 0, null, {}])
    assert.equal(normalizeShortLabel(invalid), "");
});

test("only Next distribution creation accepts labels, retaining customer names and previous snapshots", t => {
  const prior = { WEAVEOPS_NEXT_DIRECT: process.env.WEAVEOPS_NEXT_DIRECT, WEAVEOPS_FX_LEDGER: process.env.WEAVEOPS_FX_LEDGER };
  t.after(() => {
    for (const key of ["WEAVEOPS_NEXT_DIRECT", "WEAVEOPS_FX_LEDGER"] as const) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  });
  delete process.env.WEAVEOPS_NEXT_DIRECT;
  delete process.env.WEAVEOPS_FX_LEDGER;
  const plain = createServerQuoteDraft(first, actor, new Date(identity.now));
  assert.ok(!Object.hasOwn(plain.revisions[0], "shortName"));
  assert.throws(() => parseQuoteVersionCommand({ ...plan, shortName: "加绣花" }));
  assert.doesNotThrow(() => applyQuoteVersionCommand(plain, plan, identity));

  process.env.WEAVEOPS_FX_LEDGER = "1";
  const processing = createServerQuoteDraft(first, actor, new Date(identity.now), "processing");
  assert.ok(!Object.hasOwn(processing.revisions[0].priceVersions[0], "shortName"));
  assert.doesNotThrow(() => applyQuoteVersionCommand(processing, plan, identity));
  assert.throws(() => applyQuoteVersionCommand(processing, { ...plan, shortName: "绣花" }, identity));

  const draft = createServerQuoteDraft(first, actor, new Date(identity.now));
  const revision = draft.revisions[0];
  assert.equal(revision.shortName, "初报");
  assert.equal(revision.priceVersions[0].shortName, "基础价");
  Object.assign(revision.baseInfo, { brandId: "brand", salespersonId: "person", quoteStyleNo: "style", styleName: "example" });
  revision.priceVersions[0].quantity = "0";
  revision.priceVersions[0].labor.value = "0";
  for (const shortName of [null, 3, "\t", "名\u200B称", "大货批量让利"])
    assert.throws(() => parseQuoteVersionCommand({ ...plan, shortName }));
  assert.throws(() => parseQuoteVersionCommand({ ...plan, action: "price.update", shortName: "新简称" }));
  assert.throws(() => applyQuoteVersionCommand(draft, plan, identity));
  const copy = applyQuoteVersionCommand(draft, parseQuoteVersionCommand({ ...plan, shortName: "  加绣花 " }), identity);
  assert.equal(copy.revisions[0].priceVersions[1].shortName, "加绣花");
  assert.equal(copy.revisions[0].priceVersions[1].name, plan.name);
  assert.equal(revision.priceVersions.length, 1);
  const create = { action: "revision.create", expectedVersion: 2, sourceRevisionId: revision.revisionId,
    reason: "面料价格变化", note: "合成样例" } as const;
  assert.throws(() => applyQuoteVersionCommand(copy, create, identity));
  const next = applyQuoteVersionCommand(copy, parseQuoteVersionCommand({ ...create, shortName: "换面料" }), identity);
  assert.equal(next.revisions[1].revisionLabel, "V2");
  assert.equal(next.revisions[1].shortName, "换面料");
  assert.equal(next.revisions[1].priceVersions[1].shortName, "加绣花");
  assert.equal(next.revisions[0].shortName, "初报");
  const view = projectQuoteResponse(actor, { quote: next, version: 3 }).quote;
  assert.ok(!Object.hasOwn(view.revisions[0], "shortName"));
  assert.ok(!Object.hasOwn(view.revisions[0].priceVersions[1], "shortName"));
  assert.equal(view.revisions[1].shortName, "换面料");

  const oldClient = structuredClone(next);
  for (const r of oldClient.revisions) {
    delete r.shortName;
    for (const p of r.priceVersions) delete p.shortName;
  }
  preserveVersionLabels(oldClient, next, false);
  assert.deepEqual(oldClient, next);
  const forged = structuredClone(next);
  forged.revisions[1].priceVersions[0].shortName = "偷换";
  assert.throws(() => preserveVersionLabels(forged, next, true));
  const omittedPlan = structuredClone(next);
  omittedPlan.revisions[1].priceVersions.pop();
  assert.throws(() => preserveVersionLabels(omittedPlan, next, true));
  assert.throws(() => preserveVersionLabels(next, copy, true));
  assert.throws(() => preserveVersionLabels(copy, draft, true));
});
