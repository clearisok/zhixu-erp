import { factoryDate } from "./line-board-display.js";
import { atSlot } from "./line-readiness.js";
import { supply } from "./line-supply.js";
import type { BatchSpec, Line, Plan, Seed, Release, Feedback, LinkChoice } from "./line-types.js";
import { accountedQuantity } from "./line-types.js";
import { propose, tail, type Intent } from "./planning-engine.js";
import { rankSlots, type RankRow, type Slot } from "./planning-ranking.js";
import { supplyFloor, validDate, type Stock } from "./planning-stock.js";

export type Place = {
  kind: "place";
  id: number;
  order: number;
  group: number;
  before: number | null;
  q: number;
  daily: number;
  earliest: string;
  capacity: boolean;
  wait: boolean;
  details: string;
};
export type Edit =
  | Place
  | { kind: "clearHold"; id: number; day: string }
  | { kind: "supply"; order: number; date: string; note: string }
  | { kind: "return"; id: number }
  | { kind: "urgent"; order: number }
  | { kind: "stock"; order: number; stock: Stock }
  | { kind: "reflow"; group: number; advance: boolean; from?: string };
export type Workspace = {
  rows: Seed[];
  base: Release;
  live: Plan;
  plan: Plan;
  editing: boolean;
  revision: number;
  source: string;
  conflict?: boolean;
  undo: number;
  redo: number;
  reports: number;
  last?: string;
};
export type Action =
  | { mode: "start" | "undo" | "redo" | "discard" }
  | { mode: "batch"; spec: BatchSpec; digest: string }
  | { mode: "edit"; edit: Edit }
  | { mode: "link"; group: number; choice: LinkChoice }
  | { mode: "feedback"; input: Feedback; choice?: LinkChoice }
  | { mode: "save"; note: string };

export const archived = (s: Line) => s.state === "paused" || s.state === "done";
export const lines = (p: Plan, g: number) => p.slots.filter((s) => s.group === g);
export const pendingQty = (p: Plan, r: Seed, omit?: number) =>
  r.frozen
    ? 0
    : r.q - (r.reserved ?? 0) - p.slots.reduce((v, s) => v + (s.order === r.j && s.id !== omit ? accountedQuantity(s) : 0), 0);
