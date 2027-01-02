// Shared read-only arithmetic. Source lines never change when a user tries a different convention.
export type AmountLine = { id: string; no: string; date: string; n: number };
// Source evidence stays server-side. Only the selected, converted rates are
// published on the material detail view, never on the shared event ledger.
export const spoolBasis = Symbol("yards-per-spool");
export const garmentBasis = Symbol("garment-basis");
export type Demand = Omit<AmountLine, "no"> & {
  [spoolBasis]?: number | null;
  [garmentBasis]?: { colors: string[]; gross: number | null; loss?: number | null; pieces?: number | null };
  way: string;
  part: string;
  info: string;
  w: string;
  g: string;
  code: string;
  follow: string;
  rawWay?: string;
  requestUnit?: string;
  purchaseUnit?: string;
  receiptUnit?: string;
  sourceColor?: string;
  createdAt?: string;
  styleColor?: string;
  sizes?: string;
  purchaseIds?: string[];
};
export type Receipt = AmountLine & {
  e: number | null;
  lot: string;
  unit?: string;
  buy: string;
};
export type Purchase = AmountLine & {
  unit?: string;
  cap: number | null;
  supplier: string;
  due: string;
};
export type Issue = AmountLine & { e: number | null; rid: string; sid: string; domestic?: true };
// Keep the paired GPS allocation through request-local copies without
// adding internal keys to material events or legacy serialized responses.
export const allocationId = Symbol("shipment-allocation");
export type Shipment = AmountLine & {
  [allocationId]?: string;
  freightParts?: import("./freight-events.js").FreightPart[];
  freightHeld?: boolean;
  e: number | null;
  day: string;
  mode: string;
  inv: string;
  unit?: string;
  orig: string[];
  eta: string;
  arr: string;
  src: string;
  status: string;
  outbound?: "shipped" | "waiting" | "conflict";
  out: string;
  count: number;
  group: string;
  review: boolean;
};
export type Material = {
  id: string;
  contract: string;
  order: string;
  style: string;
  brand: string;
  name: string;
  kind: string;
  spec: string;
  color: string;
  unit: string;
  supplier: string;
  d: Demand[];
  ps: Purchase[];
  i: Receipt[];
  o: Issue[];
  b: Shipment[];
  review: string[];
  incomplete: boolean;
  unverified: boolean;
  applicable: string;
  garment?: { color: string; pieces: number | null; usage: number | null }[];
  unitStatus?: "missing" | "conflict" | "shipment";
  unitMixed?: boolean;
  receiptVoids?: string[];
  demand?: import("./demand-contract.js").DemandState;
};
export type Options = { trim: boolean; extra: boolean };
export const columns = [
  "品牌",
  "工厂款号",
  "品名",
  "采购方式",
  "规格成分",
  "颜色",
  "单位",
  "需求",
  "实际需求",
  "采购",
  "入库数",
  "需求入库差",
  "最大入库数",
  "多余仓",
  "出库含多余仓",
  "出运数",
  "预约出运数",
  "已出运",
  "未出运",
  "已到厂数量",
  "预计到柬日期",
  "供应商",
  "采购入库差",
  "实物入库（含多余仓）",
  "大身颜色",
  "对应色订单数",
  "单耗（含损耗）",
] as const;
export const round = (n: number) => Number(n.toFixed(8)) || 0;
// Quantities are split only at read time. Keep the source allocation, issue,
// extra stock and dispatch totals unique even when trucks arrive on different days.
export function arrivalSlices(b: Shipment): Shipment[] {
  if (!b.freightParts?.length || b.freightHeld) return [b];
  const portions = freightQuantities(b.n,b.freightParts);
  return portions.map(({day,n},i)=>({
    ...b, freightParts:undefined, n, e:i===portions.length-1?b.e:0,
    arr:day, src:day?"manual":"",
  }));
}

export function freightQuantities(qty:number,parts:NonNullable<Shipment["freightParts"]>) {
  const result=parts.filter(p=>p.verified).map(p=>({day:p.day,n:p.amount}));
  const remaining=round(qty-sum(result));
  if(remaining>0)result.push({day:"",n:remaining});
  return result;
}
export function sum<T extends { n: number }>(
  rows: readonly T[],
  value: (x: T) => number = (x) => x.n,
) {
  return round(rows.reduce((s, r) => s + value(r), 0));
}
export const domesticIssue = (o: Issue) => o.domestic === true && !o.sid;
export const domesticTotal = (r: Material, extra: boolean) =>
  total(r.o.filter(domesticIssue), extra);
export const missing = (r: Material) =>
  r.o.filter((o) => !domesticIssue(o) && (!o.sid || !r.b.some((b) => b.id === o.sid)));

// Preserve a warning even when the displayed balance floors to zero.
export function domesticMismatch(r: Material, day: string) {
  if (!r.o.some(domesticIssue)) return false;
  const sent = r.b.filter(b => sentShipment(b, day));
  return [false, true].some(extra => {
    const used = domesticTotal(r, extra), stock = total(r.i, extra), shipped = total(sent, extra);
    return used !== null && stock !== null && shipped !== null && round(stock - shipped - used) < 0;
  });
}
// Older unpaired ledgers have no warehouse proof. Do not promote them on
// the strength of a date or quantity alone.
export const shipped = (b: Shipment) =>
  b.outbound ? b.outbound === "shipped" : b.status === "生效";
