import type {
  CostLine,
  FabricCostLine,
  LaborCurrency,
  NullableNumber,
  OtherCostLine,
  PriceVersion,
} from "./quote-view-model";
import { canonicalDecimal } from "../../../server/quotes/decimal-projection.ts";
import { extended, total } from "./fx-ledger.ts";
import { truncateFinalQuoteValue } from "./final-quote-format.ts";

export function numberOrZero(value: NullableNumber | undefined): number {
  return value ?? 0;
}

export function costLineAmount(line: CostLine): number {
  return numberOrZero(line.usage)
    * numberOrZero(line.unitPrice)
    * (1 + numberOrZero(line.lossRate) / 100);
}

export function sumCostLines(lines: CostLine[]): number {
  return lines.reduce((total, line) => total + costLineAmount(line), 0);
}

export function otherCostAmount(line: OtherCostLine | CostLine): number {
  return "amount" in line ? numberOrZero(line.amount) : costLineAmount(line);
}

export function sumOtherCosts(lines: Array<OtherCostLine | CostLine>): number {
  return lines.reduce((total, line) => total + otherCostAmount(line), 0);
}

export function fabricGrossWidthCm(netWidthCm: NullableNumber): number {
  return numberOrZero(netWidthCm) + 5;
}

export const FABRIC_CONSUMPTION_DECIMALS = 4;

/** Decimal half-up normalization for non-negative ERP quantities. */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function normalizeFabricConsumption(value: number): number {
  return roundTo(value, FABRIC_CONSUMPTION_DECIMALS);
}

export function fabricConsumptionKg(line: Pick<FabricCostLine, "segmentLengthCm" | "netWidthCm" | "gsm" | "lossRate">): number {
  const rawConsumption = (
    numberOrZero(line.segmentLengthCm)
    * fabricGrossWidthCm(line.netWidthCm)
    * numberOrZero(line.gsm)
    / 10_000_000
  ) * (1 + numberOrZero(line.lossRate) / 100);
  return normalizeFabricConsumption(rawConsumption);
}

export function fabricConsumptionMeter(line: Pick<FabricCostLine, "segmentLengthCm" | "lossRate">): number {
  const rawConsumption = (numberOrZero(line.segmentLengthCm) / 100)
    * (1 + numberOrZero(line.lossRate) / 100);
  return normalizeFabricConsumption(rawConsumption);
}

export function fabricConsumption(line: FabricCostLine): number {
  return line.purchaseUnit === "meter"
    ? fabricConsumptionMeter(line)
    : fabricConsumptionKg(line);
}

export function fabricCostAmount(line: FabricCostLine): number {
  return fabricConsumption(line) * numberOrZero(line.unitPrice);
}

export function sumFabricCosts(lines: FabricCostLine[]): number {
  return lines.reduce((total, line) => {
    // Compatibility with V1.3 session fixtures that used the generic cost row.
    if (!("purchaseUnit" in line)) return total + costLineAmount(line as unknown as CostLine);
    return total + fabricCostAmount(line);
  }, 0);
}

export function totalPriceVersionQuantity(priceVersions: PriceVersion[]): number {
  return priceVersions.reduce((total, version) => total + numberOrZero(version.quantity), 0);
}

export function nullableTotalPriceVersionQuantity(priceVersions: PriceVersion[]): NullableNumber {
  return priceVersions.every((version) => version.quantity === null)
    ? null
    : totalPriceVersionQuantity(priceVersions);
}

/** Fixed business coefficient used only when converting USD labor to RMB. */
export const USD_LABOR_RMB_CONVERSION_FACTOR = 1.13;

export function convertedLaborRmb(value: NullableNumber, currency: LaborCurrency, usdCnyRate: NullableNumber): number {
  return currency === "USD"
    ? numberOrZero(value) * numberOrZero(usdCnyRate) * USD_LABOR_RMB_CONVERSION_FACTOR
    : numberOrZero(value);
}

/** @deprecated Prefer convertedLaborRmb; retained for existing consumers. */
export function laborCostInRmb(value: NullableNumber, currency: LaborCurrency, usdCnyRate: NullableNumber): number {
  return convertedLaborRmb(value, currency, usdCnyRate);
}

