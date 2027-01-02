import { accountedQuantity, type Line, type Plan, type Release, type Seed } from "./line-types.js";
import { atSlot } from "./line-readiness.js";
import { materialCheck, stockQty, type Stock } from "./planning-stock.js";
import { dueDay } from "./planning-ranking.js";
import { late } from "./planning-engine.js";
import { activeLine, reviewCapacity, type Exposure } from "./line-risk.js";
import { supply } from "./line-supply.js";

export const pieces = (n: number) => n.toLocaleString("zh-CN") + " 件";
export const states: Record<Line["state"], string> = { planned: "已排", online: "生产中", paused: "暂停", done: "已完工" };
export const lineDate = (day?: string) => (day ? day.replaceAll("-", "/") : "待核");
export function versionTime(time: string) {
  const date = new Date(time);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "时间待核";
}
export const versionName = (release: Release, draft = false) => (draft ? "草稿 V" : "V") + release.v;

export type Change = {
  order: number;
  groups: number[];
  before?: Line;
  after?: Line;
  kind: string;
  was: string;
  now: string;
  reason: string;
};

const stockText = (s?: Stock) =>
  [
    s?.qty?.trim() ? "现料 " + pieces(Number(s.qty)) : "现料待核",
    s?.next ? "续料 " + lineDate(s.next) + (s.nextQty ? " 可做 " + pieces(Number(s.nextQty)) : " 数量待核") : "续料日待核",
  ].join("，");

function basePosition(lines: Line[], opposite: Map<number, Line>) {
  const counts = new Map<number, number>();
  const position = new Map<number, number>();
  for (const line of lines) {
    const peer = opposite.get(line.id);
    if (!peer || peer.group !== line.group || peer.order !== line.order) continue;
    const n = (counts.get(line.group) ?? 0) + 1;
    counts.set(line.group, n);
    position.set(line.id, n);
  }
  return position;
}

export const lineReason = (line?: Line) =>
  [
    line?.reason,
    line?.details,
    line?.endDifference && "结束差额 " + pieces(line.endDifference),
    line?.shortClose &&
      "短装 " +
        pieces(line.shortClose.quantity) +
        " · 跟单确认 " +
        line.shortClose.confirmedBy +
        " · " +
        line.shortClose.reason,
    line?.settlement?.reason && line.settlement.reason !== line.shortClose?.reason && "盘点差异原因 " + line.settlement.reason,
  ]
    .filter(Boolean)
    .join(" · ");

export function lineText(line: Line, detailed = false) {
  const start = lineDate(line.start),
    end = lineDate(line.end);
  const span = start === end ? start : start + " → " + (start.slice(0, 4) === end.slice(0, 4) ? end.slice(5) : end);
  const parts = [
    line.group + " 组 · " + (line.shortClose ? "短装结单" : states[line.state]),
    (line.state === "online" ? "预计 " : line.state === "done" || line.state === "paused" ? "实绩 " : "") + span,
    pieces(line.q) + " · " + (line.estimated ? "估算" : "") + "日产 " + line.daily.toLocaleString("zh-CN"),
  ];
  if (line.completed || line.state !== "planned") parts.push("已完成 " + pieces(line.completed));
  if (detailed) {
    if (line.original !== undefined && line.original !== line.q) parts.push("原排量 " + pieces(line.original));
    if (line.actualStart) parts.push("开工 " + lineDate(line.actualStart));
    if (line.actualEnd) parts.push((line.state === "paused" ? "暂停 " : "完工 ") + lineDate(line.actualEnd));
    if (line.lastReport) parts.push("报工 " + lineDate(line.lastReport));
    if (line.actualByDate && Object.keys(line.actualByDate).length) {
      parts.push(
        "实际生产 " +
          Object.keys(line.actualByDate)
            .sort()
            .map((d) => lineDate(d) + " " + pieces(line.actualByDate![d]))
            .join("、"),
      );
    }
    if (line.holidays?.length) parts.push("本段假期 " + line.holidays.map((d) => lineDate(d)).join("、"));
    if (line.settlement) {
      const { registered, estimated, difference } = line.settlement;
      parts.push(
        "登记 " +
          pieces(registered) +
          "（含预计 " +
          pieces(estimated) +
          "），盘点差异 " +
          (difference > 0 ? "+" : "") +
          pieces(difference),
      );
    }
    if (line.earliest) parts.push("最早交接 " + lineDate(line.earliest));
    if (line.plannedStart) parts.push("计划交接 " + lineDate(line.plannedStart));
    if (line.plannedEnd && line.plannedEnd !== line.end) parts.push("原计划下线 " + lineDate(line.plannedEnd));
    if (line.forecastEnd && line.forecastEnd !== line.end) parts.push("推算下线 " + lineDate(line.forecastEnd));
    if (line.plannedDaily) parts.push("计划日产 " + line.plannedDaily.toLocaleString("zh-CN"));
  }
  return parts.join("\n");
}

