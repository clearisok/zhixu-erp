import type { NullableNumber } from "./quote-view-model.ts";
import { canonicalDecimal } from "../../../server/quotes/decimal-projection.ts";

/** Truncate before converting an exact quote to a JS number. Never add an epsilon. */
export function truncateFinalQuoteValue(value: number | string, decimalPlaces = 1): number {
  if (!Number.isFinite(Number(value))) throw new Error("最终报价不是有效数字");
  const [whole, fraction = ""] = canonicalDecimal(String(value)).split(".");
  return Number(whole + "." + fraction.slice(0, decimalPlaces));
}

export function finalQuoteNumberText(value: number, decimalPlaces = 1): string {
  return truncateFinalQuoteValue(value, decimalPlaces).toFixed(decimalPlaces);
}

export function formatFinalGarmentPrice(value: NullableNumber, currency = "¥", decimals=1): string {
  return value === null ? "—" : `${currency}${decimals===2?value.toFixed(2):finalQuoteNumberText(value, 1)}`;
}

export function formatFinalQuoteLabel(value: NullableNumber): string | null {
  return value === null ? null : `FOB RMB ${finalQuoteNumberText(value, 1)}`;
}
