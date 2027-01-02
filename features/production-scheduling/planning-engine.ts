import { factoryDate } from "./line-board-display.js";
// All dates are civil dates, independent of the host timezone.
export type PlanningRow = {
  j: number;
  gid: string;
  start: string;
  end: string;
  seq: number;
  locked: boolean;
  q: number;
  p: number;
  n: string;
  batches?: { date: string; qty: number }[];
  k?: string;
  l?: string;
  g?: string;
  d?: string;
  c?: string;
  color?: string;
  contract?: string;
  fabric?: string;
  auxiliary?: string;
  firstCut?: string;
  colorRef?: string;
  pending?: boolean;
  refs?: { con: string; so: string }[];
  days?: number;
  estimated?: boolean;
  exec?: number;
  explicitState?: boolean;
};
export type Intent = { j: number; gid: string; before: number | null; daily: number; earliest: string; capacity?: boolean };
type Change = Pick<PlanningRow, "j" | "gid" | "start" | "end" | "seq">;
type Result = { changes: Change[]; error: string };

const DAY = 86400000;
const later = (a: string, b: string) => (a > b ? a : b);

function day(s: string): number {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s) || s.startsWith("0000")) return NaN;
  const ms = Date.parse(s + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s ? ms / DAY : NaN;
}
function iso(d: number): string {
  return d >= -719162 && d <= 2932896 ? new Date(d * DAY).toISOString().slice(0, 10) : "";
}
// 1970-01-05 was Monday. Sunday has the same cumulative production as Saturday.
function ordinal(d: number): number {
  const weeks = Math.floor((d - 4) / 7);
  return 6 * weeks + Math.min(5, d - 4 - 7 * weeks);
}
function fromOrdinal(n: number): string {
  return iso(4 + n + Math.floor(n / 6));
}
export function work(date: string, days: number): string {
  const d = day(date);
  if (!Number.isFinite(d) || !Number.isSafeInteger(days)) return "";
  const sunday = (d + 4) % 7 === 0;
  return fromOrdinal(ordinal(d) + days + (sunday && days <= 0 ? 1 : 0));
}
export function late(row: PlanningRow, end: string): number {
  const dates = (row.batches ?? []).map((b) => b.date).filter((d) => Number.isFinite(day(d)));
  const due = dates.length > 1 ? dates.reduce(later) : row.n || dates[0];
  const diff = day(end) - day(due);
  return Number.isFinite(diff) ? Math.max(0, diff) : 0;
}
export function tail(rows: PlanningRow[], gid: string, omit?: number): string {
  let last = factoryDate();
  for (const r of rows) {
    if (gid && r.gid === gid && r.j !== omit && Number.isFinite(day(r.end))) last = later(last, r.end);
  }
  const date = work(last, 0);
  const load = rows
    .filter((r) => r.gid === gid && r.j !== omit && r.end === date)
    .reduce((n, r) => n + (r.start === date && r.q > r.p / 2 ? 2 : 1), 0);
  return load >= 2 ? work(date, 1) : date;
}

// Use decimal integer arithmetic at both half-day and whole-day boundaries.
function decimal(x: number) {
  const [digits, exp] = String(x).toLowerCase().split("e");
  const [whole, fraction = ""] = digits.split(".");
  const exponent = Number(exp ?? 0) - fraction.length;
  return {
    num: BigInt(whole + fraction) * BigInt(10) ** BigInt(Math.max(0, exponent)),
    den: BigInt(10) ** BigInt(Math.max(0, -exponent)),
  };
}
function duration(q: number, daily: number) {
  const a = decimal(q),
    b = decimal(daily);
  const units = a.num * b.den,
    rate = b.num * a.den;
  // Offsets count transitions. For k >= 1 the capacity is 1/2 + (k-1) + 1/2.
  return units * BigInt(2) <= rate ? 0 : Number((units + rate - BigInt(1)) / rate);
}
const invalid = (error: string): Result => ({ changes: [], error });
const locked = (r: PlanningRow) => r.locked || (!r.explicitState && Boolean(r.gid && r.start && r.start <= factoryDate()));