// Slot IDs survive changes of group and quantity. A partial allocation can have
// several IDs for the same order, so matching by order alone would lose changes.
export function changesBetween(from: Plan, to: Plan): Change[] {
  const old = new Map(from.slots.map((s) => [s.id, s]));
  const current = new Map(to.slots.map((s) => [s.id, s]));
  const oldPosition = basePosition(from.slots, current),
    newPosition = basePosition(to.slots, old);
  const changes: Change[] = [];
  const add = (before?: Line, after?: Line) => {
    const line = (after ?? before)!;
    const kinds: string[] = [];
    let reordered = false;
    if (!before) kinds.push("新增排单");
    else if (!after) kinds.push("撤出排单");
    else {
      if (from.cleared?.[line.id] !== to.cleared?.[line.id]) kinds.push(to.cleared?.[line.id] ? "返排放行" : "恢复暂停");
      if (before.group !== after.group) kinds.push("换组");
      else if (oldPosition.get(line.id) !== newPosition.get(line.id)) {
        reordered = true;
        kinds.push("调序");
      }
      if (before.start !== after.start || before.end !== after.end) kinds.push("改期");
      if (before.q !== after.q || (before.original ?? before.q) !== (after.original ?? after.q)) kinds.push("排量");
      if (before.daily !== after.daily || !!before.estimated !== !!after.estimated) kinds.push("日产");
      if (before.forecastEnd !== after.forecastEnd && after.forecastEnd !== after.end) kinds.push("推算下线");
      if (before.state !== after.state) kinds.push(after.shortClose ? "短装结单" : states[after.state]);
      if (
        before.completed !== after.completed ||
        before.actualStart !== after.actualStart ||
        before.actualEnd !== after.actualEnd ||
        before.lastReport !== after.lastReport ||
        before.holidays?.join() !== after.holidays?.join() ||
        Object.keys({ ...before.actualByDate, ...after.actualByDate }).some(
          (d) => before.actualByDate?.[d] !== after.actualByDate?.[d],
        )
      )
        kinds.push("进度");
      if (before.plannedDaily !== after.plannedDaily && before.daily === after.daily) kinds.push("计划日产");
      if (
        (before.earliest || "") !== (after.earliest || "") ||
        (before.plannedStart || "") !== (after.plannedStart || "") ||
        (before.plannedEnd || "") !== (after.plannedEnd || "")
      )
        kinds.push("计划日期");
      if (lineReason(before) !== lineReason(after)) kinds.push("原因");
    }
    if (!kinds.length) return;
    const text = (slot: Line, plan: Plan) =>
      lineText(slot, true) +
      (reordered
        ? "\n组内第 " + (plan.slots.filter((t) => t.group === slot.group).findIndex((t) => t.id === slot.id) + 1) + " 段"
        : "");
    const previousReason = lineReason(before),
      nextReason = lineReason(after);
    changes.push({
      order: line.order,
      groups: before && after && before.group !== after.group ? [before.group, after.group] : [line.group],
      before,
      after,
      kind: kinds.join(" · "),
      was: before ? text(before, from) : "本段未排",
      now: after ? text(after, to) : "本段已撤出",
      reason:
        previousReason && previousReason !== nextReason
          ? "原 " + previousReason + (nextReason ? "\n现 " + nextReason : after ? "\n已清除" : "")
          : nextReason,
    });
  };
  for (const s of to.slots) {
    const before = old.get(s.id);
    add(before?.order === s.order ? before : undefined, s);
  }
  for (const s of from.slots) if (current.get(s.id)?.order !== s.order) add(s);

  // Stock and urgency are per order, including orders with no allocated slot.
  // Compare values, ignoring the ID counter and the incidental order of keys.
  const wasUrgent = new Set(from.urgent),
    urgent = new Set(to.urgent);
  const tracked = new Set([
    ...Object.keys(from.stocks).map(Number),
    ...Object.keys(to.stocks).map(Number),
    ...Object.keys(from.supply ?? {}).map(Number),
    ...Object.keys(to.supply ?? {}).map(Number),
    ...wasUrgent,
    ...urgent,
  ]);
  for (const order of tracked) {
    const before = from.stocks[order],
      after = to.stocks[order];
    const stockChanged =
      (before?.qty || "") !== (after?.qty || "") ||
      (before?.next || "") !== (after?.next || "") ||
      (before?.nextQty || "") !== (after?.nextQty || "");
    const prev = from.supply?.[order],
      next = to.supply?.[order];
    const dateChanged = (prev?.date || "") !== (next?.date || "") || (prev?.note || "") !== (next?.note || "");
    const flagChanged = wasUrgent.has(order) !== urgent.has(order);
    if (!stockChanged && !flagChanged && !dateChanged) continue;
    const describe = (s: Stock | undefined, flag: boolean, plan: Plan) => {
      const team = [...new Set(plan.slots.filter((t) => t.order === order).map((t) => t.group + " 组"))];
      const manual = plan.supply?.[order];
      return [
        team.join("、") || "未排",
        stockChanged && stockText(s),
        dateChanged && (manual?.date ? "确认交接 " + lineDate(manual.date) + "\n" + manual.note : "未确认交接"),
        flagChanged && (flag ? "加急" : "常规"),
      ]
        .filter(Boolean)
        .join("\n");
    };
    const groups = [...new Set([...from.slots, ...to.slots].filter((s) => s.order === order).map((s) => s.group))];
    changes.push({
      order,
      groups,
      kind: [stockChanged && "物料", dateChanged && "交接确认", flagChanged && "加急标记"].filter(Boolean).join(" · "),
      was: describe(before, wasUrgent.has(order), from),
      now: describe(after, urgent.has(order), to),
      reason: "",
    });
  }
  return changes;
}

