import { purchaseReceipts, round, values, type Material, type Options } from "./tracking-values.ts";

// Only additive quantities belong in the footer. Keep the same indices as the
// ledger, including both differences and excluding the internal demand column.
export const quantityFields = [7, 9, 10, 11, 22, 12, 13, 23, 14, 15, 16, 17, 18, 19] as const;
type QuantityField = (typeof quantityFields)[number];
export type ColumnTotal = {
  known: number;
  pending: number;
  sum: number;
  short: number;
  over: number;
};
export type UnitTotal = {
  unit: string;
  count: number;
  amounts: Record<QuantityField, ColumnTotal>;
};
export type TrackingTotals = { count: number; missingUnit: number; units: UnitTotal[] };

function start(unit: string): UnitTotal {
  const amounts = {} as UnitTotal["amounts"];
  for (const j of quantityFields)
    amounts[j] = { known: 0, pending: 0, sum: 0, short: 0, over: 0 };
  return { unit, count: 0, amounts };
}

// These are column totals, never a readiness, shortage or transfer decision.
// Only aggregate the same per-line projection that the viewer is allowed to see.
export function trackingTotals(
  rows: readonly { r: Material }[],
  opt: Options,
  day: string,
): TrackingTotals {
  const groups = new Map<string, UnitTotal>();
  let missingUnit = 0;
  for (const { r } of rows) {
    if (!r.unit || r.unitMixed) {
      missingUnit++;
      continue;
    }
    const group = groups.get(r.unit) ?? start(r.unit);
    groups.set(r.unit, group);
    group.count++;
    const receipts = purchaseReceipts(r);
    const v = values(r, opt, day, receipts);
    const unverifiedInbound = r.i.some((i) => i.unit !== r.unit);
    const unverifiedPurchase = r.ps.some((p) => p.unit !== r.unit);
    const unverifiedShipment = r.b.some((b) => b.unit !== r.unit);
    for (const j of quantityFields) {
      const cell = group.amounts[j];
      if (j === 22) {
        // A missing PO is inapplicable, not a zero difference or a missing receipt.
        if (!r.ps.length && !r.incomplete) continue;
        if (receipts.difference === null) cell.pending++;
        else {
          cell.known++;
          cell.sum = round(cell.sum + receipts.difference);
          cell.short = round(cell.short + receipts.short);
          cell.over = round(cell.over + receipts.over);
        }
        continue;
      }
      const n = v[j];
      if (
        n === null || !Number.isFinite(n) || r.incomplete ||
        (j === 7 && r.demand?.issue) ||
        ((j === 9 || j === 12) && unverifiedPurchase) ||
        ((j === 10 || j === 11 || j === 13 || j === 18 || j === 23) && unverifiedInbound) ||
        (j >= 15 && j <= 19 && unverifiedShipment)
      ) {
        cell.pending++;
        continue;
      }
      cell.known++;
      if (j === 11) {
        if (n < 0) cell.short = round(cell.short - n);
        else cell.over = round(cell.over + n);
      } else cell.sum = round(cell.sum + n);
    }
  }
  return {
    count: rows.length,
    missingUnit,
    units: [...groups.values()].sort((a, b) => b.count - a.count || a.unit.localeCompare(b.unit, "zh-CN")),
  };
}
