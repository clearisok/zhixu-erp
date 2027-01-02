import { factoryDate } from "./line-board-display.js";
import { continuity } from "./line-continuity.js";
import { iso, validDate, workday, whole, stockQty, nextStockQty, type Stock, type Check } from "./planning-stock.js";

export type Curve = { now: number | null; steps: { date: string; qty: number }[] };
export type Evidence = Curve & {
  asOf: string;
  source: string;
  q: number;
  issue: string;
  limit: string;
  // A measured shortage is an upper bound even if some other materials are unknown.
  shortage: string;
  partial?: Curve;
  allocation?: string;
};
export type Verdict = "ready" | "review" | "gap";
export type Gate = {
  e: Evidence;
  kind: Verdict;
  floor: string;
  explain: string;
  need: number;
  daily: number;
  q: number;
  manual: boolean;
};

const display = (n: number) => n.toLocaleString("zh-CN");
const md = (d: string) => d.slice(5).replace("-", "/");
export function enough(c: Curve, start: string, daily: number, q: number) {
  const t = continuity(start, daily, q, c.now, c.steps);
  return !!t.finish && t.atStart !== null && t.atStart >= t.need && !t.gap && t.covered !== null && t.covered >= q;
}
// A later opening never reduces available supply. Search the first working day
// covering both the three-shift threshold and every subsequent production day.
export function firstHandoff(c: Curve, daily: number, q: number) {
  if (!whole(daily) || !whole(q) || c.now === null) return "";
  const ok = (date: string) => enough(c, date, daily, q);
  if (ok(factoryDate())) return factoryDate();
  const end = c.steps.reduce((s, t) => (s < t.date && validDate(t.date) ? t.date : s), factoryDate());
  if (end === factoryDate() || end > "9999-12-30" || !ok(end)) return "";
  let low = Date.parse(factoryDate()) / 86400000,
    high = Date.parse(end) / 86400000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (ok(iso(mid * 86400000))) high = mid;
    else low = mid + 1;
  }
  return workday(iso(low * 86400000), 0);
}
export function evaluate(
  evidence: Evidence,
  daily: number,
  q: number,
  override: Stock | undefined,
  split: boolean,
  unresolved: string,
) {
  let e = evidence;
  const qty = stockQty(override?.qty ?? ""),
    manual = qty !== null && !split;
  if (split || (!manual && e.q !== q)) {
    e = { ...e, now: null, steps: [], partial: undefined, issue: "分段用量待核", shortage: "", limit: "" };
  } else if (manual) {
    const next = override!.next,
      remaining = nextStockQty(override!);
    const steps =
      validDate(next) && next >= factoryDate() && next <= "9999-12-30" && remaining !== null
        ? [{ date: next, qty: qty + remaining }]
        : [];
    const issue = qty < q && !steps.length ? (next && next < factoryDate() ? "续料已过期未核" : "续料日期或数量待核") : "";
    e = {
      asOf: "",
      source: "手工试算",
      q,
      now: qty,
      steps,
      limit: "",
      issue,
      shortage: steps.length && qty + remaining! < q ? "续料不足，整批差 " + display(q - qty - remaining!) + " 件" : "",
    };
  } else if (override?.next) {
    e = { ...e, issue: "手工现料待核" };
  }
  // Trial stock and a smaller split cannot reconcile contradictory source quantities.
  if (evidence.allocation) e = { ...e, allocation: evidence.allocation, issue: e.issue || evidence.issue };
  const need = continuity(factoryDate(), daily, q, e.now, e.steps).need;
  const start = firstHandoff(e, daily, q);
  const issue = e.issue || (!manual && unresolved) || "";
  const kind: Verdict = e.shortage ? "gap" : issue || !start ? "review" : "ready";
  // A partial dated curve can constrain a conditional reservation, never clear the gate.
  const partial = e.partial || e;
  const last = partial.steps.at(-1)?.qty ?? partial.now ?? 0;
  const floor = start || firstHandoff(partial, daily, Math.min(q, last));
  const explain =
    [e.shortage, ((split || manual) && e.allocation) || issue].filter(Boolean).join(" · ") ||
    (kind === "ready" ? (e.now! >= q ? "整单足量" : "首三天够，续料可接") : "到料待核");
  return { e, kind, floor, explain, need, daily, q, manual };
}
export const gateName = (v: Verdict) => (v === "ready" ? "可衔接" : v === "gap" ? "供料缺口" : "物料待核");
export function atSlot(g: Gate, start: string): Check & { detail: string } {
  const { e, q, daily, need } = g;
  const t = continuity(start, daily, q, e.now, e.steps);
  const bridge = t.atStart !== null && t.atStart >= need && !t.gap && !!t.finish;
  const ready = g.kind === "ready" && bridge;
  const early = g.floor && start < g.floor;
  const label = ready ? "可衔接" : g.kind === "gap" ? "供料缺口" : early ? "首批或续料不足" : "物料待核";
  const gap = t.gap && t.atStart !== null && t.atStart > 0 ? md(t.gap) + " 缺 " + display(t.short) + " 件" : "";
  const detail = [
    e.source,
    "前三天需 " + display(need) + " 件",
    t.atStart === null || (e.now === 0 && !e.steps.length) ? "" : "交接可做 " + display(t.atStart) + " 件",
    gap,
    early ? "最早参考 " + md(g.floor) : "",
    g.explain,
  ]
    .filter(Boolean)
    .join(" · ");
  return { need, deadline: t.gap, tone: ready ? "good" : g.kind === "gap" || early ? "bad" : "muted", label, detail };
}
