import { late, work } from "./planning-engine.js";
import { dueDay } from "./planning-ranking.js";
import { validDate } from "./planning-stock.js";
import type { Line, Plan, Seed } from "./line-types.js";

export const activeLine = (line: Line) => line.state === "online" || line.state === "planned";
const later = (a: string, b: string) => (a > b ? a : b);
const openDay = (day: string) => work(day, 0) || day;
const due = (row?: Seed) => {
  const date = row ? dueDay(row) : "";
  return validDate(date) ? date : "";
};

// A handoff consumes a half shift at each end. Preserve longer reservations.
// Running orders retain the current forecast rather than restarting from zero.
export function earliestFinish(line: Line, start = line.start) {
  if (line.state !== "planned" || !(line.daily > 0)) return line.end;
  const span = line.q <= line.daily / 2 ? 0 : Math.ceil(line.q / line.daily);
  return work(openDay(start), span) || line.end;
}

export function capacityPlan(p: Plan): Plan {
  const previous = new Map<number, { end: string; free: string }>();
  const slots = p.slots.map((line) => {
    const prior = previous.get(line.group);
    const slot = { ...line };
    if (line.state === "planned") {
      slot.start = openDay(later(line.start, prior?.free ?? ""));
      slot.end = later(line.end, earliestFinish(line, slot.start));
    }
    const whole = slot.start === slot.end && (slot.q > slot.daily / 2 || prior?.end === slot.start);
    const free = whole ? work(slot.end, 1) : openDay(slot.end);
    previous.set(line.group, { end: slot.end, free: later(prior?.free ?? "", free || slot.end) });
    return slot;
  });
  return { ...p, slots };
}

export function riskStats(p: Plan, rows: Seed[]) {
  const directory = new Map(rows.map((row) => [row.j, row]));
  const stats = { late: 0, days: 0, tight: 0, unknown: 0 };
  for (const line of p.slots) {
    if (!activeLine(line)) continue;
    const row = directory.get(line.order);
    const deadline = due(row);
    if (!row || !deadline) {
      stats.unknown++;
      continue;
    }
    const delay = late(row, line.end);
    if (delay > 0) {
      stats.late++;
      stats.days += delay;
    } else if (deadline === line.end) stats.tight++;
  }
  return stats;
}

export type Exposure = {
  line: Line;
  projected: Line;
  currentLate: number;
  projectedLate: number;
  added: boolean;
  worse: boolean;
  tight: boolean;
  unknown: boolean;
  moved: boolean;
  short: boolean;
  shifted: boolean;
  upstream?: Line;
};

export function reviewCapacity(from: Plan, to: Plan, rows: Seed[], group = 0) {
  const forecast = capacityPlan(to);
  const orders = new Map(rows.map((row) => [row.j, row]));
  const previous = new Map(from.slots.map((line) => [line.id, line]));
  const source = new Map<number, Line>();
  const byId = new Map<number, Exposure>();
  const inGroup = (slot: Line) => !group || slot.group === group;
  const focus = (plan: Plan) => riskStats({ ...plan, slots: plan.slots.filter(inGroup) }, rows);
  let added = 0,
    worse = 0;
  to.slots.forEach((line, i) => {
    if (!inGroup(line) || !activeLine(line)) return;
    const row = orders.get(line.order);
    const deadline = due(row);
    const old = previous.get(line.id);
    const before = old?.order === line.order && activeLine(old) ? old : undefined;
    const projected = forecast.slots[i];
    const previousLate = before && row && deadline ? late(row, before.end) : 0;
    const currentLate = row && deadline ? late(row, line.end) : 0;
    const projectedLate = row && deadline ? late(row, projected.end) : 0;
    if (projectedLate > currentLate) {
      if (currentLate > 0) worse++;
      else added++;
    }
    const short = earliestFinish(line) > line.end;
    const shifted = projected.end > line.end || projected.start > line.start;
    const upstream = shifted && projected.start > openDay(line.start) ? source.get(line.group) : undefined;
    if (short || (shifted && !upstream)) source.set(line.group, line);
    else if (!shifted || projected.end === line.end) source.delete(line.group);
    byId.set(line.id, {
      line,
      projected,
      currentLate,
      projectedLate,
      short,
      shifted,
      upstream,
      added: currentLate > 0 && !previousLate,
      worse: previousLate > 0 && currentLate > previousLate,
      tight: !!deadline && deadline === line.end,
      unknown: !deadline,
      moved: !!before && before.group !== line.group,
    });
  });
  return { byId, base: focus(from), target: focus(to), forecast: focus(forecast), added, worse };
}
