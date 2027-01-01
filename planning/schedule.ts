import {
  isCalendarWorkingDate,
  type SchedulingCalendar,
} from "../features/production-scheduling/service/production-scheduling-service.ts";
import {
  plus,
  validDay,
  type Group,
  type Input,
  type Order,
  type Segment,
  type Slot,
  type Warning,
} from "./model.ts";

type Queue = {
  group: Group;
  calendar: SchedulingCalendar;
  locked: Map<string, Segment>;
  cursor: string;
  scanned: number;
};
const SCAN_LIMIT = 36_600; // existing per-queue calendar budget
const count = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const positive = (n: unknown): n is number => count(n) && n > 0;
const dates = (list: string[]) => list.every((d) => validDay(d));
const changes = (daily?: Record<string, number>) =>
  Object.entries(daily ?? {}).every(
    ([date, value]) => validDay(date) && count(value),
  );

function calendarFor(group: Group): SchedulingCalendar | null {
  const closed = new Set(group.off);
  if (
    !group.week.length ||
    !group.week.every((n) => count(n) && n < 7) ||
    !dates(group.off) ||
    !dates(group.on) ||
    group.on.some((d) => closed.has(d))
  )
    return null;
  return {
    workingWeekdays: group.week,
    exceptions: [
      ...group.off.map((date) => ({ date, type: "non_working" as const })),
      ...group.on.map((date) => ({ date, type: "working" as const })),
    ],
  };
}

function invalidPlan(s: Segment) {
  if (!validDay(s.start)) return "缺少有效上线日期";
  if (!count(s.qty)) return "排单数量缺失或无效";
  if (!changes(s.daily) || !dates(s.pause ?? []))
    return "指定日产量或停工日期无效";
  if (s.qty === 0) return;
  switch (s.mode) {
    case "average":
      return positive(s.days) ? undefined : "缺少有效工作日数";
    case "custom":
      return positive(s.rate) ||
        (s.rate == null && Object.keys(s.daily ?? {}).length)
        ? undefined
        : "未设置有效日产量";
    case "history":
      return positive(s.rate) ? undefined : "缺少可靠历史参考日产";
    case "ramp":
      return s.ramp?.length && s.ramp.every(positive)
        ? undefined
        : "缺少有效爬坡产量";
    case "capacity":
      return;
    default:
      return "未知排单模式";
  }
}

function planned(
  s: Segment,
  day: number,
  remaining: number,
  capacity: number | null,
) {
  switch (s.mode) {
    case "average":
      return Math.ceil(remaining / Math.max(1, s.days! - day));
    case "custom":
    case "history":
      return s.rate;
    case "ramp":
      return s.ramp![Math.min(s.ramp!.length - 1, day)];
    case "capacity":
      return capacity;
  }
}

interface Timeline {
  slots: Slot[];
  warnings: Warning[];
}

function expand(s: Segment, queue: Queue, today: string, result: Timeline) {
  const { group, calendar, locked } = queue;
  let date = s.start < today ? today : s.start;
  if (!s.locked && (!queue.cursor || date < queue.cursor)) date = queue.cursor;

  const warn = (reason: string, at?: string) =>
    result.warnings.push({
      reason,
      date: at,
      order: s.order,
      group: group.id,
      source: s.id,
    });
  const pauses = new Set(s.pause);
  const overrides = new Set(Object.keys(s.daily ?? {}));
  const supplied = [...overrides, ...Object.keys(group.daily ?? {})]
    .sort()
    .at(-1);
  let remaining = s.qty,
    day = 0,
    missing = false;
  // A locked window also reserves its paused dates. Other work may run before
  // and after it. Never silently postpone a second, conflicting locked plan.
  while (remaining > 0) {
    if (++queue.scanned > SCAN_LIMIT || !validDay(date)) {
      warn(`排期超出日历范围，余 ${remaining} 件待排`);
      break;
    }
    const occupied = locked.get(date);
    if (s.locked && occupied) {
      warn(`固定排单与 ${occupied.id} 冲突，余 ${remaining} 件待核`, date);
      break;
    }
    if (s.locked) locked.set(date, s);
    if (
      !occupied &&
      !pauses.has(date) &&
      isCalendarWorkingDate(calendar, date)
    ) {
      const capacity = group.daily?.[date] ?? group.capacity;
      const override = s.daily?.[date];
      const target = override ?? planned(s, day, remaining, capacity);
      overrides.delete(date);
      if (target && target > 0) {
        const qty = Math.min(remaining, target);
        if (override !== undefined && override > remaining)
          warn("指定日产量超过本段余量，按余量收尾", date);
        if (capacity === null && !missing) {
          warn("无可靠产能，仅生成生产计划", date);
          missing = true;
        } else if (capacity !== null && qty > capacity) {
          warn(`计划超出当日产能 ${qty - capacity} 件`, date);
        }
        result.slots.push({
          segment: s.id,
          order: s.order,
          group: group.id,
          date,
          qty,
          capacity,
        });
        remaining -= qty;
        day++;
      } else if (
        (!supplied || date >= supplied) &&
        ((s.mode === "capacity" && !group.capacity) ||
          (s.mode === "custom" && !s.rate))
      ) {
        warn(
          `${s.mode === "capacity" ? "无可用产能" : "缺少后续日产量"}，余 ${remaining} 件待排`,
          date,
        );
        break;
      }
    }
    date = date === "9999-12-31" ? "" : plus(date, 1);
  }
  for (const at of overrides)
    warn("指定日产量未采用，请核对队列、工期与休息日", at);
  if (!s.locked) queue.cursor = date;
}

