import { columns } from "./tracking-values.ts";

// Store stable keys, never UI labels or positional indices. Actual demand
// (index 8) is internal to the V5 ledger and has no configurable column.
const positions = new Map<string, number>([
  ["brand", 0],
  ["style", 1],
  ["name", 2],
  ["purchaseMode", 3],
  ["spec", 4],
  ["color", 5],
  ["bodyColor", 24],
  ["colorQuantity", 25],
  ["usageWithLoss", 26],
  ["unit", 6],
  ["need", 7],
  ["purchase", 9],
  ["inbound", 10],
  ["balance", 11],
  ["purchaseBalance", 22],
  ["capacity", 12],
  ["extra", 13],
  ["physicalInbound", 23],
  ["outbound", 14],
  ["shipment", 15],
  ["reserved", 16],
  ["sent", 17],
  ["remaining", 18],
  ["arrived", 19],
  ["eta", 20],
  ["supplier", 21],
]);
export const materialFields = Array.from(positions, ([id, index]) => ({
  id,
  label: columns[index],
}));
export const fieldDefaults = ["name", "color"];
export function isGarmentField(index: number) {
  return index === 24 || index === 25 || index === 26;
}
export const fieldModes = {
  常用列: [-1, 7, 9, 10, 11, 18, 19, 20],
  入库: [-1, 6, 7, 9, 10, 11, 22, 12, 13, 23, 14],
  出运: [-1, 6, 14, 15, 16, 17, 18, 19, 20],
  "全部 26 列": [...positions.values()],
};
export function fieldColumns(ids: string[], flat: boolean) {
  if (!ids.includes("name") || new Set(ids).size !== ids.length) return null;
  const cols: number[] = [];
  if (flat && !ids.includes("style")) cols.push(1);
  for (const id of ids) {
    const pos = positions.get(id);
    if (pos === undefined) return null;
    cols.push(pos);
  }
  return cols;
}