type Movement = { outbound?: Shipment["outbound"]; day: string | null; ledgerIssue?: string };
export const sentShipment = (b: Movement, day: string) =>
  !b.ledgerIssue && (b.outbound ? b.outbound === "shipped" : !!b.day && b.day <= day);
export const reservedShipment = (b: Movement, day: string) =>
  !b.ledgerIssue && (b.outbound ? b.outbound === "waiting" : !!b.day && b.day > day);
export const draft = (r: Material) => r.b.filter((b) => b.status === "草拟");
export const base = (r: Material) => r.d.filter((d) => d.way !== "厂供");
export const main = (r: Material) =>
  r.d.filter((d) => d.way === "厂供" && d.part === "大身");
export const strips = (r: Material) =>
  r.d.filter((d) => d.way === "厂供" && d.part === "捆条");
export const customer = (r: Material) => r.d[0]?.way === "客供";
export const ways = (r: Material) =>
  r.demand?.status === "overseas"
    ? "海外采购"
    : [...new Set(r.d.map((d) => d.way))].join(" / ");
export const fabric = (r: Material) => r.kind === "面料";
export const spec = (r: Material) =>
  [r.spec, r.d[0]?.g && r.d[0].g + " g/m²", r.d[0]?.w && r.d[0].w + " cm"]
    .filter(Boolean)
    .join(" · ");
export const iname = (r: Material) =>
  r.name + (r.color === "通用" ? "" : " · " + r.color);
export const quantity = (t: { n: number; e: number | null }, extra = false) =>
  extra && t.e === null ? null : round(t.n + (extra ? (t.e ?? 0) : 0));
export function total(rows: { n: number; e: number | null }[], extra: boolean) {
  return extra && rows.some((t) => t.e === null)
    ? null
    : sum(rows, (t) => quantity(t, extra)!);
}
export function balance(received: number | null, actual: number | null) {
  return received === null || actual === null ? null : round(received - actual);
}
// A receipt identifies a PO by number. The source projection has already
// de-duplicated detail IDs. Sum a PO's lines before applying each receipt once.
export type PurchaseTotal = {
  no: string;
  ordered: number;
  received: number;
  physical: number | null;
};
type Allocation = { reason: string; orders: PurchaseTotal[] };
const hold = (reason: string): Allocation => ({ reason, orders: [] });
export function allocateReceipts(r: Material): Allocation {
  if (!r.ps.length) return hold("未见采购单");
  const orders = new Map<string, PurchaseTotal>();
  for (const p of r.ps) {
    if (!p.id || !p.no || !Number.isFinite(p.n) || p.n <= 0)
      return hold("采购单号或数量待核");
    if (!p.unit || p.unit !== r.unit) return hold("采购单位待核");
    const entry = orders.get(p.no) ?? { no: p.no, ordered: 0, received: 0, physical: 0 };
    entry.ordered = round(entry.ordered + p.n);
    orders.set(p.no, entry);
  }
  for (const i of r.i) {
    const entry = orders.get(i.buy);
    if (!i.id || !i.no || !entry) return hold("入库归属待核");
    if (!i.unit || i.unit !== r.unit) return hold("入库单位待核");
    entry.received = round(entry.received + i.n);
    const amount = quantity(i, true);
    entry.physical = entry.physical === null || amount === null
      ? null
      : round(entry.physical + amount);
  }
  const entries = [...orders.values()];
  if (entries.some((p) => !Number.isFinite(p.received) || p.received < 0))
    return hold("净入库数量待核");
  return { reason: "", orders: entries };
}

export function purchaseReceipts(r: Material) {
  const allocation = r.incomplete || r.unitMixed
    ? hold("单据或单位待核")
    : allocateReceipts(r);
  let short = 0;
  let over = 0;
  for (const p of allocation.orders) {
    const diff = round(p.received - p.ordered);
    if (diff < 0) short = round(short - diff);
    else over = round(over + diff);
  }
  return {
    ...allocation,
    short,
    over,
    // Only the display column nets the signed PO differences. Keep the
    // individual allocations for receipt inspection and supplier follow-up.
    difference: allocation.reason ? null : round(over - short),
  };
}