export const orderStock = (p: Plan, r: Seed) => p.stocks[r.j] || r.stock || { qty: "", next: "" };
export function requireLine(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
export const positive = (n: number) => Number.isSafeInteger(n) && n >= 1;
const allowedDate = (s: string) => validDate(s) && s >= factoryDate() && s <= "9999-12-31";
const pauseDay = (s: Line) => s.actualEnd || s.end;
const pauses = (p: Plan, order: number) =>
  p.slots
    .filter((s) => s.order === order && s.state === "paused")
    .sort((a, b) => pauseDay(b).localeCompare(pauseDay(a)) || (b.pauseSequence || 0) - (a.pauseSequence || 0) || b.id - a.id);
// Compare the production queue, not the global undo/redo stack. Ignore display-only flags.
export function groupDirty(live: Plan, draft: Plan, group: number) {
  const snapshot = (p: Plan) =>
    lines(p, group)
      .filter((s) => s.state === "planned")
      .map((s) => {
        const stock = p.stocks[s.order],
          material = p.supply?.[s.order];
        return [
          s.id,
          s.order,
          s.start,
          s.end,
          s.q,
          s.daily,
          s.earliest,
          s.details,
          s.releaseDate,
          s.releases?.map((t) => [t.id, t.q]),
          stock?.qty,
          stock?.next,
          stock?.nextQty,
          material?.date,
          material?.note,
        ];
      });
  return JSON.stringify(snapshot(live)) !== JSON.stringify(snapshot(draft));
}
export const pauseLabels = { rush: "插入急单", supply: "等待物料", quality: "品质异常", transfer: "转其他组", other: "其他" };
// A named rush reserves its own queue only. Without a destination, return
// the common release date. The queue itself supplies its occupied time.
export function resumeRule(p: Plan, s: Line, destination?: number) {
  const rule = s.pauseRule;
  let floor = [pauseDay(s), rule?.resume || "", p.cleared?.[s.id] || ""].sort().at(-1)!;
  const rush = rule?.kind === "rush" ? p.slots.find((t) => t.id === rule.rushId) : undefined;
  let hold = "";
  if (!p.cleared?.[s.id]) {
    if (rule?.kind === "quality") hold = "待品质放行";
    if (rule?.kind === "supply" && !rule.resume && !p.supply?.[s.order]?.date) hold = "待确认到料";
    if (rule?.kind === "rush" && !rush) hold = "待急单安排";
  }
  if (rule?.kind === "supply" && p.supply?.[s.order]?.date) floor = [floor, p.supply[s.order].date].sort()[1];
  if (rush && rush.group === destination && rush.end > floor) floor = rush.end;
  return { floor, hold, rush, transfer: rule?.kind === "transfer" };
}
export function latestPause(p: Plan, order: number): Line | undefined {
  return pauses(p, order)[0];
}

// A pause releases only original - completed. Reserve this quantity by source
// segment, so a later pause cannot retroactively lock an independent split.
function reserveReturns(p: Plan, order: number, src: Line | undefined, q: number) {
  const lots = pauses(p, order);
  const used = new Map<number, number>();
  for (const s of p.slots)
    if (s.order === order && s !== src) {
      // A paused successor retains its original reservation. Its unmade balance
      // becomes a separate, later release, never two lots of the same pieces.
      for (const item of s.releases || []) used.set(item.id, (used.get(item.id) || 0) + item.q);
    }
  const held = new Map(src?.releases?.map((item) => [item.id, item.q]));
  const original = (src?.q || 0) - (src?.releases || []).reduce((n, item) => n + item.q, 0);
  const releases: NonNullable<Line["releases"]> = [];
  let extra = Math.max(0, q - (src?.q || 0)),
    shrink = Math.max(0, (src?.q || 0) - q);
  let releaseDate = "";
  let source: Line | undefined;
  for (const lot of lots) {
    const reserved = held.get(lot.id) || 0;
    const free = (lot.original ?? lot.q) - lot.q - (used.get(lot.id) || 0) - reserved;
    requireLine(free >= 0, "暂停余量已分配，请重新核对");
    const add = Math.min(extra, free),
      remove = Math.min(shrink, reserved);
    extra -= add;
    shrink -= remove;
    const amount = reserved + add - remove;
    if (amount) {
      releases.push({ id: lot.id, q: amount });
      if (!source) {
        source = lot;
        releaseDate = pauseDay(lot);
      }
    }
  }
  requireLine(original >= 0, "原排段返排量异常");
  return { releaseDate, releases, source };
}
export function unallocated(p: Plan, s: Line) {
  const reserved = p.slots.reduce((n, l) => n + (l.releases || []).reduce((v, t) => v + (t.id === s.id ? t.q : 0), 0), 0);
  return (s.original ?? s.q) - s.q - reserved;
}
export function pendingPause(p: Plan, order: number): Line | undefined {
  if (!p.slots.some((s) => s.order === order && s.state === "paused")) return undefined;
  return reserveReturns(p, order, undefined, 1).source;
}
export function checkPlan(p: Plan, rows: Seed[], publishing = false) {
  const ids = new Set<number>(),
    orders = new Set(rows.map((r) => r.j));
  const released = new Map(
    p.slots.filter((s) => s.state === "paused").map((s) => [s.id, { slot: s, left: (s.original ?? s.q) - s.q }]),
  );
  const latest = new Map<number, string>(),
    started = new Set<number>(),
    queued = new Set<number>();
  for (const s of p.slots) {
    requireLine(
      positive(s.id) && s.id < p.next && !ids.has(s.id) && orders.has(s.order) && p.groups.some((g) => g.groupNo === s.group),
      "订单或排段无效",
    );
    ids.add(s.id);
    requireLine(
      positive(s.daily) &&
        s.daily <= 100000 &&
        Number.isSafeInteger(s.completed) &&
        s.completed >= 0 &&
        s.completed <= s.q &&
        (positive(s.q) || (s.q === 0 && (s.state === "paused" || (s.state === "done" && !!s.endDifference)))),
      "请核对计划量、日产与完成数量",
    );
    requireLine(validDate(s.start) && validDate(s.end) && s.end >= s.start, "生产日期无效");
    let minDate = "",
      reserved = 0;
    for (const part of s.releases || []) {
      const lot = released.get(part.id);
      requireLine(
        lot && lot.slot.order === s.order && part.id !== s.id && positive(part.q) && part.q <= lot.left,
        "请核对暂停余量的分配",
      );
      lot.left -= part.q;
      reserved += part.q;
      if (minDate < pauseDay(lot.slot)) minDate = pauseDay(lot.slot);
    }
    requireLine(
      reserved <= (s.original ?? s.q) && minDate === (s.releaseDate || "") && s.start >= minDate,
      "返排数量或交接日与暂停记录不符",
    );
    if (s.state === "planned")
      for (const part of s.releases || []) {
        const lot = released.get(part.id)!.slot,
          rule = resumeRule(p, lot, s.group);
        // A newly reported delay can invalidate a reservation. Keep the fact, resolve before publishing.
        const delayed = !publishing && rule.rush?.group === s.group && rule.rush.state !== "planned";
        if (rule.rush?.group === s.group) requireLine(ids.has(rule.rush.id), "请在急单之后返排");
        requireLine(
          !rule.hold && (delayed || s.start >= rule.floor) && (!rule.transfer || s.group !== lot.group),
          "请核对暂停余量的恢复条件或调整急单后的返排日期",
        );
      }
    if (s.endDifference !== undefined)
      requireLine(s.state === "done" && !s.shortClose && positive(s.endDifference) && s.original === accountedQuantity(s),
        "结束差额与原排量不符");
    if (s.shortClose)
      requireLine(
        s.state === "done" &&
          positive(s.shortClose.quantity) &&
          s.original === accountedQuantity(s) &&
          !!s.shortClose.confirmedBy.trim() &&
          !!s.shortClose.reason.trim(),
        "短装记录与原排量或跟单确认不符",
      );
    if (s.state === "done" && s.original !== undefined) requireLine(s.original === accountedQuantity(s), "下线余量未处理");
    if (archived(s))
      requireLine(!queued.has(s.group) && !started.has(s.group) && s.completed === s.q, "已下线排段顺序或数量异常");
    if (s.state === "online") {
      requireLine(!queued.has(s.group) && !started.has(s.group), "一组只能有一个在线排段");
      started.add(s.group);
    }
    if (s.state === "planned") {
      requireLine(!s.completed, "未上线订单不能登记完成量");
      queued.add(s.group);
      if (publishing) requireLine((latest.get(s.group) || "") <= s.start, s.group + " 组仍有排期冲突，请先顺排后单");
    }
    latest.set(s.group, s.end);
  }
  for (const r of rows) requireLine(pendingQty(p, r) >= 0, "排量超出订单剩余数量");
}

export function lineRows(p: Plan, rows: Seed[]): (RankRow & Seed)[] {
  const info = new Map(rows.map((r) => [r.j, r]));
  const sequence = new Map<number, number>();
  const numbers = new Map(p.groups.map((r) => [r.groupNo, r.home]));
  return p.slots.map((s) => {
    const r = info.get(s.order)!;
    const seq = (sequence.get(s.group) || 0) + 1;
    sequence.set(s.group, seq);
    const stock = orderStock(p, r);
    const split = p.slots.some((x) => x.order === s.order && x.id !== s.id && !archived(x));
    return {
      ...r,
      j: s.id,
      groupNo: s.group,
      home: numbers.get(s.group)!,
      gid: numbers.get(s.group)!,
      locked: s.state !== "planned",
      explicitState: true,
      stock: split ? { qty: "", next: "" } : stock,
      q: s.q,
      p: s.daily,
      start: s.start,
      end: s.end,
      seq,
      estimated: !!s.estimated,
      exec: s.state === "planned" ? 0 : 1,
      ...(r.q === s.q ? {} : { batches: undefined }),
    };
  });
}
export function pendingRow(p: Plan, r: Seed, j: number, q: number) {
  const split = p.slots.some((x) => x.order === r.j && !archived(x));
  return {
    ...r,
    j,
    q,
    start: "",
    end: "",
    gid: "",
    locked: false,
    explicitState: true,
    seq: 0,
    exec: 0,
    stock: split ? { qty: "", next: "" } : orderStock(p, r),
    ...(r.q === q ? {} : { batches: undefined }),
  };
}
export function compareKey(l: number[], r: number[]) {
  for (let i = 0; i < l.length; i++) if (l[i] !== r[i]) return l[i] - r[i];
  return 0;
}
// Prefer a position that keeps all promises, then reduce total delay instead of hiding it in later work.
function priority(b: Slot) {
  return [
    Number(b.material.tone === "bad"),
    b.added + Number(b.late > 0),
    b.lateDays + b.late,
    b.worse,
    b.batchRisk,
    b.stockRisk,
    b.unknown,
    Number(b.margin === 0) + b.tight,
    Number(b.overlap),
  ];
}
export function booking(p: Plan, rows: Seed[], a: Place, rank = false) {
  const r = rows.find((x) => x.j === a.order),
    src = p.slots.find((x) => x.id === a.id);
  requireLine(r && !r.frozen && (!a.id || (src?.order === r.j && src.state === "planned")), "只有未上线的订单可以调整");
  requireLine(positive(a.q) && a.q <= pendingQty(p, r, src?.id), "排量必须为正整数，且不能超过可排数量");
  requireLine(positive(a.daily) && a.daily <= 100000, "请填写 1 至 100,000 的整数日产");
  requireLine(allowedDate(a.earliest), "请核对最早交接日期");
  requireLine(
    typeof a.details === "string" && a.details.length <= 200 && typeof a.wait === "boolean" && typeof a.capacity === "boolean",
    "请核对排单设置",
  );
  const home = p.groups.find((t) => !t.disabled && t.groupNo === a.group)?.home;
  requireLine(home, "请选择生产组");
  const directory = lineRows(p, rows);
  const j = src?.id ?? p.next;
  if (src) {
    const old = directory.find((t) => t.j === j)!;
    old.q = a.q;
    if (a.q !== r.q) old.batches = undefined;
  } else directory.push(pendingRow(p, r, j, a.q));
  const stock = directory.find((t) => t.j === j)!.stock;
  const material = supply(p, { ...r, j: src ? r.j : -r.j, p: a.daily, q: a.q });
  const suggested = material.date > a.earliest ? material.date : a.earliest;
  const floor = material.gate ? suggested : supplyFloor(suggested, a.q, a.daily, stock);
  const { releaseDate, releases, source } = reserveReturns(p, r.j, src, a.q);
  const constraints = releases
    .map((part) => p.slots.find((s) => s.id === part.id)!)
    .map((lot) => ({ lot, ...resumeRule(p, lot) }));
  const allowed = (no: number, before: number | null) => {
    const seq = lines(p, no).filter((s) => s.id !== src?.id);
    return constraints.every(
      (c) =>
        !c.hold &&
        (!c.transfer || no !== c.lot.group) &&
        (!c.rush || c.rush.group !== no || before === null || seq.findIndex((x) => x.id === before) > seq.indexOf(c.rush)),
    );
  };
  if (!rank)
    requireLine(allowed(a.group, a.before), constraints.find((c) => c.hold)?.hold || "请在急单之后返排或选择符合条件的生产组");
  const requested = constraints.reduce((d, c) => (c.floor > d ? c.floor : d), a.wait ? floor : a.earliest);
  const earliest = releaseDate > requested ? releaseDate : requested;
  const intent: Intent = { j, gid: home, before: a.before, daily: a.daily, earliest, capacity: a.capacity };
  const ranking =
    rank && !src
      ? rankSlots(
          directory,
          j,
          { ...intent, stock },
          p.groups.filter((g) => !g.disabled),
        )
      : { all: [], skipped: 0 };
  if (constraints.length) ranking.all = ranking.all.filter((b) => allowed(b.no, b.before));
  if (material.gate) {
    const g = material.gate;
    const dates = new Map<string, ReturnType<typeof atSlot>>();
    for (const b of ranking.all) {
      if (!dates.has(b.start)) dates.set(b.start, atSlot(g, b.start));
      b.material = dates.get(b.start)!;
    }
  }
  const rawFirst = ranking.all[0];
  if (rank && !src) {
    ranking.all.sort((l, r) => compareKey(priority(l), priority(r)));
    const last = source;
    if (last) {
      // Prefer returning to the line only among equally safe delivery and supply outcomes.
      const best = ranking.all[0];
      const ix = ranking.all.findIndex(
        (s) => s.no === last.group && compareKey(priority(s), priority(best)) === 0 && !s.cuts && !s.overlap,
      );
      if (ix > 0) ranking.all.unshift(...ranking.all.splice(ix, 1));
    }
  }
  return { directory, intent, ranking, stock, floor, src, r, releaseDate, releases, rawFirst, preferred: ranking.all[0] };
}
export function applyEdit(p: Plan, rows: Seed[], a: Edit): Plan {
  const proposed = editPlan(p, rows, a);
  checkPlan(proposed, rows);
  return proposed;
}
function editPlan(p: Plan, rows: Seed[], a: Edit): Plan {
  if (a.kind === "clearHold") {
    const line = p.slots.find((s) => s.id === a.id && s.state === "paused");
    requireLine(line && resumeRule(p, line).hold && allowedDate(a.day) && a.day >= pauseDay(line), "请核对暂停记录和放行日期");
    return { ...p, cleared: { ...p.cleared, [line.id]: a.day } };
  }
  if (a.kind === "supply") {
    requireLine(
      rows.some((r) => r.j === a.order) &&
        typeof a.date === "string" &&
        typeof a.note === "string" &&
        (a.date ? allowedDate(a.date) && a.date <= "9999-12-30" && a.note.trim().length > 0 && a.note.length <= 120 : !a.note),
      "请核对物料可用日和确认依据",
    );
    const supply = { ...p.supply };
    if (!a.date) delete supply[a.order];
    else supply[a.order] = { date: a.date, note: a.note.trim() };
    const after = { ...p, supply };
    if (!Object.keys(supply).length) Reflect.deleteProperty(after, "supply");
    return after;
  }
  if (a.kind === "return") {
    const l = p.slots.find((x) => x.id === a.id);
    requireLine(l?.state === "planned", "在线订单请先暂停，已下线记录不能退回");
    return { ...p, slots: p.slots.filter((x) => x !== l) };
  }
  if (a.kind === "urgent" || a.kind === "stock") {
    requireLine(
      rows.some((t) => t.j === a.order),
      "请选择有效订单",
    );
    if (a.kind === "urgent")
      return { ...p, urgent: p.urgent.includes(a.order) ? p.urgent.filter((j) => j !== a.order) : [...p.urgent, a.order] };
    const { qty, next, nextQty = "" } = a.stock;
    requireLine(
      typeof nextQty === "string" && /^\d{0,8}$/.test(nextQty) && (!nextQty || !!next),
      "请核对续料可做件数和可用日期",
    );
    requireLine(
      typeof qty === "string" && /^\d{0,8}$/.test(qty) && typeof next === "string" && (!next || validDate(next)),
      "请核对现料数量和日期",
    );
    const stocks: Plan["stocks"] = { ...p.stocks, [a.order]: { qty, next, ...(nextQty ? { nextQty } : {}) } };
    if (!qty && !next) delete stocks[a.order];
    return { ...p, stocks };
  }
  if (a.kind === "reflow") {
    requireLine(p.groups.some((g) => g.groupNo === a.group) && typeof a.advance === "boolean", "请先选择生产组");
    let plan = p;
    const list = lines(p, a.group).filter((x) => x.state === "planned");
    for (const [i, s] of list.entries()) {
      const prev = lines(plan, a.group).filter((x) => x.id !== s.id);
      const prior = prev.slice(0, prev.length - list.length + i + 1);
      const start = tail(lineRows({ ...plan, slots: prior }, rows), p.groups.find((r) => r.groupNo === a.group)!.home);
      const current = plan.slots.find((t) => t.id === s.id)!;
      if (!a.advance && current.start >= start && !beforeResume(plan, current)) continue;
      plan = editPlan(plan, rows, {
        kind: "place",
        id: s.id,
        group: s.group,
        order: s.order,
        before: list[i + 1]?.id ?? null,
        daily: s.daily,
        q: s.q,
        earliest: [s.earliest || factoryDate(), a.from || factoryDate()].sort()[1],
        wait: true,
        capacity: true,
        details: s.details || "",
      });
    }
    return plan;
  }
  requireLine(a.kind === "place", "不支持的操作");
  const { intent, directory, src, r, releaseDate, releases } = booking(p, rows, a);
  const { changes, error } = propose(directory, intent);
  requireLine(!error && changes.length, error || "没有可用时段");
  const target = changes[0];
  const next: Line = {
    id: target.j,
    order: r.j,
    group: a.group,
    q: a.q,
    daily: a.daily,
    start: target.start,
    end: target.end,
    completed: 0,
    state: "planned",
    ...(a.earliest !== factoryDate() ? { earliest: a.earliest } : {}),
    ...(releaseDate ? { releaseDate, releases } : {}),
    ...(a.details.trim() ? { details: a.details.trim() } : {}),
    ...(r.estimated && r.p === a.daily ? { estimated: true } : {}),
  };
  const slots = p.slots
    .filter((x) => x !== src)
    .map((s) => {
      const after = changes.find((t) => t.j === s.id);
      return after ? { ...s, start: after.start, end: after.end } : s;
    });
  if (a.before != null) {
    const insert = slots.findIndex((x) => x.group === a.group && x.id === a.before && x.state === "planned");
    requireLine(insert >= 0, "插入位置已变更");
    slots.splice(insert, 0, next);
  } else {
    const at = slots.reduce((n, x, i) => (x.group === a.group ? i + 1 : n), 0);
    slots.splice(at, 0, next);
  }
  return { ...p, next: p.next + (src ? 0 : 1), slots };
}
function beforeResume(p: Plan, s: Line) {
  return s.releases?.some((t) => {
    const lot = p.slots.find((l) => l.id === t.id);
    return !!lot && s.start < resumeRule(p, lot, s.group).floor;
  });
}
export function conflict(p: Plan, g: number) {
  const seq = lines(p, g);
  return seq.some((s, i) => s.state === "planned" && (beforeResume(p, s) || (i > 0 && seq[i - 1].end > s.start)));
}
