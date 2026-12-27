import { moveModes } from "../server/cargo/tracking-values.ts";
import { plus, round, validDay, type Material, type Warning } from "./model.ts";
import type { Stock } from "./stock.ts";

export const strategies = [
  "保障生产",
  "成本优先",
  "减少加急",
  "合并批次",
  "维持预约",
  "自定义",
] as const;

type Mode = {
  name: string;
  days: number;
  rate?: number; // simulation only, per base unit of this material
  urgent?: boolean;
  weekdays?: number[]; // departure days, 0 is Sunday (UTC date-only)
};

export type ShippingOptions = {
  strategy: (typeof strategies)[number];
  modes: Mode[];
  holidays?: string[];
  bookingDays?: number;
  pickupDays?: number;
  customsDays?: number;
  supplierDays?: number;
  extraDays?: number;
  ready?: string;
  supplierDate?: string;
  departure?: string;
  customMode?: string;
  customQty?: number;
  allowed?: string[];
};

// The caller has already scoped one authorized pool and subtracted usable
// factory stock and applicable in-transit supply. Never pass cumulative gaps.
export type Need = {
  material: string;
  order: string;
  date: string;
  use: string;
  qty: number;
};
export type Advice = Need & {
  mode: string;
  available: number | null;
  depart: string | null;
  eta: string | null;
  latest: string | null;
  inbound: string | null;
  supplier: string | null;
  purchase: string | null;
  bookBy: string | null;
  batch: string;
  urgent: boolean;
  cost: number | null;
  late: number | null;
  booking?: string;
  booked?: string;
  reason: string;
  status: "建议" | "预约" | "待补" | "待核";
};

export function defaults(): ShippingOptions {
  // Reuse Next's four recommendation modes. Air follows the separate D224-A
  // direct freight rule. No production transport settings or rates are changed.
  const modes: Mode[] = moveModes.map(([name, days]) => ({
    name,
    days,
    urgent: name === "快递" || name === "快陆",
  }));
  modes.push({ name: "空运", days: 6, urgent: true });
  return { strategy: "保障生产", modes: modes.sort((a, b) => b.days - a.days) };
}

const validDays = (n: number) => Number.isInteger(n) && n >= 0 && n <= 3650;
// Keep the ISO date-only wire format across both ends of the calendar.
// Slicing an extended ISO year would otherwise corrupt ordering and weekdays.
function shift(date: string | null, days: number) {
  if (!date) return null;
  const out = plus(date, days);
  return validDay(out) ? out : null;
}
const latestOf = (...dates: string[]) =>
  dates.reduce((a, b) => (a > b ? a : b));
const delay = (date: string, eta: string | null) =>
  date && eta
    ? Math.max(0, (Date.parse(eta) - Date.parse(date)) / 86400000)
    : null;

type Route = Mode & { duration: number; depart: string; eta: string };

