import { factoryDate } from "./line-board-display.js";
import { late, propose, work, type PlanningRow, type Intent } from "./planning-engine.js";
import { materialCheck, validDate, type Stock, type Check } from "./planning-stock.js";

export type RankRow = PlanningRow & { home: string; groupNo: number; stock: Stock };
type Options = Pick<Intent, "daily" | "earliest" | "capacity"> & { stock: Stock };
type Impact = {
  added: number;
  worse: number;
  changed: number;
  lateDays: number;
  unknown: number;
  shifted: number;
  batchRisk: number;
  stockRisk: number;
  tight: number;
  maxShift: number;
  affected: number[];
};
export type Slot = Impact & {
  no: number;
  gid: string;
  before: number | null;
  prev: number | null;
  start: string;
  end: string;
  late: number;
  margin: number | null;
  material: Check;
  daily: number;
  family: number;
  matching: number;
  support: number;
  cuts: boolean;
  sameClient: boolean;
  refDaily: number | null;
  adjacent: boolean;
  lead: number | null;
  handoff: string;
  possibleEnd: string;
  fallback: (Impact & { start: string; end: string }) | null;
  overlap: boolean;
  minDaily: number | null;
  key: number[];
};
type Ranking = { all: Slot[]; skipped: number };
export function dueDay(r: PlanningRow) {
  const dates = (r.batches ?? [])
    .map((b) => b.date)
    .filter(validDate)
    .sort();
  return dates.length > 1 ? dates[dates.length - 1] : r.n || dates[0] || "";
}
const diff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const clean = (s?: string) => s?.normalize("NFKC").trim().toUpperCase() || "";
const core = (s: string) => s.replace(/(?:-\d{1,2}|翻单)$/u, "");
function style(a: PlanningRow | undefined, b: PlanningRow | undefined) {
  if (!a || !b || !clean(a.c) || clean(a.c) !== clean(b.c)) return 0;
  const x = clean(a.d),
    y = clean(b.d);
  if (!x || !y) return 0;
  if (x === y) return 2;
  return core(x).length >= 4 && core(x) === core(y) ? 1 : 0;
}
function median(xs: number[]) {
  if (!xs.length) return null;
  xs.sort((a, b) => a - b);
  return Math.round((xs[(xs.length - 1) >> 1] + xs[xs.length >> 1]) / 2);
}
// A separate diagnostic. Never overwrite the preceding plan or its reported completion.
function byRate(r: PlanningRow) {
  if ((r.explicitState && r.locked) || !r.p || r.estimated || r.start === r.end || r.end <= factoryDate()) return r.end;
  return work(work(r.start, 0), r.q <= r.p / 2 ? 0 : Math.ceil(r.q / r.p));
}
function batchDelays(r: PlanningRow, start: string) {
  if ((r.batches?.length ?? 0) < 2 || !r.p) return [];
  let qty = 0;
  return [...r.batches!]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => {
      qty += b.qty;
      const end = work(work(start, 0), qty <= r.p / 2 ? 0 : Math.ceil(qty / r.p - 0.5));
      return Math.max(0, diff(b.date, end));
    });
}
function impact(changes: ReturnType<typeof propose>["changes"], byId: Map<number, RankRow>): Impact {
  const out: Impact = {
    changed: 0,
    added: 0,
    worse: 0,
    lateDays: 0,
    unknown: 0,
    shifted: 0,
    batchRisk: 0,
    stockRisk: 0,
    tight: 0,
    maxShift: 0,
    affected: [],
  };
  for (const c of changes.slice(1)) {
    const old = byId.get(c.j)!;
    if (old.start === c.start && old.end === c.end) continue;
    out.changed++;
    const delay = diff(old.end, c.end),
      was = late(old, old.end),
      now = late(old, c.end);
    out.shifted += delay;
    out.maxShift = Math.max(out.maxShift, delay);
    if (!dueDay(old)) out.unknown++;
    if (now > was) {
      out.affected.push(c.j);
      if (was) out.worse++;
      else out.added++;
      out.lateDays += now - was;
    }
    if (!now && dueDay(old) === c.end) out.tight++;
    if (old.stock?.qty && materialCheck(old.q, old.p, c.start, old.stock).tone === "bad") out.stockRisk++;
    const orig = batchDelays(old, old.start);
    if (orig.length && batchDelays(old, c.start).some((v, i) => v > orig[i])) out.batchRisk++;
  }
  return out;
}
function compare(a: Slot, b: Slot) {
  for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
  return 0;
}
// Rank discrete, editable slots. Every preview uses the same propose() as the save transaction.
export function rankSlots(
  rows: RankRow[],
  j: number,
  options: Options,
  allGroups: Pick<RankRow, "home" | "groupNo">[] = rows,
): Ranking {
  const source = rows.find((r) => r.j === j);
  const { daily, earliest, capacity, stock } = options;
  const out: Ranking = { all: [], skipped: 0 };
  if (
    !source ||
    source.locked ||
    source.gid ||
    !Number.isInteger(daily) ||
    daily <= 0 ||
    daily > 100000 ||
    !validDate(earliest) ||
    earliest < factoryDate() ||
    earliest > "9999-12-31"
  )
    return out;
  const byId = new Map(rows.map((r) => [r.j, r]));
  const groups = new Map(allGroups.map((r) => [r.home, r.groupNo]));
  // Empty lines and lines running transferred work may have no resident order left.

  const due = dueDay(source);
  for (const [gid, no] of groups) {
    if (!gid) continue;
    const queue = rows.filter((r) => r.gid === gid).sort((a, b) => a.seq - b.seq);
    const matching = queue.filter((r) => style(r, source) === 2).length;
    const family = queue.filter((r) => style(r, source) === 1).length;
    const support = queue.filter((r) => style(r, source) > 0 && !r.estimated && r.p > 0);
    const refDaily = median(support.map((r) => r.p));
    const sameClient = queue.some((r) => !!clean(source.c) && clean(r.c) === clean(source.c));
    for (let i = 0; i <= queue.length; i++) {
      const prev = queue[i - 1],
        next = queue[i],
        before = next?.j ?? null;
      if (next?.locked) {
        out.skipped++;
        continue;
      }
      const intent = { j, gid, before, daily, earliest, capacity };
      const result = propose(rows, intent);
      if (result.error || !result.changes.length) {
        out.skipped++;
        continue;
      }
      const { start, end } = result.changes[0];
      const info = impact(result.changes, byId);
      const adjacent = !!(style(prev, source) || style(next, source));
      const cuts = !!style(prev, next) && !adjacent;
      const prior = queue.slice(0, i);
      const lead = prior.reduce<RankRow | undefined>((a, r) => (!a || r.end >= a.end ? r : a), undefined);
      const overlap = !!(next && lead && lead.end > next.start);
      const forecast = lead ? byRate(lead) : "";
      const possibleEnd = forecast > start ? forecast : "";
      let fallback: Slot["fallback"] = null;
      if (possibleEnd) {
        const stress = propose(rows, { ...intent, earliest: possibleEnd });
        if (!stress.error && stress.changes.length)
          fallback = { ...impact(stress.changes, byId), start: stress.changes[0].start, end: stress.changes[0].end };
      }
      const material = materialCheck(source.q, daily, start, stock);
      const margin = due ? diff(end, due) : null;
      const lost = late(source, end);
      const earliestEnd = next?.start && due ? (next.start < due ? next.start : due) : next?.start || due;
      let minDaily: number | null = null;
      if (earliestEnd && earliestEnd >= start) {
        let d = 0;
        while (d < 366 && work(start, d + 1) <= earliestEnd) d++;
        if (d < 366) minDaily = d ? Math.ceil(source.q / d) : source.q * 2;
      }
      // Keep the rule order inspectable. No averaging unrelated styles into the order rate.
      const key = [
        Number(material.tone === "bad"),
        Number(lost > 0),
        lost,
        info.added,
        info.worse,
        info.lateDays,
        info.batchRisk,
        info.stockRisk,
        info.unknown,
        Number(margin === 0),
        info.tight,
        Number(overlap),
        Number(!!fallback && (fallback.added > info.added || fallback.worse > info.worse || (!!due && fallback.end > due))),
        Number(cuts),
        -Number(adjacent),
        -Number(matching > 0),
        -Number(family > 0),
        Number(refDaily !== null && daily > refDaily),
        info.changed,
        info.shifted,
        -Number(sameClient),
        Date.parse(end),
        no,
        i,
      ];
      out.all.push({
        ...info,
        no,
        gid,
        before,
        prev: prev?.j ?? null,
        start,
        end,
        daily,
        late: lost,
        margin,
        material,
        family,
        matching,
        support: support.length,
        cuts,
        sameClient,
        refDaily,
        adjacent,
        lead: lead?.j ?? null,
        handoff: lead?.end || "",
        possibleEnd,
        fallback,
        overlap,
        minDaily,
        key,
      });
    }
  }
  out.all.sort(compare);
  return out;
}