function checkTotals(orders: Order[], warnings: Warning[]) {
  const sets = new Map<string, Order[]>();
  for (const o of orders) {
    const key = JSON.stringify([o.contract, o.style, o.internal ?? null]);
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key)!.push(o);
  }
  for (const rows of sets.values()) {
    const totals = new Set(
      rows.map((r) => r.total).filter((n) => n !== undefined),
    );
    if (!totals.size) continue;
    const sum = rows.reduce((n, row) => n + row.qty, 0);
    if (
      totals.size !== 1 ||
      !count(sum) ||
      !totals.has(sum) ||
      rows.some((o) => !count(o.qty))
    ) {
      for (const o of rows)
        warnings.push({
          order: o.id,
          reason: "分色分码数量与订单总量不符或待核",
        });
    }
  }
}

function repeated(rows: { id: string }[]) {
  const seen = new Set<string>(),
    duplicates = new Set<string>();
  for (const { id } of rows) {
    if (!id?.trim() || seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return duplicates;
}

/** Segment quantities describe work left at today’s opening. Historical done
 * is used only for reconciliation and is never subtracted a second time. */
export function schedule({
  orders,
  groups,
  segments,
  today,
}: Pick<Input, "orders" | "groups" | "segments" | "today">): Timeline {
  const result: Timeline = { slots: [], warnings: [] };
  const { slots, warnings } = result;
  if (!validDay(today))
    return { slots, warnings: [{ reason: "业务日期无效" }] };
  const queues = new Map<string, Queue>();
  const badGroups = repeated(groups),
    badOrders = repeated(orders),
    badSegments = repeated(segments);
  const enabled = new Set<string>();
  for (const g of groups) {
    const calendar = calendarFor(g);
    if (
      badGroups.has(g.id) ||
      !calendar ||
      !changes(g.daily) ||
      (g.capacity !== null && !count(g.capacity))
    ) {
      warnings.push({ group: g.id, reason: "生产组标识、产能或日历异常" });
      continue;
    }
    queues.set(g.id, {
      group: g,
      calendar,
      locked: new Map(),
      cursor: today,
      scanned: 0,
    });
  }
  for (const o of orders) {
    const order = o.id;
    if (badOrders.has(order))
      warnings.push({ order, reason: "订单行标识缺失或重复" });
    else if (!o.color?.trim()) warnings.push({ order, reason: "缺少成衣颜色" });
    else if (!count(o.qty) || !count(o.done))
      warnings.push({ order, reason: "订单或已完成数量缺失或无效" });
    else {
      enabled.add(order);
      if (o.done > o.qty)
        warnings.push({ order, reason: "已完成数量超过订单量" });
    }
  }
  checkTotals(orders, warnings);
  const totals = new Map<string, number>();
  for (const fixed of [true, false]) {
    for (const s of segments) {
      if (Boolean(s.locked) !== fixed) continue;
      const queue = queues.get(s.group);
      const reason = badSegments.has(s.id)
        ? "排单段标识缺失或重复"
        : queue?.group.type === "外发" && !fixed
          ? "外发排单必须固定日期"
          : invalidPlan(s);
      if (!queue || !enabled.has(s.order) || reason) {
        warnings.push({
          order: s.order,
          group: s.group,
          source: s.id,
          reason: reason ?? (!queue ? "无有效生产组" : "订单行不可排产"),
        });
        continue;
      }
      if (!s.qty) continue;
      totals.set(s.order, (totals.get(s.order) ?? 0) + s.qty);
      expand(s, queue, today, result);
    }
  }
  for (const o of orders) {
    if (!enabled.has(o.id)) continue;
    const remaining = Math.max(o.qty - o.done, 0);
    const total = totals.get(o.id) ?? 0;
    if (remaining !== total)
      warnings.push({
        order: o.id,
        reason: !total
          ? "无有效排单"
          : `排单${total > remaining ? "超出" : "不足"} ${Math.abs(total - remaining)} 件`,
      });
  }
  slots.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return result;
}