function calendar(today: string, options: ShippingOptions) {
  const {
    bookingDays = 0,
    pickupDays = 0,
    customsDays = 0,
    supplierDays = 0,
    extraDays = 0,
  } = options;
  const holidays = new Set(options.holidays);
  if (
    !validDay(today) ||
    !strategies.includes(options.strategy) ||
    ![bookingDays, pickupDays, customsDays, supplierDays, extraDays].every(
      validDays,
    ) ||
    [...holidays].some((d) => !validDay(d)) ||
    [options.ready, options.supplierDate, options.departure].some(
      (d) => d && !validDay(d),
    ) ||
    (options.strategy === "自定义" &&
      options.customQty !== undefined &&
      (!Number.isFinite(options.customQty) || options.customQty < 0))
  )
    return null;

  // Transit stays in calendar days. Closures and vehicle schedules affect
  // eligible departure dates only, in *both* directions of the calculation.
  function slot(mode: Mode, day: string | null, dir: 1 | -1) {
    while (
      day &&
      (holidays.has(day) ||
        (mode.weekdays && !mode.weekdays.includes(new Date(day).getUTCDay())))
    ) {
      day = shift(day, dir);
    }
    return day;
  }
  const supplierReady = options.supplierDate
    ? shift(options.supplierDate, supplierDays)
    : today;
  if (!supplierReady) return null;
  const ready = latestOf(today, options.ready || today, supplierReady);
  const pickup = shift(ready, pickupDays);
  const booked = shift(today, bookingDays);
  if (!pickup || !booked) return null;
  const first = latestOf(pickup, booked, options.departure || today);
  const routes: Route[] = [];
  for (const mode of options.modes) {
    if (
      !mode.name.trim() ||
      !validDays(mode.days) ||
      routes.some((r) => r.name === mode.name) ||
      (mode.weekdays &&
        (!mode.weekdays.length ||
          !mode.weekdays.every(
            (d) => Number.isInteger(d) && d >= 0 && d <= 6,
          ))) ||
      (mode.rate !== undefined &&
        (!Number.isFinite(mode.rate) || mode.rate < 0))
    )
      return null;
    const depart = slot(mode, first, 1);
    const duration = mode.days + customsDays + extraDays;
    const eta = shift(depart, duration);
    if (!depart || !eta || !validDays(duration)) return null;
    routes.push({ ...mode, duration, depart, eta });
  }
  routes.sort((a, b) => b.days - a.days);
  const candidates = routes.filter(
    (r) => !options.allowed || options.allowed.includes(r.name),
  );

  function deadlines(date: string, mode: Route, purchaseDays?: number) {
    const latest = slot(mode, shift(date, -mode.duration), -1);
    const inbound = shift(latest, -pickupDays);
    const supplier = shift(inbound, -supplierDays);
    const bookBy = shift(latest, -bookingDays);
    if (!latest || !inbound || !supplier || !bookBy) return null;
    const purchase =
      purchaseDays !== undefined && validDays(purchaseDays)
        ? shift(supplier, -purchaseDays)
        : null;
    return {
      latest,
      inbound,
      supplier,
      purchase,
      bookBy,
    };
  }
  return { routes, candidates, deadlines };
}

function select(routes: Route[], deadline: string, opts: ShippingOptions) {
  const viable = routes.filter((r) => r.eta <= deadline);
  const fastest = (rs: Route[]) =>
    rs.reduce((a, b) => (a.eta <= b.eta ? a : b));
  if (opts.strategy === "自定义")
    return {
      route: routes.find((r) => r.name === opts.customMode),
      reason: "指定方式及数量上限",
    };
  if (!routes.length) return { route: undefined, reason: "未配置适用运输方式" };
  if (opts.strategy === "减少加急") {
    const ordinary = viable.find((r) => !r.urgent);
    if (ordinary) return { route: ordinary, reason: "常规运输可按时到厂" };
    const regular = routes.filter((r) => !r.urgent);
    if (!viable.length && regular.length)
      return {
        route: fastest(regular),
        reason: "加急仍晚，保留常规运输并协调排单",
      };
  }
  if (!viable.length)
    return { route: fastest(routes), reason: "最快可达方式仍晚，需调整排单" };
  if (opts.strategy === "成本优先") {
    if (viable.every((r) => r.rate !== undefined))
      return {
        route: viable.reduce((a, b) => (a.rate! <= b.rate! ? a : b)),
        reason: "按期方案中模拟单价最低",
      };
    return { route: viable[0], reason: "模拟运价不全，按最慢可行方式" };
  }
  return { route: viable[0], reason: "按时到厂的最慢可行方式" };
}

