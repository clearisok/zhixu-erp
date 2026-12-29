import type { BusinessCell, BusinessSource, CostSlice } from "../../features/quote-center/model/quote-business-view.js";
import { browserNumberFromExactDecimal, projectForBrowser } from "../../features/quote-center/model/exact-decimal-view.js";
import { sourceKey } from "../../features/quote-center/model/fx-ledger.js";
import { planEstimateMetrics, type PlanEstimateInputs } from "../../features/quote-center/model/plan-estimate.js";
import { truncateFinalQuoteValue } from "../../features/quote-center/model/final-quote-format.js";
import { nullablePriceVersionMetrics } from "../../features/quote-center/model/quote-presentation.js";
import type { readPlanEstimates } from "./plan-estimates.js";

export type SavedEstimates = Awaited<ReturnType<typeof readPlanEstimates>>;

/** A summary selection has already been resolved to individual price records.
 * Only the list (which has no selected delivery) supplies latest published rates. */
export function planAmountsForSummary(
  source: BusinessSource,
  saved: SavedEstimates,
  latest?: ReadonlyMap<string, { rate: string }>,
  difference = false,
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
    let gap: number | null = null;
    if (difference && plan && total !== null && v.confirmation?.linkage !== "unknown") {
      const quote = nullablePriceVersionMetrics(projectForBrowser(plan) as CostSlice).garmentSellingPrice;
      const offer = quote === null || plan.pricingParameters.fxOffset !== undefined ? quote : truncateFinalQuoteValue(quote);
      const price =
        v.confirmation?.confirmed && v.confirmation.garment !== null
          ? browserNumberFromExactDecimal(v.confirmation.garment, "confirmedGarment")
          : offer;
      if (price !== null) gap = Math.round((price - total) * 100) / 100;
    }
    return { id: v.id, total, gap, version: reviewed?.estimateVersion ?? 0 };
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