export function propose(rows: PlanningRow[], intent: Intent): Result {
  if (!intent || !Number.isSafeInteger(intent.j) || !Array.isArray(rows)) return invalid("请选择有效排单。");
  const { j, gid, before, earliest, daily } = intent;
  if (typeof gid !== "string" || !gid.trim()) return invalid("请选择目标生产组。");
  if (!Number.isFinite(day(earliest))) return invalid("请填写有效的最早交接日。");
  if (!Number.isFinite(daily) || daily <= 0) return invalid("平均日产必须大于零。");
  const src = rows.find((r) => r.j === j);
  if (!src || new Set(rows.map((r) => r.j)).size !== rows.length) return invalid("排单不存在或重复，请重新读取。");
  if (locked(src)) return invalid("已开工或已锁定的排单不能移动。");
  if (!Number.isFinite(src.q) || src.q <= 0) return invalid("请先核实排单数量。");
  if (before === j) return invalid("不能用当前订单作为交接对象。");

  const dest = rows.filter((r) => r.gid === gid).sort((a, b) => a.seq - b.seq);
  for (let i = 0; i < dest.length; i++) {
    const r = dest[i];
    if (!Number.isSafeInteger(r.seq) || r.seq <= 0 || r.seq === dest[i - 1]?.seq)
      return invalid("目标组序号异常，请重新读取。");
    if (!Number.isFinite(day(r.start)) || !Number.isFinite(day(r.end)) || r.start > r.end)
      return invalid((r.d || "目标组订单") + " 的生产日期需要核实。");
  }
  const queue = dest.filter((r) => r.j !== j);
  const at = before === null ? queue.length : queue.findIndex((r) => r.j === before);
  if (at < 0) return invalid("插入位置已变化，请重新选择。");
  if (queue.slice(at).some(locked)) return invalid("不能插到已开工或锁定的排单之前。");
  if (src.gid === gid && dest.slice(dest.indexOf(src) + 1).some(locked)) return invalid("不能跨越锁定排单。");

  const prior = queue.slice(0, at);
  // Only a current occupied one-day reservation can carry that constraint on a move.
  const singleDay = !!src.gid && !!src.start && src.start === src.end && src.q <= daily;
  let start = work(later(tail(prior, gid), earliest), 0);
  if (singleDay && prior.some((r) => r.end === start)) start = work(start, 1);
  const span = singleDay ? 0 : duration(src.q, daily);
  const end = work(start, span);
  if (!end || span > 36600) return invalid("排期超出可计算范围，请核实数量和日产。");

  // Preserve occupied slots on in-group moves. New arrivals consume only the first
  // available sequence gap. Moving away never renumbers the origin group's rows.
  const order = [...queue.slice(0, at), src, ...queue.slice(at)];
  const seqs: number[] = [];
  for (let i = 0; i < order.length; i++) {
    const floor = (seqs[i - 1] ?? 0) + 1;
    const seq = src.gid === gid ? dest[i].seq : Math.max(floor, i === at ? 0 : order[i].seq);
    if (!Number.isSafeInteger(seq)) return invalid("目标组序号超出可用范围。");
    if (locked(order[i]) && seq !== order[i].seq) return invalid("不能更改锁定排单的序号。");
    seqs.push(seq);
  }
  const changes: Change[] = [{ j, gid, start, end, seq: seqs[at] }];
  const insertedEnd = ordinal(day(end));
  // Two half shifts fit on one handoff date. A moved one-day row can consume
  // the remaining half, so the following row may have to wait one working day.
  const touched = new Set<number>([insertedEnd]);
  const ends = new Map<number, number>();
  const reserve = (date: string, halves = 1) => {
    const slot = ordinal(day(date));
    ends.set(slot, (ends.get(slot) ?? 0) + halves);
  };
  reserve(end, singleDay ? 2 : 1);
  const shifted: { oldEnd: number; newEnd: number }[] = [];
  for (let i = 0; i < order.length; i++) {
    if (i === at) continue;
    const r = order[i];
    let s = r.start,
      e = r.end;
    if (i > at) {
      const oldStart = ordinal(day(r.start)),
        oldEnd = ordinal(day(r.end));
      let earliestSlot = Math.max(oldStart, insertedEnd);
      // Compare each shifted predecessor with this row's ORIGINAL overlap.
      // A long nested window must not be lost when a shorter intervening row ends.
      for (const prev of shifted) {
        const allowed = Math.max(0, prev.oldEnd - oldStart);
        earliestSlot = Math.max(earliestSlot, prev.newEnd - allowed);
      }
      const firstHalf = r.start === r.end && r.p > 0 && r.q > r.p / 2 ? 2 : 1;
      while (touched.has(earliestSlot) && (ends.get(earliestSlot) ?? 0) + firstHalf > 2) earliestSlot++;
      if (earliestSlot > oldStart) {
        // A Saturday-to-Sunday window is not a zero-length plan. Keep at least
        // one transition whenever the source explicitly had two different dates.
        const minimum = intent.capacity && r.p > 0 && r.end !== r.start ? duration(r.q, r.p) : 0;
        const newEnd = earliestSlot + Math.max(r.end > r.start ? 1 : 0, oldEnd - oldStart, minimum);
        s = fromOrdinal(earliestSlot);
        e = fromOrdinal(newEnd);
        if (!s || !e) return invalid("后续排单超出有效日期范围。");
        shifted.push({ oldEnd, newEnd });
        touched.add(newEnd);
      }
    }
    reserve(e, s === e && r.p > 0 && r.q > r.p / 2 ? 2 : 1);
    if (s !== r.start || e !== r.end || seqs[i] !== r.seq) changes.push({ j: r.j, gid, start: s, end: e, seq: seqs[i] });
  }
  return { changes, error: "" };
}
