import { late, propose, type Intent, type PlanningRow } from "./planning-engine.js";
import { dueDay } from "./planning-ranking.js";

export const shortDate = (date?: string) => (date ? date.slice(5).replace("-", "/") : "—");
export const amount = (q: number) => q.toLocaleString("zh-CN") + " 件";
export const orderName = (r: PlanningRow) => (r.d || "款号待核") + " · " + amount(r.q);
export function period(start: string, end: string) {
  const short = shortDate(start);
  if (start === end) return short;
  const cross = start.slice(0, 4) !== end.slice(0, 4);
  return cross ? [start, end].map((x) => x.slice(2).replaceAll("-", "/")).join(" – ") : short + " – " + shortDate(end);
}

export type WindowOption = {
  before: number | null;
  previous?: PlanningRow;
  next?: PlanningRow;
  start: string;
  end: string;
  delay: number | null;
  moved: number;
  added: number;
  worse: number;
};

// Re-run the same proposal used for save. A calendar date alone cannot identify
// two gaps with identical starts, particularly after a material delay.
export function timeWindows(rows: PlanningRow[], intent: Intent): WindowOption[] {
  const source = rows.find((r) => r.j === intent.j);
  if (!source || !Number.isInteger(intent.daily) || intent.daily < 1 || intent.daily > 100000) return [];
  const queue = rows.filter((r) => r.gid === intent.gid && r.j !== source.j).sort((a, b) => a.seq - b.seq);
  const byKey = new Map(rows.map((r) => [r.j, r]));
  const windows: WindowOption[] = [];
  for (let i = 0; i <= queue.length; i++) {
    const previous = queue[i - 1],
      next = queue[i],
      before = next?.j ?? null;
    const { changes, error } = propose(rows, { ...intent, before });
    if (error || !changes.length) continue;
    const [first, ...rest] = changes;
    let moved = 0,
      added = 0,
      worse = 0;
    for (const delta of rest) {
      const old = byKey.get(delta.j)!;
      if (old.start === delta.start && old.end === delta.end) continue;
      moved++;
      const was = late(old, old.end);
      if (late(old, delta.end) > was) {
        if (was) worse++;
        else added++;
      }
    }
    windows.push({
      before,
      previous,
      next,
      start: first.start,
      end: first.end,
      delay: dueDay(source) ? late(source, first.end) : null,
      moved,
      added,
      worse,
    });
  }
  return windows;
}
