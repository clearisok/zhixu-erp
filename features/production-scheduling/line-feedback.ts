import { resumeRule } from "./line-plan.js";
import { work } from "./planning-engine.js";
import { aggregateThrough, factoryDate, holidayOn, productionDays, registeredTotal } from "./line-board-display.js";
import { validDate, whole } from "./planning-stock.js";
import { type Feedback, type Line, type Plan, type Seed } from "./line-types.js";

export const FEEDBACK_LIMIT = "9999-12-31";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function checkDay(date: string, label: string, minimum = factoryDate(), allowSunday = false) {
  check(typeof date === "string" && validDate(date), "请填写有效的" + label + "。");
  check(date >= minimum && date <= FEEDBACK_LIMIT, label + "须在 " + minimum + " 至 " + FEEDBACK_LIMIT + " 之间。");
  check(allowSunday || work(date, 0) === date, label + "不能选周日，请选择工作日。");
}

function note(value: string | undefined, name: string, max: number) {
  if (value === undefined) return "";
  check(typeof value === "string" && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value), name + "请填写有效文字。");
  check(value.length <= max, name + "最多填写 " + max + " 个字符。");
  return value.trim();
}

// A single known color is a useful default. Never copy a color's original quantity
// into the returned balance, or guess an allocation across sizes, POs or lots.
export function defaultBalance(row: Seed): string {
  const color = row.color?.trim() || "";
  const split =
    (row.batches?.length ?? 0) > 1 ||
    (row.refs?.length ?? 0) > 1 ||
    /[+、/，,;；&\n]|色.*色|\d{2,}\s*[\u4e00-\u9fff]+\s*\d+.*[\u4e00-\u9fff]/.test(color) ||
    /[+、/，,;；&\n]/.test(row.colorRef || "") ||
    /\bPO\b|尺码|分码/i.test(color);
  const dimensions = row as Seed & { po?: unknown; pos?: unknown; sizes?: unknown; allocations?: unknown };
  const hasBreakdown = [dimensions.po, dimensions.pos, dimensions.sizes, dimensions.allocations].some((x) =>
    Array.isArray(x) ? x.length > 0 : Boolean(x),
  );
  if (split || hasBreakdown) return "";
  const name = color.replace(/[-:：\s]*[\d,]+\s*件?$/, "").trim();
  return name && /[a-zA-Z\u4e00-\u9fff]/.test(name) ? name + "余量" : "整单余量";
}

// Start and finish can each share a shift with the neighbouring style. A cumulative
// report includes the report day, so only future shifts can consume its balance.
export function forecastFinish(date: string, remaining: number, daily: number, starting: boolean) {
  if (!remaining) return date;
  const first = starting ? Math.ceil(daily / 2) : 0;
  const tail = Math.floor(daily / 2);
  if (remaining <= first) return date;
  const distance = 1 + Math.max(0, Math.ceil((remaining - first - tail) / daily));
  return work(date, distance);
}

export function dailyTotal(slot: Line, date: string, quantity: number) {
  return slot.completed - (slot.actualByDate?.[date] ?? 0) + quantity;
}

