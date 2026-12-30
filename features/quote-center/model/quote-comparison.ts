import { costLineAmount, fabricConsumption, fabricCostAmount } from "./quote-calculations.ts";
import type { CostSlice } from "./quote-business-view.ts";

export type ComparisonMaterial = {
  name: string;
  detail: string;
  unit: string;
  usage: number | null;
  loss: number | null;
  price: number | null;
  amount: number | null;
};
export type Comparison = {
  title: string;
  subtitle: string;
  styleName: string;
  brand: string;
  quantity: string | null;
  costReview?: string;
  unitGap?: number | null;
  cells: (string | null | undefined)[];
  fabrics: ComparisonMaterial[] | null;
  trims: ComparisonMaterial[] | null;
};

export function comparisonMaterials(cost: CostSlice | null): Pick<Comparison, "fabrics" | "trims"> {
  if (!cost) return { fabrics: null, trims: null };
  return {
    fabrics: cost.fabrics.map((line) => {
      const measurable =
        line.segmentLengthCm != null &&
        (line.purchaseUnit === "meter" || (line.gsm != null && line.netWidthCm != null));
      return {
        name: line.name,
        detail: line.composition,
        unit: line.purchaseUnit === "meter" ? "米" : "kg",
        usage: measurable ? fabricConsumption(line) : null,
        loss: line.lossRate,
        price: line.unitPrice,
        amount: measurable && line.unitPrice != null ? fabricCostAmount(line) : null,
      };
    }),
    trims: cost.trims.map((line) => ({
      name: line.name,
      detail: line.specification,
      unit: line.unit,
      usage: line.usage,
      loss: line.lossRate,
      price: line.unitPrice,
      amount: line.usage != null && line.unitPrice != null ? costLineAmount(line) : null,
    })),
  };
}
