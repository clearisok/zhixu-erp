import { costLineAmount, fabricConsumption, fabricCostAmount } from "./quote-calculations.ts";
import type { CostSlice } from "./quote-business-view.ts";

export type ComparisonMaterial = {
  /** Opaque only within this comparison. No master or order identifiers. */
  group?: number;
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

// One registry per comparison. A material may change price or consumption
// without changing identity. Different specifications are never aligned.
export function comparisonGroups() {
  const groups = new Map<string, number>();
  return (scope: string, line: CostSlice["fabrics"][number] | CostSlice["trims"][number]) => {
    const fabric = "purchaseUnit" in line;
    const library = line.sourceLibraryItemId && (fabric || line.sourceOrigin === "library");
    if (!library && !line.lineGroupId) return undefined;
    const key = JSON.stringify([
      library ? ["library", line.sourceLibraryItemId] : ["revision", scope, line.lineGroupId],
      line.name, line.supplier,
      fabric ? ["fabric", line.composition, line.netWidthCm, line.gsm, line.purchaseUnit]
        : ["trim", line.specification, line.unit],
    ]);
    if (!groups.has(key)) groups.set(key, groups.size + 1);
    return groups.get(key);
  };
}

export function comparisonMaterials(cost: CostSlice | null, group?: ReturnType<typeof comparisonGroups>, scope?: string): Pick<Comparison, "fabrics" | "trims"> {
  if (!cost) return { fabrics: null, trims: null };
  return {
    fabrics: cost.fabrics.map((line) => {
      const measurable =
        line.segmentLengthCm != null &&
        (line.purchaseUnit === "meter" || (line.gsm != null && line.netWidthCm != null));
      return {
        ...(group && scope && { group: group(scope, line) }),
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
      ...(group && scope && { group: group(scope, line) }),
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

// A repeated candidate in any plan is ambiguous. Preserve every occurrence
// as its own row, including data received from an older server without groups.
export function comparisonRows(columns: Comparison[], key: "fabrics" | "trims") {
  const ambiguous = new Set<number>();
  for (const column of columns) {
    const seen = new Set<number>();
    for (const line of column[key] ?? []) {
      if (line.group == null) continue;
      if (seen.has(line.group)) ambiguous.add(line.group);
      seen.add(line.group);
    }
  }
  const rows = new Map<number | symbol, Map<number, ComparisonMaterial>>();
  columns.forEach((column, index) => {
    for (const line of column[key] ?? []) {
      const id = line.group == null || ambiguous.has(line.group) ? Symbol() : line.group;
      const row = rows.get(id) ?? new Map<number, ComparisonMaterial>();
      row.set(index, line);
      rows.set(id, row);
    }
  });
  return [...rows.values()];
}
