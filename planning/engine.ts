import { lead } from "../server/cargo/tracking-values.ts";
import {
  type Input,
  type Material,
  type Order,
  type Slot,
  type Usage,
  type Warning,
  plus,
  round,
  stages,
  validDay,
} from "./model.ts";
import { schedule } from "./schedule.ts";
import { stock, type Stock } from "./stock.ts";
import { identifyLots } from "./local-freight.ts";
import { shipping, type Advice, type Need } from "./shipping.ts";

export const revision = "V1.0 / 2026-12-24";
export type Flow = {
  material: string;
  use: string;
  deadline: string;
  rate: number | null;
  inferred: boolean;
  demand: number | null;
  before: number | null;
  arrived: number;
  consumed: number | null;
  after: number | null;
  gap: number | null;
  cumulativeGap: number | null;
  other: number;
  affected: number | null;
  shortage: number | null;
};
export type Day = Slot & {
  planned: number;
  target: number;
  supported: number | null;
  executed: number | null;
  cumulative: number | null;
  cut: number | null;
  launch: number | null;
  packed: number | null;
  ship: number | null;
  flows: Flow[];
};
export type Summary = {
  order: string;
  groups: string[];
  start?: string;
  end?: string;
  finish?: string;
  plan: number;
  executed: number | null;
  packed: number | null;
  ship: number | null;
  first?: string;
  replenish?: string;
  stop?: string;
  recovery?: string;
  limit: string[];
  continuous: number;
  risk: string;
  late: boolean;
  incomplete: boolean;
};
export type Result = {
  rows: Day[];
  summary: Summary[];
  advice: Advice[];
  warnings: Warning[];
  stocks: Record<string, Stock>;
  time: string;
  revision: string;
};
export function by<T>(rows: T[], key: (t: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(row);
  }
  return groups;
}
const nonnegative = (n: number) => Number.isFinite(n) && n >= 0;
export function usageRate(u: Usage) {
  const inferred = u.gross == null && u.net == null;
  const rate =
    u.gross ??
    (u.net != null
      ? u.net * (1 + (u.loss ?? 0) / 100)
      : u.confirmed != null && u.applicable && u.applicable > 0
        ? (u.confirmed - (u.fixed ?? 0)) / u.applicable
        : NaN);
  return {
    rate: Number.isFinite(rate) && round(rate) > 0 ? rate : null,
    inferred,
  };
}
function required(
  u: Usage,
  m: Material,
  rate: number,
  qty: number,
  total: number,
) {
  if (!qty || total <= 0) return 0;
  const count = u.whole
    ? total
    : Math.min(total, Math.ceil(qty / (u.minimum || 1)) * (u.minimum || 1));
  const raw =
    (u.gross == null && u.net == null && u.confirmed != null && u.applicable
      ? ((u.confirmed - (u.fixed ?? 0)) * count) / u.applicable
      : rate * count) + (u.fixed ?? 0);
  return round(m.quantum ? Math.ceil(round(raw / m.quantum)) * m.quantum : raw);
}
// A lot can only be consumed once. A later stage may see receipts before its
// own deadline, but cannot lend them back to an earlier stage.
class Pool {
  lots: { date: string; left: number }[];
  used = new Map<string, number>();
  total = 0;
  data: Stock;
  constructor(data: Stock) {
    this.data = data;
    this.lots = [
      { date: "", left: data.opening ?? 0 },
      ...data.arrivals.map((a) => ({ date: a.date, left: a.qty })),
    ];
  }
  balance(date: string) {
    return this.data.opening === null
      ? null
      : round(
          this.lots.reduce(
            (sum, l) => (l.date <= date ? sum + l.left : sum),
            0,
          ),
        );
  }
  take(order: string, date: string, n: number) {
    let left = n;
    // Preserve earlier supplies for other processes with tighter deadlines.
    for (let i = this.lots.length - 1; i >= 0; i--) {
      const lot = this.lots[i];
      if (!left) break;
      if (lot.date > date) continue;
      const used = Math.min(left, lot.left);
      lot.left = round(lot.left - used);
      left = round(left - used);
    }
    if (left > 0) throw new Error("分配超出可用批次");
    this.used.set(order, round((this.used.get(order) ?? 0) + n));
    this.total = round(this.total + n);
  }
}
function checkUsage(u: Usage, m: Material | undefined, o: Order) {
  if (!m) return "物料身份缺失";
  if (!m.contracts.includes(o.contract)) return "合同未获库存授权";
  if (!o.color?.trim()) return "缺少成衣颜色";
  if (!stages.includes(u.stage)) return "工序待核";
  if (m.review || m.stale) return m.review || "数据过期";
  if (!usageRate(u).rate) return "缺少可靠单耗";
  if (
    ![u.fixed ?? 0, u.loss ?? 0].every(nonnegative) ||
    ![u.minimum ?? 1, u.prep ?? 0, u.buffer ?? 0, u.inspect ?? 0].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 36600,
    ) ||
    !Number.isSafeInteger(u.offset ?? 0) ||
    Math.abs(u.offset ?? 0) > 36600 ||
    (m.quantum != null && (!Number.isFinite(m.quantum) || m.quantum <= 0))
  )
    return "工序或用量参数异常";
}
const min = (a: number | null, b: number | null) =>
  a === null || b === null ? null : Math.min(a, b);
