import { fabricConsumption } from "../quote-center/model/quote-calculations.ts";
import type { PriceVersion } from "../quote-center/model/quote-view-model";
export function materialUsage(v: PriceVersion, color: string | null) {
  const fabrics = v.fabrics.map((l) => ({
    name: l.name,
    supplier: l.supplier,
    variant: [color, l.composition, l.netWidthCm ? l.netWidthCm + " cm" : ""]
      .filter(Boolean)
      .join(" · "),
    unit: l.purchaseUnit === "meter" ? "米" : "千克",
    usage:
      l.purchaseUnit === "kg" && (!l.netWidthCm || !l.gsm)
        ? 0
        : fabricConsumption(l),
  }));
  const trims = v.trims.map((l) => ({
    name: l.name,
    supplier: l.supplier,
    variant: [color, l.specification].filter(Boolean).join(" · "),
    unit: l.unit,
    usage: Number(l.usage) * (1 + Number(l.lossRate ?? 0) / 100),
  }));
  return [...fabrics, ...trims];
}