export function applyMarkup(cost: number, markupRate: NullableNumber): number {
  return cost * (1 + numberOrZero(markupRate) / 100);
}

type PriceInputs = Pick<PriceVersion, "pricingParameters" | "fabrics" | "trims" | "labor" | "otherCosts">;

const decimal = (value?: NullableNumber) => canonicalDecimal(String(numberOrZero(value)));
const multiplier = (rate: NullableNumber) => total("1", extended(decimal(rate), "0.01"));
const decimalLine = (line: CostLine) =>
  extended(extended(decimal(line.usage), decimal(line.unitPrice)), multiplier(line.lossRate));

// The established four-place fabric quantity is the only rounded input.
// Carry the remaining products and sums as decimals up to the single truncation.
function ordinaryGarmentPrice(version: PriceInputs) {
  const { laborCurrency, usdCnyRate, markupRate } = version.pricingParameters;
  const labor = decimal(version.labor.value);
  const amount = total(
    ...version.fabrics.map((line: FabricCostLine | CostLine) => "purchaseUnit" in line
      ? extended(decimal(fabricConsumption(line)), decimal(line.unitPrice)) : decimalLine(line)),
    ...version.trims.map(decimalLine),
    ...version.otherCosts.map((line: OtherCostLine | CostLine) => "amount" in line ? decimal(line.amount) : decimalLine(line)),
    laborCurrency === "USD" ? extended(extended(labor, decimal(usdCnyRate)), decimal(USD_LABOR_RMB_CONVERSION_FACTOR)) : labor,
  );
  return truncateFinalQuoteValue(extended(amount, multiplier(markupRate)));
}

export type PriceVersionMetrics = {
  fabricCost: number;
  fabricWithMarkup: number;
  trimCost: number;
  trimWithMarkup: number;
  laborInput: number;
  laborRmb: number;
  laborWithMarkup: number;
  otherCost: number;
  preMarkupTotal: number;
  /** Untruncated internal basis for estimates and FX offset calculations. */
  garmentSellingPrice: number;
  /** Customer-facing one-decimal quote, or the two-decimal FX agreement. */
  finalGarmentPrice: number;
};

export function calculatePriceVersionMetrics(
  version: PriceInputs,
): PriceVersionMetrics {
  const { laborCurrency, usdCnyRate, markupRate, fxOffset } = version.pricingParameters;
  const fabricCost = sumFabricCosts(version.fabrics);
  const trimCost = sumCostLines(version.trims);
  const otherCost = sumOtherCosts(version.otherCosts);
  const laborRmb = convertedLaborRmb(version.labor.value, laborCurrency, usdCnyRate);
  const preMarkupTotal = fabricCost + trimCost + laborRmb + otherCost;
  const raw = applyMarkup(preMarkupTotal, markupRate);
  const garmentSellingPrice = fxOffset === undefined ? raw : Number((raw + Number(fxOffset)).toFixed(2));

  return {
    fabricCost,
    fabricWithMarkup: applyMarkup(fabricCost, markupRate),
    trimCost,
    trimWithMarkup: applyMarkup(trimCost, markupRate),
    laborInput: numberOrZero(version.labor.value),
    laborRmb,
    laborWithMarkup: applyMarkup(laborRmb, markupRate),
    otherCost,
    preMarkupTotal,
    garmentSellingPrice,
    finalGarmentPrice: fxOffset === undefined ? ordinaryGarmentPrice(version) : garmentSellingPrice,
  };
}

export function copyPriceVersion(
  source: PriceVersion,
  input: { id: string; name: string; quantity: NullableNumber; description: string },
): PriceVersion {
  const cloneRows = <T extends { id: string }>(rows: T[], prefix: string): T[] => rows.map((row, index) => ({
    ...row,
    id: `${input.id}-${prefix}-${index + 1}`,
  }));
  return {
    id: input.id,
    name: input.name,
    quantity: input.quantity,
    description: input.description,
    pricingParameters: { ...source.pricingParameters },
    fabrics: cloneRows(source.fabrics, "fabric"),
    trims: cloneRows(source.trims, "trim"),
    labor: { ...source.labor },
    otherCosts: cloneRows(source.otherCosts, "other"),
    confirmation: null,
  };
}