export function countChanges(from: Plan, to: Plan): number {
  return changesBetween(from, to).length;
}

export type ReviewRow = {
  style: string;
  customer: string;
  color: string;
  deadline: string;
  risk: string;
  alert: boolean;
  reason: string;
  urgent: boolean;
  batches: string;
  supplyRisk: boolean;
  current: string;
  forecast: string;
  supplyNote: string;
};
export const riskLabels = {
  added: "新增晚交",
  worse: "晚交加重",
  late: "全部晚交",
  tight: "零缓冲",
  unknown: "无交期",
  supply: "物料核查",
  short: "原工期不足",
  ripple: "连带顺延",
  moved: "换组",
} as const;
export type RiskKey = keyof typeof riskLabels;
export type ReviewItem = Change & ReviewRow & { changed: boolean; tags: RiskKey[]; priority: number };
export type ReviewData = ReturnType<typeof reviewData>;

function classify(item: Change & ReviewRow, trace: Exposure | undefined, changed: boolean): ReviewItem {
  const tags: RiskKey[] = [];
  if (trace?.added) tags.push("added");
  if (trace?.worse) tags.push("worse");
  if (trace?.currentLate) tags.push("late");
  if (trace?.tight) tags.push("tight");
  if (trace?.unknown) tags.push("unknown");
  if (trace && item.supplyRisk) tags.push("supply");
  if (trace?.short) tags.push("short");
  else if (trace?.shifted) tags.push("ripple");
  if (item.before && item.after && item.before.group !== item.after.group) tags.push("moved");
  const priority =
    trace?.added || trace?.worse
      ? 0
      : trace && trace.projectedLate > trace.currentLate
        ? 1
        : trace?.currentLate || item.alert
          ? 2
          : trace?.short
            ? 3
            : trace?.tight || trace?.unknown
              ? 4
              : trace?.shifted
                ? 5
                : tags.length
                  ? 6
                  : 7;
  return { ...item, changed, tags, priority };
}

