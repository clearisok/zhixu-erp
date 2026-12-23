import { allowedBusinessColumns, type BusinessColumn } from "../model/quote-business-view.ts";
import type { TablePreference } from "../../../components/foundation/table-preference.ts";
export const listWidthGroups = {
  "group.brand": ["brand", "salesperson"], "group.type": ["type", "status"],
  "group.cost": ["fabricCost", "trimCost", "labor"], "group.price": ["confirmedGarment", "confirmationStatus"],
  "group.revision": ["revision", "versions"],
} as const;
export type ServerListPreferences = { defaultView?: "board" | "detail"; priceColumnsVersion?: 2; userId: string; visibleColumns: BusinessColumn[]; columnOrder: BusinessColumn[]; columnWidths: Record<string, number>; groupWidths: Record<string, number>; presentation: "original" | "fields"; widthMode: "fill" | "manual" };
const key = (id: string) => `zhixu.ui.server.quote-list.v1.${encodeURIComponent(id)}`;
export const defaultServerListColumns: BusinessColumn[] = ["styleImage", "styleIdentity", "brand", "salesperson", "type", "status", "quantity", "fabricCost", "trimCost", "labor", "garmentPrice", "confirmedGarment", "confirmationStatus", "revision", "versions", "date"];
const originalWidths: Partial<Record<BusinessColumn, number>> = { styleImage: 56, styleIdentity: 156, brand: 120, salesperson: 104, type: 80, status: 88, quantity: 72, fabricCost: 126, trimCost: 96, labor: 92, garmentPrice: 88, confirmedGarment: 112, confirmationStatus: 112, revision: 88, versions: 108, date: 80 };
export function normalizeServerListPreferences(userId: string, permissions: readonly string[], value?: unknown): ServerListPreferences {
  const allowed = allowedBusinessColumns(permissions);
  const data = value && typeof value === "object" ? value as Partial<ServerListPreferences> : {};
  const keys = (input: unknown, fallback: BusinessColumn[]) => Array.isArray(input) ? [...new Set(input.filter((k): k is BusinessColumn => allowed.includes(k)))] : fallback;
  const columnOrder = keys(data.columnOrder, [...defaultServerListColumns.filter(k => allowed.includes(k)), ...allowed.filter(k => !defaultServerListColumns.includes(k))]);
  for (const item of allowed) if (!columnOrder.includes(item)) columnOrder.push(item);
  // Old v1 objects retain their individual-field layout. No storage rewrite on read.
  const presentation = value === undefined || data.presentation === "original" ? "original" : "fields";
  const columnWidths = Object.fromEntries(allowed.map(k => { const width = data.columnWidths?.[k]; return [k, typeof width === "number" && Number.isFinite(width) ? Math.round(Math.max(56, Math.min(720, width))) : presentation === "original" ? originalWidths[k] ?? 145 : k === "styleIdentity" ? 220 : 145]; }));
  // Additive UI-only data. Old field widths are retained; reading never writes storage.
  const groupWidths = Object.fromEntries(Object.keys(listWidthGroups).flatMap(k => {
    const width = data.groupWidths?.[k];
    return typeof width === "number" && Number.isFinite(width) ? [[k, Math.round(Math.max(56, Math.min(720, width)))]] : [];
  }));
  // Only first use / an explicit reset opt in to filling the container. Existing
  // saved v1 objects have no flag and retain their exact personal pixel widths.
  const widthMode = value === undefined || data.widthMode === "fill" ? "fill" : "manual";
  const visibleColumns = keys(data.visibleColumns, defaultServerListColumns.filter(k => allowed.includes(k)));
  // Add the new price field once for the old combined layout, never for an
  // independently customized field view. Afterwards explicit hiding stays hidden.
  if (presentation === "original" && data.priceColumnsVersion !== 2 && visibleColumns.includes("confirmationStatus") && allowed.includes("confirmedGarment") && !visibleColumns.includes("confirmedGarment")) {
    visibleColumns.splice(visibleColumns.indexOf("confirmationStatus"), 0, "confirmedGarment");
  }
  return { ...(data.userId === userId && (data.defaultView === "board" || data.defaultView === "detail") ? { defaultView: data.defaultView } : {}), userId, visibleColumns, columnOrder, columnWidths, groupWidths, presentation, widthMode, priceColumnsVersion: 2 };
}
export function loadServerListPreferences(store: Pick<Storage, "getItem">, userId: string, permissions: readonly string[]): ServerListPreferences {
  try { const raw = store.getItem(key(userId)); return normalizeServerListPreferences(userId, permissions, raw ? JSON.parse(raw) : undefined); }
  catch { return normalizeServerListPreferences(userId, permissions); }
}
export function saveServerListPreferences(store: Pick<Storage, "setItem">, value: ServerListPreferences, permissions: readonly string[]) {
  const safe = normalizeServerListPreferences(value.userId, permissions, value);
  store.setItem(key(value.userId), JSON.stringify(safe)); // Only this new UI key. No Browser business repository/defaults.
  return safe;
}
export function listTablePreference(value: ServerListPreferences): TablePreference {
  return { moduleKey: "server-quote", tableKey: "quote-list", columnOrder: value.columnOrder, columnWidths: { ...value.columnWidths, ...value.groupWidths } };
}
