import type { BusinessColumn } from "../model/quote-business-view.ts";
import type { ServerListPreferences } from "./list-preferences.ts";
import { listWidthGroups } from "./list-preferences.ts";
import type { TablePreference } from "../../../components/foundation/table-preference.ts";

const groups: readonly BusinessColumn[][] = [["brand", "salesperson"], ["type", "status"], ["fabricCost", "trimCost", "labor"], ["confirmedGarment", "confirmationStatus"], ["revision", "versions"]];
export function presentedWidthKey(preferences: ServerListPreferences, key: BusinessColumn): string {
  return preferences.presentation === "original" ? Object.entries(listWidthGroups).find(([, fields]) => (fields as readonly string[]).includes(key))?.[0] ?? key : key;
}
// Keep all approved grouped columns visible with estimate and target present.
const compactWidths: Partial<Record<BusinessColumn, number>> = {
  brand: 68, type: 100, quantity: 56, fabricCost: 88, garmentPrice: 72,
  confirmedGarment: 78, revision: 66, date: 100,
};
export function presentedMinWidth(key: BusinessColumn, fields: BusinessColumn[], grouped = false): number {
  if (grouped && compactWidths[key]) return compactWidths[key];
  return key === "styleImage" ? 56 : key === "styleIdentity" ? 80 : key === "quote" ? 180 : key === "quantity" ? 72 : key === "type" || key === "date" ? 80 : fields.includes("fabricCost") ? 126 : fields.includes("confirmedGarment") ? 138 : 88;
}
export function presentedWidth(preferences: ServerListPreferences, key: BusinessColumn): number {
  return preferences.groupWidths[presentedWidthKey(preferences, key)] ?? preferences.columnWidths[key];
}
export type PresentedColumn = { key: BusinessColumn; fields: BusinessColumn[] };
/** Presentation only. Every child must be explicitly visible and already authorized. */
export function presentedListColumns(preferences: ServerListPreferences): PresentedColumn[] {
  const visible = preferences.columnOrder.filter(key => preferences.visibleColumns.includes(key));
  const consumed = new Set<BusinessColumn>();
  return visible.flatMap(key => {
    if (consumed.has(key)) return [];
    const group = preferences.presentation === "original" ? groups.find(items => items.includes(key)) : undefined;
    const fields = group ? visible.filter(item => group.includes(item)) : [key];
    fields.forEach(item => consumed.add(item));
    return [{ key, fields }];
  });
}
export function presentedTablePreference(preferences: ServerListPreferences): TablePreference {
  return { moduleKey: "server-quote", tableKey: "quote-list", columnOrder: presentedListColumns(preferences).map(column => column.key), columnWidths: Object.fromEntries(presentedListColumns(preferences).map(column => [column.key, presentedWidth(preferences, column.key)])) };
}
/** Server Quote opt-in only: distribute unused space as real pixel widths.
 * A user's first resize materializes this full map, so neighbours never shrink.
 * No writes on measurement; legacy preferences and Foundation defaults unchanged.
 */
export function fittedPresentedTablePreference(preferences: ServerListPreferences, containerWidth: number, auxiliaryWidth = 104): TablePreference {
  const table = presentedTablePreference(preferences);
  if (preferences.widthMode !== "fill" || !Number.isFinite(containerWidth) || containerWidth <= 0) return table;
  const columns = presentedListColumns(preferences);
  for (const {key, fields} of columns) {
    const readable = key === "type" || key === "status" ? 100 : key === "date" ? 110 : fields.includes("versions") ? 128 : 0;
    table.columnWidths[key] = Math.max(table.columnWidths[key], presentedMinWidth(key, fields), readable);
  }
  const target = Math.floor(containerWidth - auxiliaryWidth);
  // Only automatic defaults adapt downwards; saved/manual pixels never enter here.
  const floor = ({ key, fields }: PresentedColumn) => Math.max(presentedMinWidth(key, fields), key === "styleIdentity" ? 144 : key === "type" || key === "status" || key === "date" ? 100 : 0);
  let excess = Object.values(table.columnWidths).reduce((sum, width) => sum + width, 0) - target;
  const shrinkTo = (minimum: (column: PresentedColumn) => number) => {
    while (excess > 0) {
      const shrinking = columns.filter(column => table.columnWidths[column.key] > minimum(column));
      if (!shrinking.length) break;
      const step = Math.max(1, Math.floor(excess / shrinking.length));
      for (const column of shrinking) {
        const remove = Math.min(step, table.columnWidths[column.key] - minimum(column), excess);
        table.columnWidths[column.key] -= remove; excess -= remove;
      }
    }
  };
  shrinkTo(floor);
  if (preferences.presentation === "original") {
    shrinkTo(({key,fields}) => presentedMinWidth(key,fields,true));
  }
  let remainder = Math.max(0, target - Object.values(table.columnWidths).reduce((sum, width) => sum + width, 0));
  const content = columns.filter(column => !["styleImage", "quantity"].includes(column.key));
  while (remainder > 0) {
    const growing = content.filter(column => table.columnWidths[column.key] < 720);
    if (!growing.length) break;
    const step = Math.max(1, Math.floor(remainder / growing.length));
    for (const column of growing) {
      const add = Math.min(step, 720 - table.columnWidths[column.key], remainder);
      table.columnWidths[column.key] += add; remainder -= add;
    }
  }
  return table;
}
/** Expand a user-initiated group move; never drop hidden fields or child widths. */
export function applyPresentedTablePreference(preferences: ServerListPreferences, next: TablePreference): ServerListPreferences {
  const columns = presentedListColumns(preferences);
  const ordered = next.columnOrder.flatMap(key => columns.find(column => column.key === key)?.fields ?? []);
  for (const key of preferences.columnOrder) if (!ordered.includes(key)) ordered.push(key);
  const columnWidths = { ...preferences.columnWidths };
  const groupWidths = { ...preferences.groupWidths };
  for (const column of columns) {
    const width = next.columnWidths[column.key];
    if (typeof width === "number" && Number.isFinite(width)) {
      const widthKey = presentedWidthKey(preferences, column.key);
      if (widthKey.startsWith("group.")) groupWidths[widthKey] = width;
      else columnWidths[widthKey] = width;
    }
  }
  return { ...preferences, widthMode: "manual", columnOrder: ordered, columnWidths, groupWidths };
}