export function applyFeedback(plan: Plan, rows: Seed[], input: Feedback, today = factoryDate()): Plan {
  check(input && typeof input === "object" && !Array.isArray(input) && whole(input.id), "请选择有效排单。");
  const { action, date, completed } = input;
  check(["start", "progress", "forecast", "pause", "finish"].includes(action), "请选择有效的生产反馈操作。");
  check(Array.isArray(plan?.slots) && Array.isArray(rows), "请重新读取生产计划。");
  const candidates = plan.slots.filter((x) => x.id === input.id);
  check(candidates.length === 1, "找不到唯一的排单，请重新读取生产计划。");
  const slot = candidates[0];
  const seed = rows.find((x) => x.j === slot.order);
  check(seed, "找不到关联订单，请重新读取。");
  check(slot.state === "planned" || slot.state === "online", "这段生产已归档，不能重复反馈。");
  check(whole(slot.group) && whole(slot.q) && whole(slot.daily) && slot.daily <= 100000, "请核实生产组、排量与日产。");
  check(
    Number.isSafeInteger(slot.completed) && slot.completed >= 0 && slot.completed <= slot.q,
    "累计完成数量异常，请重新读取。",
  );
  const starting = action === "start";
  const closing = action === "pause" || action === "finish";
  if (starting) check(slot.state === "planned", "本款已上线，无需重复确认。");
  else check(slot.state === "online" && slot.actualStart, "请先确认上线，再登记生产反馈。");
  check(typeof date === "string" && validDate(date), "请选择有效的反馈日期。");
  check(date <= today, "不能提前登记未来的生产反馈。");
  check(
    input.adopt === undefined ||
      (input.adopt === true && (action === "progress" || action === "forecast") && input.end === undefined),
    "请重新核对下线计划。",
  );
  check(!input.pauseRule || action === "pause", "仅暂停可设置返排条件。");
  const byDay = action === "progress" && input.output !== undefined;
  const adjust = action === "forecast";
  check(byDay || (input.output === undefined && input.replaceOutput === undefined), "请重新选择登记进度。");
  checkDay(
    date,
    starting ? "实际上线日" : "反馈日期",
    starting ? factoryDate() : slot.actualStart!,
    byDay || (closing && slot.actualByDate?.[date] !== undefined),
  );
  check(byDay || (input.holiday === undefined && input.overtime === undefined), "请在日报登记假期或加班。");
  check(closing || (input.registered === undefined && input.differenceReason === undefined), "仅暂停或下线可填写盘点差异。");
  const aggregate = aggregateThrough(slot);
  if (byDay) {
    check(!aggregate || date > aggregate, "该日已含在旧版累计中，不能重复登记。");
    const prior = slot.actualByDate?.[date];
    const holiday = holidayOn(slot, date);
    if (input.holiday !== undefined) {
      check(
        input.holiday === true && !holiday && prior === undefined && input.output === 0 && !input.overtime,
        "只能将未报工的工作日登记为假期。",
      );
    } else if (holiday) {
      check(prior !== undefined || input.overtime === true, "假期请先确认加班，再登记实际产量。");
    } else check(!input.overtime, "该日为正常工作日。");
    check(
      input.output !== undefined && Number.isSafeInteger(input.output) && input.output >= 0 && input.output <= slot.q,
      "日报数量须为 0 至 " + slot.q + " 之间的整数。",
    );
    check(prior === input.replaceOutput, "该日已有实际生产记录，请核对原数量并确认覆盖。");
    check(input.daily === undefined && input.end === undefined, "登记日报时不能同时修改日产或下线日。");
    check(completed === dailyTotal(slot, date, input.output), "累计完成数量有变化，请重新核对。");
  } else if (action === "progress") {
    check(!slot.actualByDate, "已开始逐日登记，请刷新后按日期填写日报。");
  }
  const line = plan.slots.filter((x) => x.group === slot.group && x.id !== slot.id);
  check(!line.some((x) => x.state === "online"), "本组已有在线款，请先暂停或下线。");
  if (starting) {
    const head = plan.slots.find((x) => x.group === slot.group && x.state === "planned");
    check(head?.id === slot.id, "请先将本款调到生产组队首，再确认上线。");
    check(!slot.releaseDate || date >= slot.releaseDate, "返排余量最早可在 " + slot.releaseDate + " 上线。");
    for (const part of slot.releases ?? []) {
      const lot = plan.slots.find((s) => s.id === part.id && s.state === "paused");
      check(lot, "暂停记录未找到，请核实余量。");
      const rule = resumeRule(plan, lot, slot.group);
      check(
        !rule.hold && (!rule.transfer || slot.group !== lot.group) && date >= rule.floor,
        "请核实放行条件，返排余量最早可在 " + rule.floor + " 上线。",
      );
      check(
        !rule.rush || rule.rush.group !== slot.group || rule.rush.state === "done" || rule.rush.state === "paused",
        "请先确认急单已下线或暂停。",
      );
    }
  }
  const past = line.filter((x) => x.state === "paused" || x.state === "done");
  const begin = starting ? date : slot.actualStart!;
  check(validDate(begin) && past.every((x) => (x.actualEnd || x.end) <= begin), "实际上线日与本组已结束的生产记录冲突。");
  if (starting) {
    check(!slot.completed && !completed, "请先确认上线，再登记累计完成数量。");
    check(past.filter((x) => (x.actualEnd || x.end) === begin).length < 2, "当日已有两段生产交接，请选择下一工作日。");
  } else {
    check(
      date >= begin && (byDay || adjust || !slot.lastReport || date >= slot.lastReport),
      "反馈日期不能早于实际上线日或上次反馈日期。",
    );
  }
  check(
    Number.isSafeInteger(completed) && completed >= 0 && completed <= slot.q,
    "累计完成数量须为 0 至 " + slot.q + " 之间的整数。",
  );
  check(closing || byDay || completed >= slot.completed, "累计完成数量不能少于已登记的 " + slot.completed + " 件。");
  if (action === "forecast") {
    check(completed === slot.completed, "调整预计不改变实绩，请先登记进度。");
    check(completed < slot.q, "排量已全部完成，请确认下线。");
    check(input.daily !== undefined || input.end !== undefined, "请填写修正日产或预计下线日期。");
  }
  const short = input.shortClose;
  if (short !== undefined) {
    check(action === "finish" && short && typeof short === "object" && !Array.isArray(short), "短装仅适用于确认下线。");
    check(completed > 0 && completed < slot.q, "短装实产须大于零且小于本段排量。");
    check(input.registered !== undefined, "请先核对登记累计完成。");
    check(note(short.confirmedBy, "跟单确认人", 60), "请填写跟单确认人。");
    check(note(short.reason, "短装原因", 300), "请填写短装原因。");
  }
  if (action === "pause") check(completed < slot.q, "排量已全部完成，请直接下线。");
  const daily = input.daily === undefined ? slot.daily : input.daily;
  check(whole(daily) && daily <= 100000, "日产须为 1 至 100,000 之间的整数。");
  check(!closing || (input.end === undefined && input.daily === undefined), "暂停或下线时仅登记实绩，不能同时调整预计。");
  const reason = note(input.reason, "暂停原因", 300);
  const details = note(input.details, "剩余明细", 1500);
  const next: Line = {
    ...slot,
    state: "online",
    completed,
    daily,
    plannedStart: slot.plannedStart || slot.start,
    plannedEnd: slot.plannedEnd || slot.end,
    plannedDaily: slot.plannedDaily || slot.daily,
    actualStart: begin,
    start: begin,
    lastReport: slot.lastReport && slot.lastReport > date ? slot.lastReport : date,
  };
  if (byDay) {
    if (aggregate) next.reportedThrough = aggregate;
    if (input.holiday) next.holidays = [...(slot.holidays ?? []), date].sort();
    else next.actualByDate = { ...slot.actualByDate, [date]: input.output! };
  } else if (action === "progress") next.reportedThrough = date;
  else if (adjust && aggregate) next.reportedThrough = aggregate;
  if (input.daily !== undefined && (input.daily !== slot.daily || (adjust && slot.rateChanges?.some((c) => c.from > date)))) {
    next.estimated = false;
    // Rate corrections apply from this date, without rewriting prior shifts.
    next.rateChanges = [...(slot.rateChanges ?? []).filter((rate) => rate.from < date), { from: date, daily }];
  }
  if (closing) {
    delete next.forecastEnd;
    delete next.manualEnd;
    const totals = registeredTotal(slot, date, today);
    check(input.registered === undefined || input.registered === totals.registered, "日报合计已变化，请重新核对盘点。");
    const difference = completed - totals.registered;
    const explanation = note(input.differenceReason, "差异原因", 300);
    // Older clients only used cumulative feedback. Never permit a decrease
    // without reconciliation, even on a stale client.
    if (completed < slot.completed || (difference && (input.registered !== undefined || slot.actualByDate || slot.holidays)))
      check(explanation, "实盘与登记不一致，请填写差异原因。");
    next.settlement = { ...totals, difference, reason: difference ? explanation : "" };
    next.actualByDate = slot.actualByDate ?? {};
    if (aggregate) next.reportedThrough = aggregate;
    if (short)
      next.shortClose = { confirmedBy: short.confirmedBy.trim(), reason: short.reason.trim(), quantity: slot.q - completed };
    if (action === "finish" && !short && completed < slot.q) next.endDifference = slot.q - completed;
    next.original = slot.q;
    next.q = completed;
    next.end = date;
    next.actualEnd = date;
    next.state = action === "pause" ? "paused" : "done";
    if (action === "pause") {
      check(reason, "请填写暂停原因。");
      const fallback = defaultBalance(seed);
      check(fallback || (details && details !== "整单余量"), "请按颜色、尺码、PO 或批次说明剩余明细。");
      const rule = input.pauseRule;
      if (rule) {
        check(["rush", "supply", "quality", "transfer", "other"].includes(rule.kind), "请核对暂停类型。");
        if (rule.resume)
          check(
            validDate(rule.resume) && rule.resume >= date && rule.resume <= FEEDBACK_LIMIT,
            "恢复日期不能早于暂停日或超出范围。",
          );
        if (rule.rushId !== undefined)
          check(
            rule.kind === "rush" &&
              plan.slots.some(
                (l) => l.group === slot.group && l.id === rule.rushId && l.state === "planned" && l.order !== slot.order,
              ),
            "请选择本组已排的急单。",
          );
        next.pauseRule = {
          kind: rule.kind,
          ...(rule.resume ? { resume: rule.resume } : {}),
          ...(rule.rushId ? { rushId: rule.rushId } : {}),
        };
      }
      next.reason = reason;
      next.details = details || fallback;
      next.pauseSequence = plan.slots.filter((x) => x.state === "paused").length + 1;
    }
  } else {
    const latest = [
      date,
      aggregate,
      ...Object.keys(next.actualByDate ?? {}),
      ...(byDay ? (next.rateChanges ?? []).map((c) => c.from) : []),
    ]
      .sort()
      .at(-1)!;
    // Missing shifts through the reference day can affect the finish forecast,
    // but never increase the quantity persisted as actual production.
    const estimate =
      byDay || adjust
        ? productionDays({ ...next, end: latest }, latest).reduce(
            (n, day) => (day.basis === "预计日产" ? n + day.quantity : n),
            0,
          )
        : 0;
    const projected = forecastFinish(latest, slot.q - completed - estimate, daily, starting);
    const end = input.end === undefined ? projected : input.end;
    check(typeof end === "string" && end && end <= FEEDBACK_LIMIT, "预计下线超出可用日期范围，请核实日产或调整预计下线日期。");
    checkDay(end, "预计下线日", byDay || adjust ? begin : factoryDate(), next.actualByDate?.[end] !== undefined);
    check(end >= latest, "预计下线日不能早于反馈日期或已登记的产量日期。");
    check(completed !== slot.q || end === latest, "已全部完成，请核实下线日期。");
    // The queue follows the accepted date. A production reading is never consent to replan.
    next.forecastEnd = projected;
    if (starting || input.end !== undefined || input.adopt) {
      next.end = end;
      if (input.end !== undefined) next.manualEnd = true;
      else delete next.manualEnd;
    }
  }
  // A pause returns q - completed. A finish accounts for the difference separately.
  // Follow-up scheduling is intentionally a separate, reviewable operation.
  const stocks = afterClosing(plan, [next]);
  return { ...plan, stocks, slots: plan.slots.map((x) => (x.id === slot.id ? next : x)) };
}

// A whole-order quantity entered before a close cannot be certified as the remaining stock.
// Undo overlays may cross the close as well. The original assumption stays in the previous revision.
export function afterClosing(plan: Plan, facts: Line[]) {
  const stocks = { ...plan.stocks };
  for (const s of facts) {
    if (!s.completed || (s.state !== "paused" && s.state !== "done")) continue;
    if (!plan.slots.some((x) => x.id === s.id && x.state === "online") || !stocks[s.order]?.qty) continue;
    if (stocks[s.order].next) stocks[s.order] = { ...stocks[s.order], qty: "" };
    else delete stocks[s.order];
  }
  return stocks;
}
