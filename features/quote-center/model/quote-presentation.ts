import { calculatePriceVersionMetrics } from "./quote-calculations.ts";
import { formatFinalGarmentPrice } from "./final-quote-format.ts";
import type { NullableNumber, PriceVersion, QuoteRevision } from "./quote-view-model.ts";

export type NullablePriceVersionMetrics = {
  fabricCost: NullableNumber;
  trimCost: NullableNumber;
  laborInput: NullableNumber;
  otherCost: NullableNumber;
  garmentSellingPrice: NullableNumber;
  finalGarmentPrice: NullableNumber;
  fabricWithMarkup: NullableNumber;
  trimWithMarkup: NullableNumber;
  laborRmb: NullableNumber;
  laborWithMarkup: NullableNumber;
  preMarkupTotal: NullableNumber;
};

export function nullablePriceVersionMetrics(version: Pick<PriceVersion, "pricingParameters" | "fabrics" | "trims" | "labor" | "otherCosts">): NullablePriceVersionMetrics {
  const metrics = calculatePriceVersionMetrics(version);
  const hasFabric = version.fabrics.some((line) => line.unitPrice !== null);
  const hasTrim = version.trims.some((line) => line.usage !== null && line.unitPrice !== null);
  const hasLabor = version.labor.value !== null;
  const hasOther = version.otherCosts.some((line) => line.amount !== null || (line.usage !== null && line.unitPrice !== null));
  const hasAnyCost = hasFabric || hasTrim || hasLabor || hasOther;
  return {
    fabricCost: hasFabric ? metrics.fabricCost : null,
    fabricWithMarkup: hasFabric ? metrics.fabricWithMarkup : null,
    trimCost: hasTrim ? metrics.trimCost : null,
    trimWithMarkup: hasTrim ? metrics.trimWithMarkup : null,
    laborInput: hasLabor ? metrics.laborInput : null,
    otherCost: hasOther ? metrics.otherCost : null,
    laborRmb: hasLabor ? metrics.laborRmb : null,
    laborWithMarkup: hasLabor ? metrics.laborWithMarkup : null,
    preMarkupTotal: hasAnyCost ? metrics.preMarkupTotal : null,
    garmentSellingPrice: hasAnyCost ? metrics.garmentSellingPrice : null,
    finalGarmentPrice: hasAnyCost ? metrics.finalGarmentPrice : null,
  };
}

export function formatMoney(value: NullableNumber, currency = "¥"): string {
  return value === null ? "—" : `${currency}${value.toFixed(2)}`;
}

export function summarizeValues(values: NullableNumber[], formatter: (value: number) => string = (value) => formatMoney(value)): string {
  const present = values.filter((value): value is number => value !== null);
  if (!present.length) return "—";
  const min = Math.min(...present);
  const max = Math.max(...present);
  return min === max ? formatter(min) : `${formatter(min)} – ${formatter(max)}`;
}

export function summarizeRevisionMetric(
  revision: QuoteRevision,
  selector: (metrics: NullablePriceVersionMetrics, version: PriceVersion) => NullableNumber,
  formatter: (value: number) => string = (value) => formatMoney(value),
): string {
  return summarizeValues(revision.priceVersions.map((version) => selector(nullablePriceVersionMetrics(version), version)), formatter);
}

export function summarizeGarmentPrices(revision: QuoteRevision): string {
  const values = revision.priceVersions.map(version => nullablePriceVersionMetrics(version).finalGarmentPrice);
  const precision = revision.priceVersions.some(version => version.pricingParameters.fxOffset !== undefined) ? 2 : 1;
  return summarizeValues(values, value => formatFinalGarmentPrice(value, "¥", precision));
}

export function priceVersionConfirmationLabel(version: PriceVersion): string {
  return version.confirmation ? "已确认" : "未确认";
}

export function confirmedPriceSummary(revision: QuoteRevision, field: "confirmedLaborPrice" | "confirmedGarmentPrice"): string {
  if(field==="confirmedGarmentPrice") return revision.priceVersions.flatMap(p=>p.confirmation?.confirmedGarmentPrice==null?[]:[formatMoney(p.confirmation.confirmedGarmentPrice)]).join(" / ") || "—";
  if (revision.priceVersions.length > 1) {
    const confirmed = revision.priceVersions.filter((version) => version.confirmation?.[field] !== null && version.confirmation?.[field] !== undefined).length;
    return `${confirmed}/${revision.priceVersions.length} 已确认`;
  }
  return formatMoney(revision.priceVersions[0]?.confirmation?.[field] ?? null);
}

export function quoteCostReady(v: Pick<PriceVersion, "pricingParameters" | "fabrics" | "trims" | "labor" | "otherCosts">) {
  return (
    v.labor.value !== null &&
    (v.pricingParameters.laborCurrency !== "USD" ||
      Number(v.pricingParameters.usdCnyRate) > 0) &&
    v.fabrics.every(
      (l) =>
        (!l.name && !l.unitPrice) ||
        (l.unitPrice !== null &&
          l.segmentLengthCm !== null &&
          (l.purchaseUnit === "meter" ||
            (l.gsm !== null && l.netWidthCm !== null))),
    ) &&
    v.trims.every(
      (l) =>
        (!l.name && !l.unitPrice) || (l.unitPrice !== null && l.usage !== null),
    ) &&
    v.otherCosts.every(
      (l) =>
        (!l.name && !l.unitPrice) ||
        l.amount !== null ||
        (l.unitPrice !== null && l.usage !== null),
    )
  );
}
