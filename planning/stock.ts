import { normalizeSourceUnit } from "../features/ainuoke-material-progress/confirmed-facts.ts";
import {
  round,
  validDay,
  type Basis,
  type Material,
  type Warning,
} from "./model.ts";

// The adapter supplies stable, namespaced detail IDs, never invoice numbers.
// A referenced event advances the same physical quantity. The child does not
// debit it again. Domestic events are cumulative receipts, opening is a single
// start-of-day factory snapshot, and plan is a separate hypothetical arrival.
const parents = {
  opening: [],
  domestic: [],
  extra: [],
  reserve: [],
  plan: [],
  lock: [],
  dispatch: ["reserve"],
  ship: ["reserve", "dispatch"],
  receive: ["ship"],
  issue: ["lock"],
  consume: ["issue", "lock"],
} as const;
type Kind = keyof typeof parents;
export type StockEvent = {
  id: string;
  material: string;
  qty: number | null;
  kind: Kind;
  date: string;
  unit: string;
  ref?: string;
  eta?: string;
  mode?: string;
  abnormal?: boolean;
  contract?: string; // Source check only. Split distinct access scopes into separate pools.
  fromDomestic?: boolean;
  pinned?: boolean;
  evidence?: "assumed" | "aggregate" | "cargo" | "undated";
  invoice?: string;
  cargoGroup?: string;
  booked?: string; // For reserve, date is proposed departure and booked is the booking day.
};
type Balances = {
  gross: number | null;
  received: number;
  locked: number;
  issued: number;
  consumed: number;
  debited: number;
  safety: number;
  domesticGross: number | null;
  reserved: number;
  dispatched: number;
  sent: number;
  transit: number;
  extra: number;
};
export type Stock = {
  opening: number | null;
  domestic: number | null;
  supplements?: Material["supplements"];
  // Unsatisfied safety floor, after all arrivals admitted by this basis.
  reserveDeficit?: number;
  safetyGap?: number;
  transfers?: { id: string; qty: number; mode?: string }[];
  grossArrivals?: { id: string; date: string; qty: number }[];
  // Physical, unreceived shipments not credited as arrivals. Never includes
  // a booking, a hypothetical plan, or goods already credited to safety stock.
  outstanding?: number;
  arrivals: { id: string; date: string; qty: number }[];
  bookings: {
    id: string;
    date: string;
    qty: number;
    mode: string;
    eta?: string;
    booked?: string;
  }[];
  warnings: Warning[];
  // Observed movements only. Missing / conflicted evidence remains in warnings.
  facts?: Balances;
};

// Ratios with physical definitions only. GR, cartons and weight/length need
// an explicit directional material factor. Do not infer the reverse rule.
const units = new Map<string, [string, number]>([
  ["M", ["m", 1]],
  ["米", ["m", 1]],
  ["YD", ["m", 0.9144]],
  ["码", ["m", 0.9144]],
  ["KG", ["g", 1000]],
  ["千克", ["g", 1000]],
  ["公斤", ["g", 1000]],
  ["G", ["g", 1]],
  ["克", ["g", 1]],
  ["个", ["pcs", 1]],
  ["打", ["pcs", 12]],
]);
function ratio(material: Material, raw: string) {
  const from = normalizeSourceUnit(raw),
    to = normalizeSourceUnit(material.unit);
  if (!from || !to) return null;
  if (from === to) return 1;
  const a = units.get(from.toUpperCase()),
    b = units.get(to.toUpperCase());
  if (a && b && a[0] === b[0]) return a[1] / b[1];
  const factor = material.factors?.[from];
  return typeof factor === "number" && factor > 0 && factor <= 1e9
    ? factor
    : null;
}
function validQty(qty: number, quantum?: number) {
  return (
    Number.isFinite(qty) &&
    qty >= 0 &&
    qty <= 1e12 &&
    (quantum === undefined ||
      (Number.isFinite(quantum) &&
        quantum > 0 &&
        Math.abs(qty / quantum - Math.round(qty / quantum)) < 1e-7))
  );
}
function same(a: StockEvent, b: StockEvent) {
  return (
    a.kind === b.kind &&
    a.material === b.material &&
    a.date === b.date &&
    a.qty === b.qty &&
    a.unit === b.unit &&
    a.ref === b.ref &&
    a.eta === b.eta &&
    a.mode === b.mode &&
    a.contract === b.contract &&
    a.abnormal === b.abnormal &&
    a.booked === b.booked &&
    a.pinned === b.pinned &&
    a.fromDomestic === b.fromDomestic
  );
}