// Only used when every batch has an arrival date through today. The V4
// ledger includes historical ETA entries, which are not recorded arrivals.
function arrivalLabel(r: Material) {
  if (
    r.unitMixed ||
    r.b.some(
      (b) =>
        b.review ||
        !shipped(b) ||
        !b.unit ||
        b.unit !== r.unit ||
        b.n <= 0 ||
        b.arr < b.day ||
        (b.src !== "recorded" && b.src !== "manual" && b.src !== "eta"),
    )
  )
    return "待核";
  return r.b.some((b) => b.src === "eta") ? "含预计日补录" : "已发批次均到厂";
}
export function values(
  r: Material,
  { trim, extra }: Options,
  today: string,
  purchases = purchaseReceipts(r),
) {
  const own = base(r),
    body = main(r);
  const req = r.incomplete ? null : sum(own.length ? own : r.d);
  const actual =
    r.unverified || r.incomplete
      ? null
      : body.length
        ? round(sum(body) + (trim ? sum(strips(r)) : 0))
        : own.length
          ? req
          : null;
  const mixedPurchase =
    r.demand && (r.unitMixed || r.ps.some((p) => p.unit && p.unit !== r.unit));
  const received = r.incomplete ? null : sum(r.i);
  const uncertain = r.incomplete || r.b.some(b => b.outbound &&
    (b.outbound === "conflict" || !b.unit || b.unit !== r.unit));
  const split = !uncertain && r.b.every((t) => t.outbound || t.day);
  const sent = split
    ? total(
        r.b.filter((b) => sentShipment(b, today)),
        extra,
      )
    : null;
  const reserved = split
    ? total(
        r.b.filter((b) => reservedShipment(b, today)),
        extra,
      )
    : null;
  const pending = r.b.filter((b) => !b.arr || (b.src !== "manual" && b.arr > today));
  const stocked = r.incomplete ? null : total(r.i, extra);
  const mismatch =
    r.unitStatus === "shipment" || r.review.includes("出库与出运单位不统一");
  const domestic = domesticTotal(r, extra);
  const remain =
    mismatch || sent === null || stocked === null || domestic === null
      ? null
      : Math.max(0, round(stocked - sent - domestic));
  const localOnly = !r.b.length && !!domestic && remain === 0 && !missing(r).length;
  const eta = pending.length
    ? pending.some((b) => !b.eta)
      ? "待核"
      : pending
          .map((b) => b.eta)
          .sort()
          .at(-1)!
    : !r.b.length
      ? domesticMismatch(r, today) ? "待核" : localOnly ? "无需出运" : "—"
      : remain === null
        ? "待核"
        : remain > 0
          ? "待出运"
          : arrivalLabel(r);
  return [
    r.brand,
    r.style,
    r.name,
    ways(r),
    spec(r),
    r.color,
    r.unit,
    r.demand ? r.demand.quantity : req,
    r.demand ? r.demand.quantity : actual,
    r.incomplete || mixedPurchase ? null : sum(r.ps),
    received,
    r.demand?.issue
      ? null
      : balance(received, r.demand ? r.demand.quantity : actual),
    r.incomplete ||
    mixedPurchase ||
    !r.ps.length ||
    r.ps.some((t) => t.cap === null)
      ? null
      : sum(r.ps, (t) => t.cap!),
    r.incomplete || r.i.some((t) => t.e === null)
      ? null
      : sum(r.i, (t) => t.e!),
    r.incomplete ? null : total(r.o, true),
    uncertain ? null : total(r.b, extra),
    reserved,
    sent,
    remain,
    uncertain
      ? null
      : total(
          r.b.flatMap(arrivalSlices).filter((t) => t.arr && (t.src === "manual" || (t.src === "recorded" && t.arr <= today))),
          extra,
        ),
    eta,
    r.supplier,
    purchases.difference,
    r.incomplete || !r.unit || r.i.some((i) => i.unit !== r.unit)
      ? null
      : total(r.i, true),
  ] as const;
}
export const moveModes = [
  ["海运", 18],
  ["陆运", 10],
  ["快陆", 8],
  ["快递", 4],
] as const;
export const offset = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export function lead(name: string) {
  if (/包装|纸箱|胶袋|吊牌|衣架/u.test(name)) return 0;
  if (/主唛|洗标|洗唛|织标|商标/u.test(name)) return 2;
  if (/里料|里布|衬里/u.test(name)) return 5;
  if (/拉链|扣子|钮扣|纽扣|四合扣/u.test(name)) return 3;
  return 7;
}
export function route(start: string, day: string, name: string) {
  if (!start) return null;
  const due = offset(start, -lead(name));
  const mode = moveModes.find(([, n]) => offset(day, n) <= due);
  const n = mode?.[1] ?? 4;
  return {
    due,
    mode: mode?.[0] ?? ("" as const),
    limit: offset(due, -n),
    eta: offset(day, n),
  };
}
export function available(r: Material, opt: Options, day: string) {
  const v = values(r, opt, day),
    unresolved = missing(r),
    pending = total(unresolved, opt.extra);
  if (
    r.incomplete ||
    (r.demand
      ? !!r.demand.issue || r.demand.status === "overseas"
      : r.unverified) ||
    r.o.some((o) => o.sid && !r.b.some((b) => b.id === o.sid)) ||
    // An unallocated reversal is not a new receipt. Keep it in the
    // reconciliation list until we know which issue it reverses.
    unresolved.some((o) => o.n < 0 || (quantity(o, opt.extra) ?? 0) < 0) ||
    domesticMismatch(r, day) ||
    pending === null ||
    v[18] === null ||
    v[16] === null ||
    r.b.some((b) => b.review && !b.day)
  )
    return null;
  return Math.max(0, round(v[18] - v[16] - pending));
}
