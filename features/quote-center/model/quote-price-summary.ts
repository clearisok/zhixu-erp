import type { FxSource, QuoteOrder } from "./fx-ledger.ts";

/** Omitted fields are not authorized. A null amount was unavailable, not zero. */
export type QuotePriceRow = {
  id: string;
  startsOn: string | null;
  /** Exclusive, as in the existing price overview. */
  until: string | null;
  replaced: boolean;
  shortReason?: string | null;
  batchSeq?: number;
  currency: "USD" | "CNY";
  rate?: string | null;
  previousRate?: string | null;
  /** Current internal estimate at this price's exchange rate, and immutable evidence. */
  estimateTotal?: number | null;
  costNeedsReview?: boolean;
  frozenEstimate?: number | null;
  cost?: number | null;
  costDelta?: number | null;
  /** Frozen historical cost data missing. Other unavailable costs require verification. */
  missingSnapshot?: boolean;
  quoted?: string | null;
  quoteDelta?: string | null;
  confirmed?: string | null;
  fabric?: number | null;
  trim?: number | null;
  other?: number | null;
  labor?: string | null;
  laborCny?: number | null;
  /** Percentage points. */
  markup?: number | null;
};

export type QuotePriceGroup = FxSource & {
  current: boolean;
  estimateVersion?: number;
  pendingAdjustment?: boolean;
  revision: string;
  /** Empty for old revisions without a short name. */
  revisionShortName: string;
  name: string;
  shortName: string;
  quantity: string | null;
  target?: string | null;
  conflict: boolean;
  /** Most recent first. */
  rows: QuotePriceRow[];
};

export type QuotePriceSummary = {
  quoteId: string;
  version: number;
  limited: boolean;
  orders?: QuoteOrder[];
  /** Null means no active estimate. The estimate belongs to the quote, not to a price row. */
  estimate?: { total: number | null; source: string | null } | null;
  groups: QuotePriceGroup[];
};

/** Subtract rounded cents, keeping missing amounts distinct from zero. */
export function unitGap(amount?: string | null, estimate?: number | null) {
  if (amount == null || !amount.trim() || estimate == null) return null;
  const price = Number(amount);
  if (!Number.isFinite(price) || !Number.isFinite(estimate)) return null;
  return (Math.round((price + 1e-9) * 100) - Math.round((estimate + 1e-9) * 100)) / 100;
}
