import type { Line, Seed } from "./line-types.js";
import { iso, validDate } from "./planning-stock.js";

const clock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Phnom_Penh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function factoryDate(now = new Date()) {
  const parts = clock.formatToParts(now);
  return ["year", "month", "day"].map((k) => parts.find((p) => p.type === k)!.value).join("-");
}

// Count closed production days in [from, today). The queue's shared handoff
// capacity is a separate estimate and does not change this daily counter.
export function elapsedShifts(from: string, today: string) {
  if (!validDate(from) || !validDate(today) || from >= today) return 0;
  const length = (Date.parse(today) - Date.parse(from)) / 86400000;
  const weekday = new Date(from).getUTCDay();
  return length - Math.floor((length + ((weekday + 6) % 7)) / 7);
}

export type DailyRow = { date: string; quantity: number; basis: "预计日产" | "实际生产" | "假期" };
export const tomorrow = (date: string) => iso(Date.parse(date) + 86400000);
export function holidayOn(slot: Line, date: string) {
  return new Date(date).getUTCDay() === 0 || !!slot.holidays?.includes(date);
}
export function aggregateThrough(slot: Line) {
  if (slot.reportedThrough) return slot.reportedThrough;
  if (!slot.actualByDate && slot.completed > 0) return slot.lastReport || slot.actualEnd || slot.actualStart || slot.start;
  return "";
}
export function dailyRate(slot: Line, date: string) {
  if (!slot.rateChanges?.length) return slot.daily;
  let rate = slot.plannedDaily ?? slot.daily;
  for (const c of slot.rateChanges) {
    if (date < c.from) break;
    rate = c.daily;
  }
  return rate;
}

// Estimated dates are derived, never posted as output. Reserve real units first
// so backfills cannot squeeze real output out of a capacity-limited last shift.
export function productionDays(slot: Line, today: string): DailyRow[] {
  const out: DailyRow[] = [];
  const start = slot.actualStart;
  if (!start || !validDate(start) || !validDate(today) || slot.state === "planned") return out;
  const last = slot.settlement?.through || slot.actualEnd || slot.end;
  const until = last < today ? last : today;
  const through = aggregateThrough(slot);
  // A final count settles the batch, but is not evidence of the output on
  // any individual shift. Keep dated records and fill only the unreported gap.
  let remaining = Math.max(0, (slot.original ?? slot.q) - (slot.settlement?.reported ?? slot.completed));
  // The first working shift shares capacity with the preceding style. A
  // confirmed zero is a real shift, whereas a holiday defers the ramp-up.
  let first = through < start;
  for (let date = through >= start ? tomorrow(through) : start; date && date <= until; date = tomorrow(date)) {
    const actual = slot.actualByDate?.[date];
    if (actual !== undefined) out.push({ date, quantity: actual, basis: "实际生产" });
    else if (holidayOn(slot, date)) {
      out.push({ date, quantity: 0, basis: "假期" });
      continue;
    } else {
      const rate = dailyRate(slot, date);
      const quantity = Math.min(remaining, first ? Math.ceil(rate / 2) : rate);
      out.push({ date, quantity, basis: "预计日产" });
      remaining -= quantity;
    }
    first = false;
  }
  return out;
}

// Reconcile the complete log through the selected date, including today's
// estimate. Live progress counts estimates only after the shift closes.
export function registeredTotal(slot: Line, date: string, today: string) {
  const through = [slot.end, date, today].sort()[0];
  const estimated = productionDays(slot, through).reduce((n, d) => n + (d.basis === "预计日产" ? d.quantity : 0), 0);
  return { through, reported: slot.completed, estimated, registered: slot.completed + estimated };
}

export function onlineProgress(slot: Line, today: string) {
  const base = slot.completed;
  if (slot.state !== "online" || base >= slot.q) return { quantity: base, estimated: false };
  const projected = productionDays(slot, today).reduce(
    (sum, r) => (r.date < today && r.basis === "预计日产" ? sum + r.quantity : sum),
    0,
  );
  return { quantity: base + projected, estimated: projected > 0 || (!aggregateThrough(slot) && !slot.actualByDate) };
}

export function awaitingFinish(slot: Line, today: string) {
  return slot.state === "online" && onlineProgress(slot, today).quantity >= slot.q;
}

export type Part = { name: string; qty: number };

// Only accept an explicit colour quantity list if the whole list balances.
// A trailing colour code or PO number by itself is not a quantity.
export function parseParts(note: string, total: number): Part[] {
  const pieces = note
    .normalize("NFKC")
    .trim()
    .replace(/^\//, "")
    .split(/[+、;\n/]/)
    .map((v) => v.trim());
  const result: Part[] = [];
  for (const part of pieces) {
    const m = part.match(/^(.+?)[：:\s]*([0-9]+)\s*件?$/u);
    if (!m || !/[\p{L}]/u.test(m[1])) return [];
    if (/(?:色号|编号|尺码|款号|合同号|批次|PO)$/iu.test(m[1].trim())) return [];
    if (pieces.length === 1 && !/[:：]|件$/u.test(part)) return [];
    const qty = Number(m[2]);
    if (!Number.isSafeInteger(qty) || qty <= 0) return [];
    result.push({ name: m[1].trim(), qty });
  }
  return result.reduce((n, v) => n + v.qty, 0) === total ? result : [];
}

export function composition(r: Seed, slot: Line, split: boolean) {
  const note = slot.details?.trim() || "";
  const color = r.color?.trim() || "";
  const contract = r.colorPlan;
  const portion = split || slot.q !== r.q;
  const whole = !portion && !!contract && !contract.shared && contract.qty === slot.q;
  const single = contract?.parts.length === 1 ? contract.parts[0] : null;
  const allocation = note ? parseParts(note, slot.q) : [];
  const explicit = !portion ? parseParts(color, slot.q) : [];
  const balanced =
    whole &&
    contract.parts.length &&
    contract.parts.every((p) => Number.isSafeInteger(p.qty) && p.qty > 0) &&
    contract.parts.reduce((n, p) => n + p.qty, 0) === slot.q;
  const parts = allocation.length
    ? allocation
    : balanced
      ? contract.parts
      : explicit.length
        ? explicit
        : single && slot.q <= contract!.qty
          ? [{ name: single.name, qty: slot.q }]
          : [];
  const type = whole
    ? "整单排产"
    : portion
      ? "分段排产"
      : contract?.shared || (contract && slot.q < contract.qty)
        ? "部分排产"
        : contract && slot.q > contract.qty
          ? "排量超过合同量"
          : "本段排产";
  const source = allocation.length
    ? "本段分配"
    : balanced
      ? "合同分色"
      : explicit.length
        ? "订单分色"
        : single && parts.length
          ? "单色合同"
          : "";
  return {
    type,
    parts,
    source,
    note: allocation.length ? "" : note,
    hint: parts.length ? "" : portion ? "本段分色数量待确认" : color ? "订单颜色记录　" + color : "分色数量待确认",
  };
}
