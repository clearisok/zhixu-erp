import { trackingTotals } from "./tracking-totals.js";
import { adviceParts } from "./tracking-advice.js";
import type { PoolClient } from "pg";
import type { GpsSnapshot, GpsTrack } from "./gps-source.js";
import type { matchContracts } from "./gps-view.js";
import { colorKey, materialsByTrack } from "./tracking-index.js";
import {
  fabric,
  spec,
  values,
  type Material,
  type Options,
} from "./tracking-values.js";

export type ScheduleHint = {
  order: string;
  start: string;
  color: string | null;
  id?: string;
  planVersion?: number;
};
export async function trackingPlans(c: PoolClient, ids: string[]) {
  if (!ids.length) return [];
  return (
    await c.query<ScheduleHint>(
      `SELECT a.sales_order_id::text "order", a.planned_start_date::text "start",
   a.id::text id, COALESCE(h.version,0) "planVersion",
   CASE WHEN a.color_id IS NULL THEN NULL ELSE a.color_name_snapshot END color
   FROM production_schedule_assignments a
   LEFT JOIN production_order_plan_heads h ON h.sales_order_id=a.sales_order_id
   JOIN production_schedule_resource_snapshots resource ON resource.hash=a.resource_snapshot_hash
   WHERE a.sales_order_id=ANY($1::uuid[]) AND a.status='planned' AND a.planned_quantity>0
   ORDER BY a.planned_start_date,a.id`,
      [ids],
    )
  ).rows;
}
export const normalize = (v: string) =>
  v.normalize("NFKC").trim().toLowerCase();
function colorCode(s: string) {
  return /^([0-9]{3})(?!\d)/u.exec(colorKey(s))?.[1];
}
function earliestPlans(r: Material, plans: ScheduleHint[]) {
  const col = colorKey(r.applicable || r.color);
  const matches = plans.filter((p) => {
    if (p.color === null || !col || col === "通用") return true;
    if (!p.color.trim()) return false;
    const c = colorKey(p.color);
    return (
      c === col ||
      c === col.replace(/^\d{3}/u, "") ||
      col === c.replace(/^\d{3}/u, "") ||
      (!!colorCode(col) &&
        colorCode(c) === colorCode(col) &&
        (!c.slice(3) || !col.slice(3)))
    );
  });
  const first = matches.map((p) => p.start).sort()[0];
  return matches.filter((p) => p.start === first);
}
export function applicablePlan(r: Material, plans: ScheduleHint[]) {
  return earliestPlans(r, plans)[0]?.start ?? "";
}
const index = new WeakMap<Material, string>();
export function matches(r: Material, words: string[], orderTerms: string, historical = "") {
  if (!words.length) return true;
  let hay = index.get(r);
  if (!hay) {
    hay = normalize(
      [
        r.name,
        r.kind,
        r.demand?.status === "overseas" ? "海外采购" : "",
        r.style,
        r.brand,
        r.contract,
        r.color,
        spec(r),
        r.unit,
        r.supplier,
        ...r.d.flatMap((t) => [t.way, t.id, t.code, t.part, t.info]),
        ...r.i.flatMap((t) => [t.no, t.id, t.lot]),
        ...r.o.flatMap((t) => [t.no, t.id]),
        ...r.ps.flatMap((t) => [t.no, t.id]),
        ...r.b.flatMap((t) => [t.inv, t.mode, t.no, t.id, ...t.orig]),
      ].join(" "),
    );
    index.set(r, hay);
  }
  return words.every((w) =>
    /^\d{3}$/.test(w)
      ? colorCode(r.color) === w
      : /^[0-9]{4}$/.test(w)
        ? normalize(r.style).includes(w) || orderTerms.includes(w)
        : hay!.includes(w) || orderTerms.includes(w) || historical.includes(w),
  );
}
export type TrackingParams = Options & {
  q: string;
  overseas?: boolean;
  review?: boolean;
  flat: boolean;
  sort: number;
  desc: boolean;
  advice: boolean;
  page: number;
  scroll?: boolean;
};
export type TrackingResult = ReturnType<typeof trackingPage>;
export function trackingCandidates(
  s: GpsSnapshot,
  linked: ReturnType<typeof matchContracts>,
  p: TrackingParams,
  plans: ScheduleHint[] | null,
  project?: (track: GpsTrack, orderId: string) => Material[] | undefined,
) {
  const all: {
    r: Material;
    order: string;
    start: string;
    assignments: ScheduleHint[];
    sortValue: number | string | null;
  }[] = [];
  const orderStats: Record<
    string,
    { fabric: number; other: number; source: number }
  > = {};
  const byOrder = new Map<string, ScheduleHint[]>();
  for (const plan of plans ?? []) {
    const a = byOrder.get(plan.order) ?? [];
    a.push(plan);
    byOrder.set(plan.order, a);
  }
  const words = normalize(p.q).split(/\s+/u).filter(Boolean);
  let pending = false;
  let adviceCount = 0;
  for (const o of linked) {
    const orderTerms = normalize(o.orderTerms ?? "");
    const stats = (orderStats[o.id] = { fabric: 0, other: 0, source: 0 });
    for (const t of o.tracks) {
      const scope = project ? project(t, o.id) : materialsByTrack.get(t);
      if (!scope && t.items.length) pending = true;
      for (const r of scope ?? []) {
        if (!p.overseas && r.demand?.status === "overseas") continue;
        if (
          p.review &&
          !["changed", "review", "blocked"].includes(r.demand?.status ?? "")
        )
          continue;
        stats.source += r.d.length;
        if (fabric(r)) stats.fabric++;
        else stats.other++;
        if (!matches(r, words, orderTerms)) continue;
        if (p.advice) {
          const { need, held, issues } = adviceParts(r, p, s.day);
          if (need === null && !held.length && !issues.some(v => !v.sid) &&
              !r.b.some(b => b.outbound === "conflict")) continue;
          adviceCount += Number(need !== null) + held.length + issues.length;
        }
        const assignments = plans ? earliestPlans(r, byOrder.get(o.id) ?? []) : [];
        all.push({
          r,
          order: o.id,
          start: assignments[0]?.start ?? "",
          assignments,
          sortValue: p.sort < 0 ? null : values(r, p, s.day)[p.sort],
        });
      }
    }
  }
  return { all, orderStats, pending, adviceCount };
}

