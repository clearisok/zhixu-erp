import type { BusinessCell, BusinessSource } from "../../features/quote-center/model/quote-business-view.js";
import { browserNumberFromExactDecimal, UnsafeServerQuoteDecimalError } from "../../features/quote-center/model/exact-decimal-view.js";
import { sourceKey } from "../../features/quote-center/model/fx-ledger.js";
import { planEstimateMetrics, type PlanEstimateInputs } from "../../features/quote-center/model/plan-estimate.js";
import { unitGap } from "../../features/quote-center/model/quote-price-summary.js";
import type { readPlanEstimates } from "./plan-estimates.js";

export type SavedEstimates = Awaited<ReturnType<typeof readPlanEstimates>>;

/** A summary selection has already been resolved to individual price records.
 * Only the list (which has no selected delivery) supplies latest published rates. */
export function planAmountsForSummary(
  source: BusinessSource,
  saved: SavedEstimates,
  latest?: ReadonlyMap<string, { rate: string }>,
  difference: boolean | "when-representable" = false,
) {
  return source.versions.map((v) => {
    const id = sourceKey({ quoteId: source.id, revisionId: source.revisionId, priceVersionId: v.id });
    const reviewed = saved.get(id);
    const plan = v.cost as PlanEstimateInputs | undefined;
    const values = reviewed?.values ?? plan;
    const rate =
      plan?.pricingParameters.laborCurrency === "USD"
        ? (latest?.get(id)?.rate ?? plan.pricingParameters.usdCnyRate ?? null)
        : null;
    const total = values ? planEstimateMetrics(values, rate).total : null;
    const confirmation = v.confirmation;
    let confirmed = difference && confirmation?.linkage !== "unknown" && confirmation?.confirmed
      ? confirmation.garment : null;
    if (confirmed != null) {
      try {
        browserNumberFromExactDecimal(confirmed, "confirmedGarment");
      } catch (error) {
        // Off-page task classification must not round an unsafe sale or prevent
        // loading unrelated quotes. Export and displayed amounts remain strict.
        if (difference !== "when-representable" || !(error instanceof UnsafeServerQuoteDecimalError)) throw error;
        confirmed = null;
      }
    }
    const gap = unitGap(confirmed, total);
    const review = total === null ? "待补" : reviewed?.manuallyReviewed ? "已复核" : "报价带入 · 未复核";
    return { id: v.id, total, gap, review, needsReview: !reviewed?.manuallyReviewed, version: reviewed?.estimateVersion ?? 0 };
  });
}

/** Compare matched pairs before constructing a range. Missing plans stay visible. */
export function estimateRange(amounts: (number | null)[]): BusinessCell {
  const present = amounts.filter((n): n is number => n !== null);
  if (!present.length) return { value: null, display: "—" };
  const min = Math.min(...present),
    max = Math.max(...present);
  if (min === max && present.length === amounts.length)
    return { value: min, display: "¥" + min.toFixed(2), numberFormat: '"¥"#,##0.00' };
  const label =
    "¥" +
    min.toFixed(2) +
    (min !== max ? "–¥" + max.toFixed(2) : "") +
    (present.length < amounts.length ? " · 部分待补" : "");
  return { value: label, display: label };
}
