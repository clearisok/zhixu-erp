import { sourceKey } from "../../quote-center/model/fx-ledger.ts";
import type { QuotePriceGroup, QuotePriceRow } from "../../quote-center/model/quote-price-summary.ts";
import type { PricePosition } from "../../quote-center/server/quote-board-return.ts";

export function canFold(group: QuotePriceGroup, count: number) {
  return group.rows.length > 1 && (count > 1 || group.rows.length > 4);
}

// A plan ID alone may be reused by several revisions. Only keep identities and
// display state while navigating. Resolve them again against the fresh response.
export function priceSelection(groups: QuotePriceGroup[], position?: Partial<PricePosition>) {
  const revisions = new Map(groups.map((g) => [g.revisionId, g.revisionShortName]));
  const current = groups.find((g) => g.current)?.revisionId;
  const requested = position?.revisionId;
  const revisionId =
    requested === "" || (requested && revisions.has(requested)) ? requested : (current ?? groups[0]?.revisionId ?? "");
  const plans = groups.filter((g) => !revisionId || g.revisionId === revisionId);
  const requestedPlan = position?.planKey;
  const planKey =
    requestedPlan && plans.length > 4 && plans.some((g) => sourceKey(g) === requestedPlan) ? requestedPlan : "";
  const visible = planKey ? plans.filter((g) => sourceKey(g) === planKey) : plans;
  const display = visible.map((group) => {
    const key = sourceKey(group);
    const fold = canFold(group, visible.length);
    // Another user may have added a fourth adjustment (or another plan)
    // while the original row was open on the overview.
    const restoreHistory = group.rows.some((r, i) => i > 0 && r.id === position?.rowId);
    const expanded = !fold || restoreHistory || !!position?.expanded?.includes(key);
    return { group, key, fold, expanded, rows: expanded ? group.rows : group.rows.slice(0, 1) };
  });
  const match = display.find((g) => g.rows.some((row) => row.id === position?.rowId));
  const first = display.find((g) => g.rows.length);
  const selected = match ?? first;
  const row = selected?.rows.find((r) => r.id === position?.rowId) ?? selected?.rows[0];
  const state: PricePosition = {
    revisionId,
    planKey,
    expanded: display.filter((g) => g.fold && g.expanded).map((g) => g.key),
    selectedKey: selected?.key ?? "",
    rowId: position?.rowId && !match ? "" : (row?.id ?? ""),
    scrollTop: position?.scrollTop ?? 0,
  };
  return {
    revisions,
    current,
    plans,
    display,
    state,
    selected,
    row,
    disappeared: !!position?.rowId && !match,
    compact: revisions.size === 1 && plans.length === 1 && !first?.fold,
  };
}

export function toggleHistory(selection: ReturnType<typeof priceSelection>, key: string) {
  const { state, selected } = selection;
  if (!state.expanded.includes(key)) return { ...state, expanded: [...state.expanded, key] };
  return {
    ...state,
    expanded: state.expanded.filter((k) => k !== key),
    rowId: selected?.key === key ? selected.rows[0].id : state.rowId,
  };
}

export function priceLabel(row: QuotePriceRow, group: QuotePriceGroup) {
  if (row.startsOn) return row.shortReason === undefined ? "" : row.shortReason || "未记录";
  if (group.rows.length > 1) return "原价";
  if (row.confirmed === undefined) return "当前方案";
  return row.confirmed == null ? "草稿" : "初报";
}

/** The list projection already formats each authorized value. Don't mix
 * proposals, unverified sales and confirmed amounts in one range. */
export function boardRange(plans?: { price?: string; confirmed?: string }[]) {
  if (!plans?.length) return "—";
  if (plans.some((p) => p.confirmed === "关联未核实")) return "关联未核实";
  const values = (field: "price" | "confirmed") =>
    plans.flatMap((p) => {
      const v = p[field]?.trim().replace(/,/g, "");
      return v && /^¥-?\d+(\.\d+)?$/.test(v) ? [Number(v.slice(1))] : [];
    });
  const confirmed = values("confirmed");
  const numbers = confirmed.length ? confirmed : values("price");
  if (!numbers.length) return "—";
  const lo = Math.min(...numbers),
    hi = Math.max(...numbers);
  return "¥" + lo.toFixed(2) + (lo === hi ? "" : "–¥" + hi.toFixed(2));
}

export function planState(group: QuotePriceGroup, unknown = false) {
  if (group.conflict || (unknown && group.rows.length === 1)) return "check";
  const r = group.rows[0];
  if (r?.confirmed === undefined) return "hidden";
  return r.confirmed === null ? "pending" : "confirmed";
}

/** Inputs are the quoted/confirmed price and the internal estimate at the
 * same plan and rate. An omitted or incomplete input must never look like 0. */
export function unitGap(amount?: string | null, estimate?: number | null) {
  if (amount == null || amount === "" || estimate == null) return null;
  return (Math.round((Number(amount) + 1e-9) * 100) - Math.round((estimate + 1e-9) * 100)) / 100;
}
