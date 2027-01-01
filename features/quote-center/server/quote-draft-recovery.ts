import { validateDraft, type QuoteValidationIssue } from "../model/quote-validation";
import type { QuoteRevision } from "../model/quote-view-model";
import { QuoteServerError } from "./quote-server-client";
import { quoteMasterServerClient, type QuoteMasterServerClient } from "../../basic-settings/server/quote-master-server-client";
import { browserNumberFromExactDecimal } from "../model/exact-decimal-view";
import { validDay } from "../model/fx-ledger";

// saveAggregate rejects missing usage before writing. The brand policy check is
// inside the same transaction, which rolls back before returning these codes.
// A successful first write followed by a failed estimate must still reconcile.
export function isCorrectableDraftRejection(error: unknown): error is QuoteServerError & { code: "fx_default_changed" | "trim_usage_required" } {
  if (!(error instanceof QuoteServerError) || "quoteSavedVersion" in error) return false;
  return (error.code === "fx_default_changed" && (error.status === 409 || error.status === 403))
    || (error.code === "trim_usage_required" && error.status === 400);
}

/** Match aggregate save validation across all plans. Prioritize the row already on screen. */
export function missingDraftTrim(revision: QuoteRevision, activePriceId: string, canSeeCosts: boolean): QuoteValidationIssue | undefined {
  if (!canSeeCosts || revision.baseInfo.quoteType === "processing") return undefined;
  const { issues } = validateDraft(revision);
  return issues.find(issue => issue.priceVersionId === activePriceId) ?? issues[0];
}

/** Same scope as recordSavedDefaults. Never reapply all brand materials or a sales preset. */
export function rateReviewPlans(revision: QuoteRevision, baseline: QuoteRevision) {
  const { brandId, quoteType, quoteDate } = revision.baseInfo;
  if (revision.revisionId !== baseline.revisionId || revision.readOnly || baseline.readOnly ||
    quoteType !== "distribution" || !brandId || !validDay(quoteDate) ||
    revision.confirmationSummary.confirmedCount || revision.priceVersions.some(plan => plan.confirmation)) return [];
  const brandChanged = brandId !== baseline.baseInfo.brandId;
  return revision.priceVersions.filter(plan => {
    const old = baseline.priceVersions.find(other => other.id === plan.id);
    return plan.pricingParameters.fxOffset === undefined &&
      (brandChanged || (old && plan.pricingParameters.usdCnyRate !== old.pricingParameters.usdCnyRate));
  });
}

export async function readDraftBrandRate(revision: QuoteRevision, client: Pick<QuoteMasterServerClient, "resolveDefaults"> = quoteMasterServerClient) {
  const { brandId, salespersonId, quoteDate } = revision.baseInfo;
  if (!brandId || !validDay(quoteDate)) return null;
  const result = await client.resolveDefaults(brandId, salespersonId || undefined, quoteDate);
  if (result.source?.usdCnyRate !== "brand" || typeof result.usdCnyRate !== "string") return null;
  const rate = browserNumberFromExactDecimal(result.usdCnyRate, "defaults.usdCnyRate");
  return rate > 0 ? rate : null;
}

export function applyDraftBrandRate(revision: QuoteRevision, baseline: QuoteRevision, rate: number): QuoteRevision {
  if (!Number.isFinite(rate) || rate <= 0) return revision;
  const changed = rateReviewPlans(revision, baseline).filter(plan => plan.pricingParameters.usdCnyRate !== rate);
  if (!changed.length) return revision;
  return { ...revision, priceVersions: revision.priceVersions.map(plan => changed.includes(plan)
    ? { ...plan, pricingParameters: { ...plan.pricingParameters, usdCnyRate: rate } }
    : plan) };
}