function scheduleIndex(plan: Plan) {
  const byOrder = new Map<number, Line[]>();
  for (const line of plan.slots) {
    const list = byOrder.get(line.order) ?? [];
    list.push(line);
    byOrder.set(line.order, list);
  }
  return byOrder;
}

export function reviewData(rows: Seed[], from: Plan, to: Plan, group = 0) {
  const orders = new Map(rows.map((row) => [row.j, row]));
  const next = scheduleIndex(to);
  const capacity = reviewCapacity(from, to, rows, group);
  const last = new Map<number, Line>();
  const overlaps = new Set<number>();
  for (const line of to.slots) {
    const previous = last.get(line.group);
    if (previous && line.state === "planned" && previous.end > line.start) {
      overlaps.add(previous.id);
      overlaps.add(line.id);
    }
    if (!previous || line.end >= previous.end) last.set(line.group, line);
  }
  const unassigned = (row: Seed) =>
    Math.max(0, row.q - (row.reserved ?? 0) - (next.get(row.j) ?? []).reduce((n, line) => n + accountedQuantity(line), 0));
  const summarize = (order: number, line?: Line, prior?: Line, comparison = false): ReviewRow => {
    const row = orders.get(order);
    const due = row && dueDay(row);
    const batches = row?.batches || [];
    const related = next.get(order) ?? [];
    const end = line?.state === "paused" ? "" : line?.actualEnd || line?.end;
    const delay = end && row ? late(row, end) : 0;
    const previous = prior && prior.state !== "paused" && row ? late(row, prior.actualEnd || prior.end) : 0;
    const labels: string[] = [];
    const overlapping = !!line && overlaps.has(line.id);
    if (overlapping) labels.push("排期重叠");
    if (line?.state === "paused") labels.push("暂停");
    if (line?.shortClose) labels.push("短装结单");
    if (delay)
      labels.push(
        (comparison && line && activeLine(line) && previous === 0 ? "新增晚交 " : "晚交 ") +
          delay +
          " 天" +
          (previous > 0 && delay > previous ? "（多 " + (delay - previous) + " 天）" : ""),
      );
    else if (due && end)
      labels.push(end === due ? "下线当天离厂" : previous ? "恢复按期" : row && line && line.q !== row.q ? "本段按期" : "按期");
    const gap = row ? unassigned(row) : 0;
    if (gap) labels.push(gap === row?.q ? "未排" : "余 " + pieces(gap) + " 待排");
    const current = labels.join(" · ");
    let alert = !!delay || line?.state === "paused" || overlapping;
    let supplyRisk = false,
      supplyNote = "",
      forecast = "";
    if (line?.state === "planned") {
      const info = row && supply(to, { ...row, p: line.daily, q: line.q });
      const split = related.filter(activeLine).length > 1 || (row && line.q < row.q);
      const check = info?.gate
        ? atSlot(info.gate, line.start)
        : materialCheck(
            line.q,
            line.daily,
            line.start,
            split ? { qty: "", next: "" } : (to.stocks[order] ?? row?.stock ?? { qty: "", next: "" }),
          );
      const flags =
        info?.flags.filter((x) => /欠料|待下单|待确认|首批不足|分段用量|仅部分|到厂日|月份|日期待核|分色待核/.test(x)) ?? [];
      const beforeSupply = !!info?.date && line.start < info.date;
      supplyRisk =
        (!!info?.gate && check.tone !== "good") || beforeSupply || check.tone === "bad" || !!split || flags.length > 0;
      alert ||= check.tone === "bad" || beforeSupply;
      const details = [
        info?.date && (beforeSupply ? "早于" : "") + (info.confirmed ? "确认交接 " : "预计到料 ") + lineDate(info.date),
        ...(info?.gate ? [info.gate.explain] : flags),
        !split && (check.label === "日期可接" ? "续料量待核" : check.label),
      ].filter(Boolean);
      supplyNote = [...new Set(details)].join(" · ");
      if (info?.confirmed && info.note) supplyNote += "（" + info.note + "）";
      labels.push(supplyNote);
      const exposure = capacity.byId.get(line.id);
      if (exposure?.shifted) {
        const { upstream, projected, projectedLate, currentLate } = exposure;
        const lead = upstream ? orders.get(upstream.order)?.d : "";
        const cause = exposure.short ? "原工期不足" : lead ? "受 " + lead + " 影响" : "按工作日顺延";
        const effect =
          projectedLate > currentLate ? (currentLate ? "，晚交加重至 " : "，预计新增晚交 ") + projectedLate + " 天" : "";
        forecast = cause + "，推算下线 " + lineDate(projected.end) + effect;
        labels.push(forecast);
      }
    }
    return {
      style: row?.d || "款号待核",
      customer: row?.c || "",
      color: row?.color || "",
      deadline: due ? (batches.length > 1 ? "末批 " : "离厂 ") + lineDate(due) : "离厂待核",
      risk: labels.filter(Boolean).join(" · "),
      alert,
      reason: lineReason(line),
      current,
      forecast,
      supplyRisk,
      supplyNote,
      urgent: to.urgent.includes(order),
      batches:
        batches.length > 1 || (batches.length === 1 && batches[0].qty !== row?.q)
          ? "订单预计批次 " + batches.map((b) => lineDate(b.date) + " " + pieces(b.qty)).join("、")
          : "",
    };
  };
  // Group exports include both the receiving team and the releasing team.
  const all = changesBetween(from, to);
  const changes = all
    .filter((c) => !group || c.groups.includes(group))
    .map((change) => {
      const active = (next.get(change.order) || []).filter((s) => s.state === "planned" || s.state === "online");
      const line = change.after ?? (!change.before && active.length === 1 ? active[0] : undefined);
      const summary = summarize(change.order, line, change.before, !!change.after);
      if (!change.before && !change.after && active.length > 1) {
        summary.risk = [summary.risk, "分段用料待核"].filter(Boolean).join(" · ");
        summary.supplyNote = "分段用料待核";
      }
      return { ...summary, ...change };
    });
  const schedule = to.slots
    .filter((s) => !group || s.group === group)
    .sort((a, b) => a.group - b.group)
    .map((line) => ({ ...summarize(line.order, line), line }));
  // The comparison and PDF change count always describe real edits. Supplement
  // the review only with unchanged active slots at risk, never phantom edits.
  const changed = new Set(changes.flatMap((item) => (item.after ? [item.after.id] : [])));
  const review = changes.map((item) => classify(item, item.after && capacity.byId.get(item.after.id), true));
  for (const entry of schedule) {
    const { line } = entry;
    if (changed.has(line.id) || !activeLine(line)) continue;
    const item = classify(
      {
        ...entry,
        order: line.order,
        before: line,
        after: line,
        groups: [line.group],
        was: lineText(line),
        now: lineText(line),
        kind: "排期未改",
      },
      capacity.byId.get(line.id),
      false,
    );
    if (item.tags.length || item.alert) review.push(item);
  }
  review.sort((a, b) => a.priority - b.priority || Number(b.changed) - Number(a.changed));
  const counts = Object.fromEntries(
    Object.keys(riskLabels).map((key) => [key, review.filter((item) => item.tags.includes(key as RiskKey)).length]),
  ) as Record<RiskKey, number>;
  const missingStock = schedule.filter(
    ({ line }) =>
      line.state === "planned" && stockQty((to.stocks[line.order] ?? orders.get(line.order)?.stock)?.qty ?? "") === null,
  ).length;
  const remaining = rows.map(unassigned).filter((n) => n > 0);
  return {
    changes,
    schedule,
    total: all.length,
    review,
    counts,
    capacity,
    missingStock,
    quantity: schedule.reduce((n, s) => n + s.line.q, 0),
    pending: remaining.length,
    pendingQty: remaining.reduce((a, b) => a + b, 0),
  };
}
