import { demand, validDate, whole, workday } from "./planning-stock.js";

type Step = { date: string; qty: number };
type Continuity = {
  need: number;
  atStart: number | null;
  deadline: string;
  gap: string;
  short: number;
  covered: number | null;
  finish: string;
};

const quantity = (n: number | null): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const civilDate = (s: string) => typeof s === "string" && !s.startsWith("0000") && validDate(s);
const cumulative = (have: number | null, qty: number) => (have === null ? qty : Math.max(have, qty));

// The three-day opening requirement (atStart vs need) is distinct from the
// first day production would run out. A forecast is cumulative, not a receipt.
export function continuity(start: string, daily: number, q: number, now: number | null, steps: Step[]): Continuity {
  const valid = whole(q) && whole(daily);
  const initial = quantity(now) ? now : null;
  const first = civilDate(start) ? workday(start, 0) : "";
  const dated = civilDate(first);
  const result: Continuity = {
    need: valid ? demand(q, daily, 3) : 0,
    atStart: dated ? initial : null,
    deadline: "",
    gap: "",
    short: 0,
    covered: initial,
    finish: "",
  };

  const future: Step[] = [];
  if (Array.isArray(steps)) {
    for (const step of steps) {
      if (!step || !civilDate(step.date) || !quantity(step.qty)) continue;
      result.covered = cumulative(result.covered, step.qty);
      if (!dated) continue;
      if (step.date <= first) result.atStart = cumulative(result.atStart, step.qty);
      else future.push(step);
    }
  }
  if (!valid || !dated) return result;

  // The engine allows at most 36,600 transitions. Work in arrival intervals,
  // never allocate an array or loop once per garment or day of production.
  function day(offset: number) {
    if (offset > 36600) return "";
    const d = workday(first, offset);
    return civilDate(d) ? d : "";
  }
  result.finish = day(q <= daily / 2 ? 0 : Math.ceil(q / daily));
  const opening = demand(q, daily, 1);
  const missing = (have: number) => (have < opening ? 0 : 1 + Math.floor((have - opening) / daily));
  if (initial !== null && initial < q) result.deadline = day(missing(initial));

  let available = result.atStart;
  if (available === null || available >= q) return result;
  future.sort((a, b) => a.date.localeCompare(b.date));
  let index = missing(available);
  let gap = day(index);
  for (const step of future) {
    if (!gap || step.date > gap) break;
    if (step.qty <= available) continue;
    available = step.qty;
    if (available >= q) return result;
    index = missing(available);
    gap = day(index);
  }
  if (gap) {
    result.gap = gap;
    result.short = demand(q, daily, index + 1) - available;
  }
  return result;
}