export function shipping(
  material: Material,
  stock: Pick<Stock, "domestic" | "bookings" | "supplements">,
  needs: Need[],
  today: string,
  options: ShippingOptions,
): { advice: Advice[]; warnings: Warning[] } {
  const advice: Advice[] = [];
  const warnings: Warning[] = [];
  const warn = (reason: string, need?: Need, source?: string) =>
    warnings.push({
      reason,
      order: need?.order || undefined,
      material: material.id,
      date: need?.date || undefined,
      source,
    });
  if (!needs.length && !stock.bookings.length) return { advice, warnings };
  const settings = {
    ...options,
    ready: options.ready ?? material.ready,
    supplierDate: options.supplierDate ?? material.supplierDate,
    allowed:
      material.allowed?.filter(
        (m) => !options.allowed || options.allowed.includes(m),
      ) ?? options.allowed,
  };
  const schedule = calendar(today, settings);
  const supplierDate = options.supplierDate ?? material.supplierDate;
  const validQty = (qty: number) =>
    Number.isFinite(qty) &&
    qty >= 0 &&
    qty <= 1e12 &&
    (material.quantum === undefined ||
      (material.quantum > 0 &&
        Number.isFinite(material.quantum) &&
        Math.abs(qty / material.quantum - Math.round(qty / material.quantum)) <
          1e-7));
  const blocked =
    material.review ||
    (material.stale && "数据过期") ||
    (!material.unit && "物料单位缺失") ||
    (options.strategy === "自定义" &&
      options.customQty !== undefined &&
      !validQty(options.customQty) &&
      "自定义出运数量或计量规格异常") ||
    (!schedule && "运输参数或日期无效");
  let free = stock.domestic;
  if (free !== null && !validQty(free)) free = null;
  let budget =
    options.strategy === "自定义" ? (options.customQty ?? Infinity) : Infinity;
  const pending = needs
    .filter((n) => {
      if (
        !n.order ||
        n.material !== material.id ||
        !validQty(n.qty) ||
        !validDay(n.date) ||
        !validDay(n.use) ||
        n.date > n.use
      ) {
        warn("出运需求的归属、数量或日期待核", n);
        return false;
      }
      return n.qty > 0;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const empty = (n: Need): Advice => ({
    ...n,
    available: free,
    mode: "",
    batch: "",
    depart: null,
    eta: null,
    latest: null,
    inbound: null,
    supplier: null,
    purchase: null,
    bookBy: null,
    urgent: false,
    cost: null,
    late: null,
    status: "待核",
    reason: "",
  });

  // Reservations have already reduced domestic free stock. They cover the
  // *need* once, never count as dispatched supply, and never deduct stock twice.
  const bookings = stock.bookings
    .map((b) => {
      const mode = schedule?.routes.find((r) => r.name === b.mode);
      const day = validDay(b.date) ? b.date : null;
      const eta = b.eta
        ? day && validDay(b.eta) && b.eta >= day
          ? b.eta
          : null
        : day && mode
          ? shift(day, mode.duration)
          : null;
      const current = !!day && day >= today && !!eta;
      return { ...b, day, eta, modeInfo: mode, current };
    })
    // An expired departure is not active supply even if its original ETA
    // precedes the arrival of a valid booking. Keep it for reconciliation.
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        Number(!a.eta) - Number(!b.eta) ||
        (a.eta ?? "").localeCompare(b.eta ?? "") ||
        a.id.localeCompare(b.id),
    );
  const seen = new Set<string>();
  let reserved = 0;
  for (const b of bookings) {
    if (!b.id || seen.has(b.id) || !validQty(b.qty) || b.qty <= 0) {
      warn("预约记录重复或数量无效，暂停出运建议", undefined, b.id);
      return { advice, warnings };
    }
    seen.add(b.id);
    reserved = round(reserved + b.qty);
  }
  // If the first reservation is late, preserve it for a later need when
  // possible. Even then never ship more than total needs less bookings.
  let unbooked = Math.max(
    0,
    round(pending.reduce((sum, n) => sum + n.qty, 0) - reserved),
  );
  let cursor = 0;
  function cover(n: Need, qty: number) {
    const b = bookings[cursor];
    const late = delay(n.date, b.eta);
    const overdue = b.day && b.day < today;
    const reason = overdue
      ? "已过预约出运日，未确认发出"
      : !b.day || !b.eta
        ? "预约日期或到厂时效待核"
        : late
          ? "预约预计晚到，先协调原预约再改运"
          : n.order
            ? "已预约未出运，按期需跟进"
            : "预约未匹配缺口，核对用途";
    const deadlines =
      b.modeInfo && n.date && schedule
        ? schedule.deadlines(n.date, b.modeInfo, material.purchaseDays)
        : {};
    advice.push({
      ...empty(n),
      ...deadlines,
      status: "预约",
      qty,
      booked: b.booked,
      booking: b.id,
      mode: b.mode,
      depart: b.day,
      eta: b.eta,
      late,
      batch: b.id,
      urgent: !!b.modeInfo?.urgent,
      reason,
    });
    if (!b.current || late || !n.order)
      warn(reason, n.date || !b.day ? n : { ...n, date: b.day }, b.id);
    b.qty = round(b.qty - qty);
    if (!b.qty) cursor++;
  }

  // Apply prior holds to the earliest supply first. Only the unconsumed
  // tail of the dated lots can still be dispatched. Each lot keeps its
  // own departure constraints, even under the combined-batch strategy.
  type Supply = {
    qty: number;
    ready?: string;
    calendar: ReturnType<typeof calendar>;
    combined?: Route;
    batch?: string;
  };
  const supplies: Supply[] = [];
  let current = free ?? 0;
  for (const lot of [...(stock.supplements ?? [])].sort((a, b) =>
    b.ready.localeCompare(a.ready),
  )) {
    const qty = Math.min(current, lot.qty);
    if (qty > 0)
      supplies.push({
        qty,
        ready: lot.ready,
        calendar: calendar(today, {
          ...settings,
          ready: latestOf(settings.ready || today, lot.ready),
        }),
      });
    current = round(current - qty);
  }
  if (current > 0) supplies.push({ qty: current, calendar: schedule });
  supplies.reverse();
  let index = 0;
  let seq = 0;
  for (const n of pending) {
    let rest = n.qty;
    while (rest > 0 && cursor < bookings.length) {
      const b = bookings[cursor];
      const onTime = b.current && b.eta && b.eta <= n.date;
      const qty = Math.min(
        b.qty,
        onTime ? rest : Math.max(0, round(rest - unbooked)),
      );
      if (!qty) break;
      cover(n, qty);
      rest = round(rest - qty);
    }
    if (!rest) continue;
    unbooked = Math.max(0, round(unbooked - rest));
    const hold = (
      reason: string,
      status: "待补" | "待核" = "待核",
      route?: Route,
    ) => {
      // A conditional deadline helps purchasing even if there is nothing to
      // dispatch yet. Do not project a departure, ETA or cost in this case.
      const due =
        route && schedule
          ? schedule.deadlines(n.date, route, material.purchaseDays)
          : {};
      advice.push({
        ...empty(n),
        ...due,
        mode: route?.name ?? "",
        qty: rest,
        status,
        reason,
      });
      warn(reason, n);
    };
    if (blocked || !schedule) {
      hold(blocked || "运输参数待核");
      continue;
    }
    if (options.strategy === "维持预约") {
      hold("预约未覆盖，维持原计划不新增", "待补");
      continue;
    }
    if (free === null) {
      hold("国内可发数量待核");
      continue;
    }
    while (rest > 0) {
      const lot = supplies[index];
      const active = lot ? lot.calendar : schedule;
      if (!active) {
        hold("补料运输日期无效");
        break;
      }
      const selection = lot?.combined
        ? { route: lot.combined, reason: "与同料首批合并出运" }
        : select(active.candidates, n.date, options);
      const r = selection.route;
      if (!r) {
        hold("适用运输方式缺失或受限");
        break;
      }
      const deadlines = active.deadlines(n.date, r, material.purchaseDays);
      if (!deadlines) {
        hold("运输倒排超出有效日期范围");
        break;
      }
      if (!lot || !budget) {
        hold(
          !budget ? "超出自定义数量上限" : "国内可发不足，需催供应商补齐",
          "待补",
          r,
        );
        break;
      }
      const qty = Math.min(rest, lot.qty, budget);
      const late = delay(n.date, r.eta);
      const reason = [
        selection.reason,
        late && `预计晚 ${late} 天`,
        supplierDate && supplierDate > today && `供应商交货 ${supplierDate}`,
        lot.ready && `补料可发 ${lot.ready}`,
      ]
        .filter(Boolean)
        .join("，");
      const batch = lot.batch ?? `${material.id}-${++seq}`;
      if (options.strategy === "合并批次") {
        lot.combined = r;
        lot.batch = batch;
      }
      advice.push({
        ...empty(n),
        ...deadlines,
        status: "建议",
        qty,
        mode: r.name,
        depart: r.depart,
        eta: r.eta,
        late,
        batch,
        urgent: !!r.urgent,
        cost: r.rate === undefined ? null : round(r.rate * qty),
        reason,
      });
      if (late) warn("运输时间不足，" + reason, n);
      lot.qty = round(lot.qty - qty);
      if (!lot.qty) index++;
      free = round(free - qty);
      budget = budget === Infinity ? budget : round(budget - qty);
      rest = round(rest - qty);
    }
  }
  while (cursor < bookings.length) {
    const b = bookings[cursor];
    cover(
      { material: material.id, order: "", date: "", use: "", qty: b.qty },
      b.qty,
    );
  }
  return { advice, warnings };
}