export function stock(
  material: Material,
  events: StockEvent[],
  today: string,
  basis: Basis,
): Stock {
  const warnings: Warning[] = [],
    arrivals: Stock["arrivals"] = [],
    bookings: Stock["bookings"] = [];
  const facts: Balances = {
    gross: null,
    received: 0,
    locked: 0,
    issued: 0,
    consumed: 0,
    debited: 0,
    safety: material.safety ?? 0,
    domesticGross: null,
    reserved: 0,
    dispatched: 0,
    sent: 0,
    transit: 0,
    extra: 0,
  };
  const warn = (reason: string, event?: StockEvent) => {
    warnings.push({
      material: material.id,
      reason,
      date: event?.date ?? today,
      source: event?.id,
    });
  };
  if (material.stale) warn("数据过期");
  if (material.review) warn(material.review);
  if (!material.contracts.length || material.contracts.some((c) => !c.trim()))
    warn("库存授权合同待核");
  if (!validDay(today)) warn("业务日无效");
  if (!normalizeSourceUnit(material.unit)) warn("缺少单位");
  if (!validQty(facts.safety, material.quantum)) warn("安全库存或计量精度无效");
  if (warnings.length)
    return { opening: null, domestic: null, arrivals, bookings, warnings };

  let factoryOK = true,
    domesticOK = true,
    transitOK = true;
  const invalidate = (kind: Kind) => {
    if (["opening", "receive", "lock", "issue", "consume"].includes(kind))
      factoryOK = false;
    if (["domestic", "reserve", "dispatch", "ship"].includes(kind))
      domesticOK = false;
    if (kind === "receive" || kind === "ship") transitOK = false;
  };
  const byId = new Map<string, StockEvent>(),
    failed = new Set<string>();
  const reject = (event: StockEvent, reason: string) => {
    warn(reason, event);
    failed.add(event.id);
    invalidate(event.kind);
  };
  for (const event of events) {
    if (!Object.hasOwn(parents, event.kind)) {
      factoryOK = domesticOK = transitOK = false;
      reject(event, "未知库存事件");
      continue;
    }
    const previous = byId.get(event.id);
    if (previous) {
      if (!same(previous, event)) {
        reject(event, "同一流水明细内容冲突");
        invalidate(previous.kind);
      }
      continue;
    }
    byId.set(event.id, event);
  }
  const ledger = new Map<string, StockEvent & { qty: number }>();
  for (const event of byId.values()) {
    const { id, kind, qty, date, contract } = event;
    if (failed.has(id)) continue;
    const factor = ratio(material, event.unit);
    if (
      !id?.trim() ||
      event.material !== material.id ||
      (contract !== undefined && !material.contracts.includes(contract))
    ) {
      reject(event, "流水身份或合同归属待核");
    } else if (
      !validDay(date) ||
      (date > today && kind !== "reserve" && kind !== "plan")
    ) {
      reject(event, "缺少有效流水日期或实际日期在未来");
    } else if (event.abnormal && kind !== "reserve" && kind !== "ship") {
      reject(event, "流水状态异常");
    } else if (!factor) {
      reject(event, "单位冲突或缺少可靠换算依据");
    } else if (
      qty === null ||
      !validQty(qty) ||
      !validQty(qty * factor, material.quantum) ||
      (qty > 0 && round(qty * factor) === 0)
    ) {
      reject(event, "缺少数量或超出计量范围");
    } else {
      ledger.set(id, { ...event, qty: round(qty * factor) });
    }
  }

  // Validate links independently of input ordering. A parent cannot be
  // exhausted twice even when there are many partial receipts / withdrawals.
  const linked = new Map<string, number>();
  for (const event of ledger.values()) {
    if (event.ref === undefined) continue;
    const parent = ledger.get(event.ref);
    const accepted: readonly string[] = parents[event.kind];
    if (
      !parent ||
      !accepted.includes(parent.kind) ||
      (parent.kind !== "reserve" && event.date < parent.date) ||
      (parent.kind === "reserve" && parent.booked && event.date < parent.booked)
    ) {
      reject(event, "关联流水缺失、类型或日期冲突");
      continue;
    }
    const used = round((linked.get(parent.id) ?? 0) + event.qty);
    linked.set(parent.id, used);
    if (used > parent.qty) {
      reject(event, "关联明细累计数量超过原流水");
      invalidate(parent.kind);
    }
  }
  const openings = [...ledger.values()].filter((e) => e.kind === "opening");
  if (openings.length !== 1) {
    factoryOK = false;
    warn(openings.length ? "存在多个工厂期初快照" : "无可靠库存");
  } else {
    facts.gross = openings[0].qty;
  }
  let outstanding = 0,
    projected = 0;
  const transfers = new Set<string>();
  if (!transitOK) warn("在途数量无法可靠核实，复核实发及到厂明细后再补运");
  for (const event of ledger.values()) {
    const { id, kind, qty, date, ref, eta, mode, booked } = event;
    if (failed.has(id)) continue;
    const left = Math.max(0, round(qty - (linked.get(id) ?? 0)));
    if (
      ["receive", "lock", "issue", "consume"].includes(kind) &&
      date < openings[0]?.date
    ) {
      warn("期初前流水已含于快照，不再调整库存", event);
      continue;
    }
    switch (kind) {
      case "opening":
        break;
      case "extra":
        facts.extra = round(facts.extra + qty);
        break;
      case "domestic":
        facts.domesticGross = round((facts.domesticGross ?? 0) + qty);
        break;
      case "receive":
        facts.received = round(facts.received + qty);
        break;
      case "lock":
      case "issue":
      case "consume": {
        const field =
          kind === "lock" ? "locked" : kind === "issue" ? "issued" : "consumed";
        facts[field] = round(facts[field] + qty);
        if (!ref) facts.debited = round(facts.debited + qty);
        break;
      }
      case "reserve": {
        if (!left) break;
        facts.reserved = round(facts.reserved + left);
        const suspect =
          event.abnormal ||
          !mode?.trim() ||
          (booked && (!validDay(booked) || booked > today || booked > date)) ||
          (eta && (!validDay(eta) || eta < date));
        if (suspect) warn("预约信息异常，请核实原预约", event);
        if (date < today) warn("已预约未出运，超过计划出运日", event);
        bookings.push({
          id,
          date,
          qty: left,
          mode: suspect ? "待核" : (mode ?? "待核"),
          booked,
          eta: suspect ? undefined : eta,
        });
        break;
      }
      case "dispatch":
        facts.dispatched = round(facts.dispatched + left);
        if (left) warn("已出库未关联出运，暂停重复分配", event);
        break;
      case "ship":
        facts.sent = round(facts.sent + qty);
        facts.transit = round(facts.transit + left);
        if (!left) break;
        // Transport trouble invalidates the ETA, not the fact of departure.
        if (event.abnormal) warn("运输状态异常", event);
        else if (!eta || !validDay(eta) || eta < date)
          warn("在途缺少有效预计到厂日期", event);
        else if (eta < today) warn("到厂延期，在途已超过预计日", event);
        else if (transitOK && basis !== "confirmed") {
          arrivals.push({ id, date: eta, qty: left });
          break;
        }
        outstanding = round(outstanding + left);
        break;
      case "plan":
        if (date < today) warn("模拟到货日期已过期", event);
        else if (basis === "simulation" && qty) {
          if (event.fromDomestic) {
            projected = round(projected + qty);
            transfers.add(id);
          }
          arrivals.push({ id, date, qty });
        }
        break;
    }
  }
  // Never let future supplier lots cure a deficit in the physical ledger.
  const supplements = basis === "simulation" ? material.supplements : undefined;
  const extra = round(supplements?.reduce((n, s) => n + s.qty, 0) ?? 0);
  if (
    supplements?.some(
      (s) =>
        !validDay(s.ready) || s.qty <= 0 || !validQty(s.qty, material.quantum),
    ) ||
    !validQty(extra, material.quantum)
  ) {
    domesticOK = false;
    warn("补料日期或数量待核");
  }
  const balance =
    facts.domesticGross === null
      ? null
      : round(
          facts.domesticGross - facts.reserved - facts.dispatched - facts.sent,
        );
  if (balance !== null && balance < 0) {
    domesticOK = false;
    warn("已出运、预约及待分配出库超出国内入库");
  }
  if (
    projected > 0 &&
    (!domesticOK || balance === null || round(balance + extra) < projected)
  ) {
    warn("模拟发运超过国内可发量或国内余额待核，已暂停该池模拟调拨");
    for (let i = arrivals.length - 1; i >= 0; i--)
      if (transfers.has(arrivals[i].id)) arrivals.splice(i, 1);
    projected = 0;
  }
  arrivals.sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  bookings.sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  let opening: number | null = null,
    domestic: number | null = null;
  let reserveDeficit: number | undefined;
  let safetyGap: number | undefined;
  const grossArrivals =
    facts.safety > 0 ? arrivals.map((a) => ({ ...a })) : undefined;
  if (factoryOK && facts.gross !== null) {
    const free = round(facts.gross + facts.received - facts.debited);
    if (free < 0) warn("领用、消耗及锁定超出工厂库存");
    else {
      opening = Math.max(0, round(free - facts.safety));
      // A safety floor still applies when the pool began below it.
      reserveDeficit = Math.max(0, round(facts.safety - free));
      safetyGap = reserveDeficit;
      for (const arrival of arrivals) {
        if (reserveDeficit <= 0) break;
        const filled = Math.min(reserveDeficit, arrival.qty);
        arrival.qty = round(arrival.qty - filled);
        reserveDeficit = round(reserveDeficit - filled);
      }
    }
  }
  if (domesticOK && balance !== null)
    domestic = round(balance + extra - projected);
  return {
    opening,
    domestic,
    ...(supplements?.length ? { supplements } : {}),
    reserveDeficit,
    safetyGap,
    grossArrivals,
    transfers: transfers.size
      ? (grossArrivals ?? arrivals)
          .filter((a) => transfers.has(a.id))
          .map((a) => ({ id: a.id, qty: a.qty, mode: ledger.get(a.id)?.mode }))
      : undefined,
    outstanding: transitOK ? outstanding : undefined,
    arrivals: arrivals.filter((a) => a.qty > 0),
    bookings,
    warnings,
    facts,
  };
}
