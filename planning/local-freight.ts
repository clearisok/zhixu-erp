import { round } from "./model.ts";
import type { Advice } from "./shipping.ts";

// Keep the solver's day-by-day allocations for replay and export. Only combine
// dispatches that can actually move together. Never merge two garment lines.
export function identifyLots(lines: Advice[]) {
  const keys = new Map<string, string>();
  for (const line of lines) {
    if (line.status !== "建议") continue;
    const key = JSON.stringify([
      line.material,
      line.order,
      line.mode,
      line.depart,
      line.eta,
    ]);
    if (!keys.has(key)) keys.set(key, line.material + "-" + (keys.size + 1));
    line.batch = keys.get(key)!;
  }
}
// Keep the first (tightest) need's deadlines and pre-dispatch availability.
// Every part of the lot is still available in the detail panel.
export function freightSummary(lines: Advice[]) {
  const lots = new Map<string, Advice>(),
    list: Advice[] = [];
  for (const line of lines) {
    if (line.status !== "建议") {
      list.push(line);
      continue;
    }
    const existing = lots.get(line.batch);
    if (!existing) {
      const item = { ...line };
      lots.set(line.batch, item);
      list.push(item);
    } else {
      existing.qty = round(existing.qty + line.qty);
      existing.cost =
        existing.cost === null || line.cost === null
          ? null
          : round(existing.cost + line.cost);
    }
  }
  return list;
}