export function sortSlots(input: Input, slots: Slot[]) {
  const groups = new Map(input.groups.map((g) => [g.id, g]));
  const orders = new Map(input.orders.map((o) => [o.id, o]));
  const first = new Map<string, string>();
  for (const s of slots)
    if (!first.has(s.order) || first.get(s.order)! > s.date)
      first.set(s.order, s.date);
  // Sort within a production day. No policy borrows from future receipts.
  const rank = (s: Slot) => {
    const o = orders.get(s.order)!;
    switch (input.policy) {
      case "交期优先":
        return Date.parse(o.due);
      case "组别优先":
        return groups.get(s.group)!.priority;
      case "指定优先":
        return o.priority;
      case "整批优先":
        return s.qty;
      case "减少停工":
        return -s.qty;
      default:
        return Date.parse(first.get(o.id)!);
    }
  };
  slots.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      rank(a) - rank(b) ||
      a.order.localeCompare(b.order),
  );
}
export function calculate(input: Input): Result {
  if (!validDay(input.today)) throw new Error("请核对业务日期");
  const { slots, warnings } = schedule(input);
  const orders = new Map(input.orders.map((o) => [o.id, o])),
    materials = new Map(input.materials.map((m) => [m.id, m]));
  if (
    orders.size !== input.orders.length ||
    materials.size !== input.materials.length
  )
    throw new Error("订单行或物料池身份重复");

  const events = by(input.events, (e) => e.material),
    pools = new Map<string, Pool>();
  const conflict = new Set<string>();
  for (const items of by(input.events, (e) => e.id).values())
    if (items.some((e) => e.material !== items[0].material))
      items.forEach((e) => conflict.add(e.material));
  for (const m of input.materials) {
    const data = stock(m, events.get(m.id) ?? [], input.today, input.basis);
    if (conflict.has(m.id)) {
      data.opening = null;
      data.domestic = null;
      data.bookings = [];
      data.arrivals = [];
      data.grossArrivals = [];
      data.transfers = [];
      data.facts = undefined;
      warnings.push({ material: m.id, reason: "不同库存池重复引用同一流水" });
    }
    pools.set(m.id, new Pool(data));
    warnings.push(...data.warnings);
  }
  for (const material of events.keys())
    if (!materials.has(material))
      warnings.push({ material, reason: "库存流水缺少物料主档" });
  const recipes = by(input.usage, (u) => u.order);
  const bad = new Set<Usage>();
  for (const [order, list] of recipes) {
    const o = orders.get(order),
      dupes = by(list, (u) => u.material);
    for (const u of list) {
      const reason = !o
        ? "缺订单行"
        : dupes.get(u.material)!.length > 1
          ? "同一行物料重复，需按工序核对"
          : checkUsage(u, materials.get(u.material), o);
      if (reason) {
        warnings.push({
          order,
          material: u.material,
          reason,
          source: u.source,
        });
        bad.add(u);
      } else if (usageRate(u).inferred)
        warnings.push({
          order,
          material: u.material,
          reason: "参考单耗由确认量反推，需复核固定用量",
          source: u.source,
        });
    }
  }
  sortSlots(input, slots);
  const rows: Day[] = [],
    advice: Advice[] = [],
    needs: Need[] = [];
  const produced = new Map<string, number>(),
    planned = new Map<string, number>();
  const backlog = new Map<string, number>(),
    stageDone = new Map<string, number>();
  const unknown = new Set<string>();
  const dayShares = new Map<string, number>();
  if (input.policy === "按比例") {
    const priorUnits = new Map<string, number>();
    for (const s of slots) {
      const o = orders.get(s.order)!;
      const prior = priorUnits.get(o.id) ?? 0;
      priorUnits.set(o.id, prior + s.qty);
      for (const u of recipes.get(s.order) ?? []) {
        if (bad.has(u)) continue;
        const deadline = plus(
          s.date,
          (u.offset ?? 0) -
            (u.prep ?? lead(materials.get(u.material)!.name)) -
            (u.buffer ?? 0) -
            (u.inspect ?? 0),
        );
        if (
          !/^[0-9]/.test(deadline) ||
          !/^[0-9]/.test(plus(s.date, u.offset ?? 0))
        )
          continue;
        const k = deadline + "|" + u.material;
        const m = materials.get(u.material)!,
          rate = usageRate(u).rate!;
        const qty = (n: number) => required(u, m, rate, n, o.qty - o.done);
        dayShares.set(
          k,
          round((dayShares.get(k) ?? 0) + qty(prior + s.qty) - qty(prior)),
        );
      }
    }
  }
  for (const s of slots) {
    const o = orders.get(s.order)!,
      list = recipes.get(s.order) ?? [],
      total = o.qty - o.done;
    const prior = planned.get(o.id) ?? 0,
      made = produced.get(o.id) ?? 0,
      key = JSON.stringify([o.id, s.segment]);
    const target = Math.min(
      Math.max(0, total - made),
      s.qty + (backlog.get(key) ?? 0),
    );
    planned.set(o.id, prior + s.qty);
    let possible: number | null =
      list.length && !unknown.has(o.id) ? target : null;
    const items = list.map((u) => {
      const m = materials.get(u.material),
        pool = pools.get(u.material),
        { rate, inferred } = usageRate(u);
      const missing = bad.has(u) || !m || !pool || !rate;
      const offset = u.offset ?? 0;
      const useDate = missing ? s.date : plus(s.date, offset);
      const dueDate = missing
        ? s.date
        : plus(
            s.date,
            offset -
              (u.prep ?? lead(m.name)) -
              (u.buffer ?? 0) -
              (u.inspect ?? 0),
          );
      // ISO years outside 0000–9999 start with a sign after the shared offset helper.
      const invalid =
        missing || !/^[0-9]/.test(useDate) || !/^[0-9]/.test(dueDate);
      if (invalid && !missing)
        warnings.push({
          order: o.id,
          material: u.material,
          date: s.date,
          reason: "工序使用日或备料日超出日历范围",
        });
      const use = invalid ? s.date : useDate;
      const deadline = invalid ? s.date : dueDate;
      const before = invalid ? null : pool.balance(deadline);
      const stage = stages.indexOf(u.stage);
      const done = stageDone.get(JSON.stringify([o.id, stage])) ?? 0;
      const amount = (n: number) =>
        invalid ? 0 : required(u, m, rate, n, total);
      const delta = (n: number) => round(amount(done + n) - amount(done));
      const demand = invalid
        ? null
        : round(amount(prior + s.qty) - amount(prior));
      const shareKey = deadline + "|" + u.material;
      const shares = invalid ? undefined : dayShares.get(shareKey);
      const proportional =
        shares && demand && before != null && before < shares
          ? round((before * demand) / shares)
          : null;
      const cap =
        before === null
          ? null
          : proportional !== null
            ? Math.min(
                before,
                m?.quantum
                  ? round(
                      Math.floor(round(proportional / m.quantum)) * m.quantum,
                    )
                  : proportional,
              )
            : before;
      if (shares && demand) dayShares.set(shareKey, round(shares - demand));
      let lo = 0,
        hi = target;
      if (cap !== null)
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (delta(mid) <= cap) lo = mid;
          else hi = mid - 1;
        }
      const flow: Flow = {
        material: u.material,
        use,
        deadline,
        rate: invalid ? null : rate,
        inferred,
        demand,
        before,
        arrived:
          (pool?.data.grossArrivals ?? pool?.data.arrivals)
            ?.filter((a) => a.date === s.date)
            .reduce((sum, a) => sum + a.qty, 0) ?? 0,
        consumed: null,
        after: before,
        other: pool ? round(pool.total - (pool.used.get(o.id) ?? 0)) : 0,
        gap: null,
        cumulativeGap: null,
        affected: cap === null ? null : target - lo,
        shortage: cap === null ? null : Math.max(0, round(delta(target) - cap)),
      };
      return { stage, delta, pool, flow, limit: cap === null ? null : lo };
    });
    const supportedBy: (number | null)[] = [];
    for (let i = 0; i < stages.length; i++) {
      for (const item of items)
        if (item.stage === i) possible = min(possible, item.limit);
      supportedBy.push(possible);
    }
    const [cut, launch, supported] = supportedBy;
    const executed = min(supported, s.capacity);
    const packed = min(executed, supportedBy[3]),
      ship = min(packed, supportedBy[4]);
    const results = [executed, executed, executed, packed, ship];
    if (executed === null) unknown.add(o.id);
    produced.set(o.id, made + (executed ?? 0));
    backlog.set(key, target - (executed ?? 0));
    results.forEach((n, i) => {
      const k = JSON.stringify([o.id, i]);
      stageDone.set(k, (stageDone.get(k) ?? 0) + (n ?? 0));
    });
    for (const { stage, delta, pool, flow } of items) {
      const count = results[stage];
      if (count == null || !pool || flow.before === null) continue;
      flow.consumed = delta(count);
      pool.take(o.id, flow.deadline, flow.consumed);
      flow.after = pool.balance(flow.deadline);
    }
    rows.push({
      ...s,
      planned: prior + s.qty,
      target,
      supported,
      executed,
      cumulative: executed === null ? null : made + executed,
      cut,
      launch,
      packed,
      ship,
      flows: items.map((i) => i.flow),
    });
  }
  // Procurement is sized against the unthrottled production plan. Never
  // suggest the same outstanding shortfall again after another day passes.
  const entries = by(
    rows.flatMap((row) => row.flows.map((flow) => ({ flow, row }))),
    (e) => e.flow.material,
  );
  for (const [material, lines] of entries) {
    const pool = pools.get(material);
    if (!pool || pool.data.opening === null) continue;
    const arrivals = (pool.data.grossArrivals ?? pool.data.arrivals)
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));
    let balance = pool.data.opening,
      peak = 0,
      idx = 0;
    const owners = new Set(lines.map((l) => l.row.order));
    let contested = false;
    // Production readiness never counts unconfirmed cargo. Buying or sending
    // replacement goods is different: cap it by what is not already on the way.
    const floor = pool.data.safetyGap ?? 0;
    balance = round(balance - floor);
    const outstanding = pool.data.outstanding;
    let unsent =
      outstanding === undefined
        ? 0
        : Math.max(
            0,
            round(
              lines.reduce((n, l) => n + (l.flow.demand ?? 0), 0) +
                floor -
                pool.data.opening -
                arrivals.reduce((n, a) => n + a.qty, 0) -
                outstanding,
            ),
          );
    for (const { flow: f, row } of lines.sort((a, b) =>
      a.flow.deadline.localeCompare(b.flow.deadline),
    )) {
      if (f.demand === null) continue;
      if (f.demand === 0 && !peak) {
        f.gap = 0;
        f.cumulativeGap = 0;
        continue;
      }
      while (idx < arrivals.length && arrivals[idx].date <= f.deadline)
        balance = round(balance + arrivals[idx++].qty);
      balance = round(balance - f.demand);
      f.cumulativeGap = Math.max(0, -balance);
      f.gap = Math.max(0, round(f.cumulativeGap - peak));
      if (f.gap) {
        if (owners.size > 1 && !contested) {
          warnings.push({
            material,
            date: f.deadline,
            order: row.order,
            reason: "多订单库存争用",
          });
          contested = true;
        }
        const requested = f.gap;
        const qty = Math.min(unsent, requested);
        if (qty > 0)
          needs.push({
            material,
            order: row.order,
            date: f.deadline,
            use: f.use,
            qty,
          });
        if (floor > 0 && !peak && balance < 0)
          warnings.push({
            order: row.order,
            material,
            date: f.deadline,
            reason: "期初安全库存欠额 " + floor,
          });
        if (qty < requested)
          warnings.push({
            order: row.order,
            material,
            date: f.deadline,
            reason:
              outstanding === undefined
                ? "在途数量冲突，暂停新增出运"
                : "缺口有在途或计划到货，优先追货或调整排单",
          });
        unsent = round(unsent - qty);

        peak = f.cumulativeGap;
      }
    }
  }
  const summary: Summary[] = [],
    ordersRows = by(rows, (r) => r.order);
  for (const o of input.orders) {
    const days = ordersRows.get(o.id) ?? [],
      last = days.at(-1),
      remaining = o.qty - o.done;
    if (!recipes.has(o.id) && remaining)
      warnings.push({ order: o.id, reason: "无物料用量清单" });
    const invalidQty =
      ![o.qty, o.done].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      remaining < 0;
    const sum = (field: "packed" | "ship" | "executed") =>
      invalidQty ||
      (!days.length && remaining) ||
      days.some((r) => r[field] === null)
        ? null
        : days.reduce((n, d) => n + d[field]!, 0);
    const problem = days.find((r) => r.flows.some((f) => f.shortage));
    const replenish = days
      .flatMap((d) => d.flows.filter((f) => f.shortage).map((f) => f.deadline))
      .sort()[0];
    const missed = days.some((d) =>
      d.flows.some((f) => f.demand && f.deadline < input.today),
    );
    if (missed)
      warnings.push({
        order: o.id,
        date: input.today,
        reason: "最晚到厂日在快照之前，需核对是否已备料",
      });
    const stop = days.find((d) => d.executed === 0);
    const ship = sum("ship");
    let finish = last?.date;
    for (const d of days)
      for (const f of d.flows)
        if (remaining > 0 && f.demand !== null && finish && f.use > finish)
          finish = f.use;
    const late = !!finish && validDay(o.due) && finish > o.due;
    const incomplete =
      ship === null || last?.planned !== remaining || !validDay(o.due);
    const risk = invalidQty
      ? "待核"
      : remaining === 0
        ? "已完成"
        : incomplete
          ? "待核"
          : (replenish && replenish <= input.today) ||
              (problem && problem.date <= input.today) ||
              late ||
              missed
            ? "紧急"
            : problem || ship! < remaining
              ? "预警"
              : "正常";
    summary.push({
      order: o.id,
      groups: [...new Set(days.map((s) => s.group))],
      start: days[0]?.date,
      end: last?.date,
      finish,
      plan: last?.planned ?? 0,
      executed: sum("executed"),
      packed: sum("packed"),
      ship,
      first: problem?.date,
      replenish,
      stop: stop?.date,
      recovery:
        stop && days.find((d) => d.date > stop.date && d.executed)?.date,
      limit:
        problem?.flows.filter((f) => f.shortage).map((f) => f.material) ?? [],
      continuous: new Set(
        days
          .filter((d) => d.executed && (!problem || d.date < problem.date))
          .map((d) => d.date),
      ).size,
      risk,
      late,
      incomplete,
    });
  }
  const pending = by(needs, (n) => n.material);
  for (const [id, pool] of pools) {
    const lines = pending.get(id) ?? [];
    if (!lines.length && !pool.data.bookings.length) continue;
    const m = materials.get(id)!;
    if (m.way !== "自购") {
      warnings.push({
        material: id,
        reason:
          (m.way ?? "供料待核，") + "不生成国内采购发运建议，请核对供料责任",
      });
      continue;
    }
    const opts = { ...input.shipping };
    if (opts.customQty != null && input.basis === "simulation") {
      const held = pool.data.transfers?.reduce((n, t) => n + t.qty, 0) ?? 0;
      opts.customQty = Math.max(0, round(opts.customQty - held));
    }

    const result = shipping(m, pools.get(id)!.data, lines, input.today, opts);
    if (/^(LOCAL|NEXT)-/.test(input.version)) identifyLots(result.advice);
    advice.push(...result.advice);
    warnings.push(...result.warnings);
  }
  return {
    rows,
    summary,
    advice,
    warnings,
    stocks: Object.fromEntries([...pools].map(([id, p]) => [id, p.data])),
    time: new Date().toISOString(),
    revision,
  };
}
