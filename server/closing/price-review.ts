import type { ClosingYearAmount } from "./annual-model.js";
import type { ClosingPriceView } from "./basis-model.js";

/** The order's adopted commercial revision and the versions used by the
 * month's financial allocations. This is never an instruction to reprice. */
export type PriceReviewEvidence = {
  currentVersion: number | null;
  salesVersion: number | null;
  workVersion: number | null;
  saleReason: string | null;
  workReason: string | null;
  saleReference: string | null;
};

type ReviewItem = {
  garmentSale: ClosingYearAmount;
  processing: ClosingYearAmount;
  issues: string[];
  priceReview?: PriceReviewEvidence;
};

export function priceEvidence(currentVersion: number | null, price?: ClosingPriceView): PriceReviewEvidence {
  const sale = price?.garmentSale, work = price?.workPrice;
  return {
    currentVersion, salesVersion: null, workVersion: null,
    saleReason: sale?.visibility === "allowed" ? sale.eligibility.reason : null,
    workReason: work?.visibility === "allowed" ? work.eligibility.reason : null,
    saleReference: null,
  };
}

export function priceReviewReasons(item: ReviewItem, channel: "sales" | "work", taxMissing: boolean) {
  const sale = channel === "sales";
  const amount = sale ? item.garmentSale : item.processing;
  if (amount.visibility === "restricted" || amount.state === "not_applicable") return [];
  const evidence = item.priceReview;
  const prior = sale ? evidence?.salesVersion : evidence?.workVersion;
  const reasons = new Set<string>(item.issues);
  if (amount.state === "blocked") reasons.add(amount.reason);
  const reason = sale ? evidence?.saleReason : evidence?.workReason;
  if (reason) reasons.add(reason);
  if (sale && taxMissing) reasons.add("period_tax_required");
  if (prior != null && prior !== evidence?.currentVersion) {
    reasons.add(evidence?.currentVersion == null ? "commercial_not_adopted" : "commercial_version_changed");
  }
  return [...reasons];
}

export function needsPriceReview(item: ReviewItem, taxMissing: boolean) {
  return priceReviewReasons(item, "sales", taxMissing).length > 0
    || priceReviewReasons(item, "work", taxMissing).length > 0;
}