export function sortTracking(all: ReturnType<typeof trackingCandidates>["all"], p: TrackingParams) {
  const flat = p.flat || p.advice;
  const cmp = new Intl.Collator("zh-CN", { numeric: true }).compare;
  const strings = (a: string, b: string) => cmp(a, b) || a.localeCompare(b);
  all.sort((a, b) => {
    if (!flat && a.r.style !== b.r.style) return strings(b.r.style, a.r.style);
    if (p.advice && a.start !== b.start)
      return strings(a.start || "9999", b.start || "9999");
    if (p.sort >= 0) {
      const x = a.sortValue,
        y = b.sortValue;
      if (x === null || y === null) {
        if (x !== y) return x === null ? 1 : -1;
      } else {
        const diff =
          typeof x === "number" && typeof y === "number"
            ? x - y
            : strings(String(x), String(y));
        if (diff) return (p.desc ? -1 : 1) * diff;
      }
    }
    return (
      Number(fabric(b.r)) - Number(fabric(a.r)) ||
      strings(a.r.name, b.r.name) ||
      strings(a.r.color, b.r.color) ||
      strings(b.r.style, a.r.style) ||
      strings(a.r.spec, b.r.spec) ||
      strings(a.r.id, b.r.id)
    );
  });
}

export function trackingPage(
  s: GpsSnapshot,
  linked: ReturnType<typeof matchContracts>,
  p: TrackingParams,
  plans: ScheduleHint[] | null,
  project?: (track: GpsTrack, orderId: string) => Material[] | undefined,
) {
  const { all, orderStats, pending, adviceCount } = trackingCandidates(
    s,
    linked,
    p,
    p.advice ? plans : null,
    project,
  );
  const flat = p.flat || p.advice;
  // Aggregate the complete filtered set, in source order so sorting a page
  // cannot change the result. Never present a partial projection as complete.
  // Continuations keep the first response's totals, tied to the same revision.
  const totals = !pending && !p.advice && (!p.scroll || !p.page)
    ? trackingTotals(all, p, s.day) : null;
  sortTracking(all, p);
  // A single style may contain hundreds of materials. Bound the payload by
  // rows even when grouped, keeping the legacy two-style API for other callers.
  const styles = flat || p.scroll ? null : [...new Set(all.map((t) => t.r.style))];
  const size = styles ? 2 : 25,
    total = styles ? styles.length : all.length;
  const page = Math.min(p.page, Math.max(0, Math.ceil(total / size) - 1)),
    first = page * size;
  const keys = new Set(styles?.slice(first, first + size));
  const selected = styles
    ? all.filter((t) => keys.has(t.r.style))
    : all.slice(first, first + size);
  // A group title belongs to its first row. Its contracts and subtotal must
  // include the entire style, including rows that have not been fetched yet.
  const groups = new Map<string, typeof all>();
  if (!flat) {
    const source = p.scroll ? all : selected;
    const start = p.scroll ? first : 0;
    for (let i = start; i < start + selected.length; i++) {
      const style = source[i].r.style;
      if (i > 0 && source[i - 1].r.style === style) continue;
      let end = i + 1;
      while (end < source.length && source[end].r.style === style) end++;
      groups.set(style, source.slice(i, end));
      i = end - 1;
    }
  }
  const headings = Object.fromEntries([...groups].map(([style, group]) => [
    style, [...new Map(group.map(({ r, order }) =>
      [order, { order, style, brand: r.brand, contract: r.contract }] as const)).values()],
  ] as const));
  return {
    totals,
    adviceCount: p.advice && !pending ? adviceCount : undefined,
    ...(p.scroll ? { headings } : {}),
    subtotals: !pending && !flat
      ? Object.fromEntries([...groups].map(([style, group]) => [
          style, trackingTotals(group, p, s.day),
        ]))
      : {},
    capturedAt: s.capturedAt,
    day: s.day,
    pending,
    canPlan: plans !== null,
    flat,
    page,
    size,
    total,
    contracts: Object.fromEntries(
      [...selected, ...Object.values(headings).flat()].map((t) => [t.order, orderStats[t.order]]),
    ),
    items: selected.map((t) => ({ ...t.r, order: t.order, start: t.start })),
  };
}
