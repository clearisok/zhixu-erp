import { factoryDate } from "./line-board-display.js";
import { booking, compareKey, resumeRule, pendingPause, pendingQty, type Place } from "./line-plan.js";
import { dueDay, type Slot } from "./planning-ranking.js";
import { validDate } from "./planning-stock.js";
import { supply } from "./line-supply.js";
import { type Plan, type Seed } from "./line-types.js";

export function previousWork(date: string, days: number) {
  if (!validDate(date) || !Number.isSafeInteger(days) || days < 0 || days > 36600) return "";
  let end = Date.parse(date);
  if (new Date(end).getUTCDay() === 0) end -= 86400000;
  const weeks = Math.floor(days / 6);
  end -= weeks * 7 * 86400000;
  for (let extra = days % 6; extra > 0; ) {
    end -= 86400000;
    if (new Date(end).getUTCDay() !== 0) extra--;
  }
  return new Date(end).toISOString().slice(0, 10);
}
export function latestStart(r: Seed, q: number, daily: number) {
  if (!q || !daily) return "";
  const limit = previousWork(dueDay(r), q * 2 <= daily ? 0 : Math.ceil(q / daily));
  if (q !== r.q || (r.batches?.length || 0) < 2) return limit;
  let sum = 0,
    result = limit;
  for (const batch of [...(r.batches || [])].sort((a, b) => a.date.localeCompare(b.date))) {
    sum += batch.qty;
    const first = previousWork(batch.date, Math.max(0, Math.ceil(sum / daily - 0.5)));
    if (first && first < result) result = first;
  }
  return result;
}
export function defaultPlace(p: Plan, r: Seed, group: number): Place {
  const q = pendingQty(p, r),
    last = pendingPause(p, r.j),
    daily = last?.daily || r.p;
  const date = supply(p, { ...r, j: -r.j, q, p: daily }).date;
  return {
    kind: "place",
    id: 0,
    order: r.j,
    group,
    before: null,
    q,
    daily,
    details: "",
    earliest: [factoryDate(), last ? resumeRule(p, last).floor : "", date].sort().at(-1)!,
    capacity: true,
    wait: true,
  };
}
export function noDelay(b: Slot) {
  return (
    b.margin !== null &&
    !b.late &&
    !b.added &&
    !b.worse &&
    !b.overlap &&
    !b.stockRisk &&
    !b.batchRisk &&
    b.material.tone !== "bad"
  );
}
export const attention = (flags: string[]) =>
  flags.find((s) => /续料不足|欠料|待下单|待确认|首批不足|仅部分|分段用量|月份|分色/.test(s)) || "";
export function priorities(p: Plan, rows: Seed[], ids?: Set<number>) {
  return rows
    .filter((r) => (!ids || ids.has(r.j)) && pendingQty(p, r) > 0)
    .map((r) => {
      const edit = defaultPlace(p, r, p.groups.find((g) => !g.disabled)?.groupNo ?? 0);
      if (r.q !== edit.q) r = { ...r, q: edit.q, batches: undefined };
      const day = latestStart(r, edit.q, edit.daily);
      const mat = supply(p, { ...r, j: -r.j, q: edit.q, p: edit.daily });
      const due = dueDay(r),
        urgent = p.urgent.includes(r.j),
        back = pendingPause(p, r.j);
      const hold = back ? resumeRule(p, back).hold : "";
      const alert = hold || (mat.gate ? (mat.gate.kind === "ready" ? "" : mat.gate.explain) : attention(mat.flags));
      const key = [
        Number(!urgent),
        Number(!day),
        Date.parse(day) || Infinity,
        mat.gate?.kind === "ready" ? 0 : mat.gate?.kind === "gap" ? 2 : 1,
        Number(!back),
        Date.parse(due) || Infinity,
      ];
      return { r, edit, hold, day, due, mat, urgent, back, alert, key, limited: !!day && edit.earliest > day };
    })
    .sort((a, b) => compareKey(a.key, b.key) || a.r.j - b.r.j);
}
export type Dispatch = ReturnType<typeof priorities>[number];
export function recommend(p: Plan, rows: Seed[], item: Dispatch) {
  try {
    const result = booking(p, rows, item.edit, true);
    return { top: result.preferred, safe: result.ranking.all.filter(noDelay).length, options: result.ranking.all.length };
  } catch {
    return { top: undefined, safe: 0, options: 0 };
  }
}
export function nextChoices(p: Plan, rows: Seed[]) {
  const list = priorities(p, rows);
  const first = new Map(list.slice(0, 5).map((x) => [x.r.j, recommend(p, rows, x)]));
  const next = list.slice(0, 5).sort((a, b) => {
    const dayA = a.day,
      dayB = b.day;
    if (a.mat.gate?.kind !== b.mat.gate?.kind || a.urgent !== b.urgent || !dayA || !dayB || dayA !== dayB)
      return compareKey(a.key, b.key);
    const x = first.get(a.r.j)!,
      y = first.get(b.r.j)!;
    return Number(!x.safe) - Number(!y.safe) || x.safe - y.safe || compareKey(a.key, b.key);
  });
  return { list: [...next, ...list.slice(5)], first };
}
