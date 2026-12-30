import type { ServerQuote } from "../../../server/quotes/decimal-projection.ts";
import type { FxSource } from "./fx-ledger.ts";
import type { PriceVersion } from "./quote-view-model.ts";
import { projectForBrowser, UnsafeServerQuoteDecimalError } from "./exact-decimal-view.ts";
import { applyMarkup } from "./quote-calculations.ts";
import { nullablePriceVersionMetrics, quoteCostReady } from "./quote-presentation.ts";

type Plan = ServerQuote["revisions"][number]["priceVersions"][number];
export type PlanEstimateInputs = Pick<Plan, "fabrics" | "trims" | "labor" | "otherCosts" | "pricingParameters">;
export type PlanEstimateRevision = {
  estimateVersion: number;
  createdAt: string;
  values: PlanEstimateInputs;
};
export type PlanEstimateDetail = FxSource & {
  version: number;
  estimateVersion: number;
  priceId: string;
  rate: string | null;
  values: PlanEstimateInputs;
  source: PlanEstimateInputs;
  sourceChanged: boolean;
  history: PlanEstimateRevision[];
  canEdit: boolean;
  manuallyReviewed?: boolean;
  canExport?: boolean;
  confirmationVersion?: number;
  atConfirmation?: PlanEstimateInputs | null;
};

/** Internal costs never include the commercial price correction. */
export function planInputs(plan: PlanEstimateInputs): PlanEstimateInputs {
  const { fabrics, trims, labor, otherCosts, pricingParameters } = structuredClone(plan);
  delete pricingParameters.fxOffset;
  return { fabrics, trims, labor, otherCosts, pricingParameters };
}

/** Keep the live cost step and stored estimates on the same half-cent rule. */
export function estimatedTotal(preMarkup: number | null, markup: number | null) {
  if (preMarkup == null) return null;
  const cents = applyMarkup(preMarkup, markup) * 100;
  return Number.isFinite(cents) ? Math.round(cents + Math.abs(cents) * Number.EPSILON) / 100 : null;
}

/** Use the quote calculator, preserving exact stored values. Null indicates an
 * unverified or incomplete amount and must not be displayed as zero. */
export function planEstimateMetrics(values: PlanEstimateInputs, rate: string | null) {
  const empty = { total: null, laborCny: null, fabric: null, trim: null, other: null };
  const inputs = planInputs(values);
  const usd = inputs.pricingParameters.laborCurrency === "USD";
  if (usd) inputs.pricingParameters.usdCnyRate = rate;
  try {
    const v = projectForBrowser(inputs) as Pick<PriceVersion, keyof PlanEstimateInputs>;
    const m = nullablePriceVersionMetrics(v);
    // Scale the floating-point tolerance with the amount so a half cent
    // (for example 14.90 + 3 × 6.50 × 1.13) rounds to 36.94, not 36.93.
    const total = (!usd || Number(rate) > 0) && quoteCostReady(v)
      ? estimatedTotal(m.preMarkupTotal, v.pricingParameters.markupRate)
      : null;
    const result = {
      total,
      laborCny: usd && !(Number(rate) > 0) ? null : m.laborRmb,
      fabric: m.fabricCost,
      trim: m.trimCost,
      other: m.otherCost,
    };
    return Object.values(result).every((x) => x === null || Number.isFinite(x)) ? result : empty;
  } catch (error) {
    if (error instanceof UnsafeServerQuoteDecimalError) return empty;
    throw error;
  }
}
