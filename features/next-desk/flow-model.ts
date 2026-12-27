import type { Line } from "./model";
export const stages = {
  pricing: "报价试算",
  orders: "订单履约",
  buy: "采购协同",
  make: "生产排单",
  ship: "物流调度",
  money: "经营核算",
};
export type Space = keyof typeof stages;
export const stageKeys = Object.keys(stages) as Space[];
export type Source = "manual" | "gps" | "";
type Params = { get: (name: string) => string | null };

export function sourceOf(q: Params): Source {
  const source = q.get("source");
  if (source === "gps" || source === "manual") return source;
  // Legacy links into the journal already identify a manual line or batch.
  return q.get("line") || q.get("batch") ? "manual" : "";
}

export function followPath(id: string, source: Source = "") {
  const q = new URLSearchParams();
  if (id) q.set("focus", id);
  if (source) q.set("source", source);
  return q.size ? "/workbench?" + q : "/workbench";
}

export function spacePath(
  s: Space,
  order = "",
  quote = "",
  source: Source = "",
) {
  const q = new URLSearchParams({ space: s });
  if (order) q.set("focus", order);
  if (quote && s === "pricing") q.set("quote", quote);
  if (source) q.set("source", source);
  return "/workbench?" + q;
}

// Only an explicit order and its source travel between desks. A row, batch,
// quote or search hit belongs to the page that opened it.
export function deskLinks(
  path: string,
  params: Params,
  canViewOrders: boolean,
  directTransit = false,
) {
  const workbench = path === "/workbench";
  const ledger = path === "/materials" || path === "/transit";
  const scoped = canViewOrders && (workbench || ledger);
  const order = scoped ? params.get(workbench ? "focus" : "order") || "" : "";
  const source = scoped ? sourceOf(params) : "";
  const query = new URLSearchParams();
  if (order) query.set("order", order);
  const orderOnly = query.size ? "?" + query : "";
  if (source) query.set("source", source);
  const suffix = query.size ? "?" + query : "";
  return {
    activeSpace: workbench
      ? stageKeys.find((key) => key === params.get("space"))
      : undefined,
    follow: followPath(order, source),
    workflow: spacePath(canViewOrders ? "orders" : "pricing", order, "", source),
    materials: "/materials" + suffix,
    transit: "/transit" + (directTransit ? orderOnly : suffix),
  };
}

export const scaleQty = (s: string) => {
  const [a, b = ""] = s.split(".");
  return BigInt(a + b.padEnd(4, "0"));
};
export function totalQty(values: string[]) {
  const total = values.reduce((n, v) => n + scaleQty(v), BigInt(0));
  return (
    (total / BigInt(10000)).toString() +
    (total % BigInt(10000)
      ? "." +
        String(total % BigInt(10000))
          .padStart(4, "0")
          .replace(/0+$/, "")
      : "")
  );
}
/** Advisory only. Match the journal's trimmed text and exact numeric(18,4)
 * quantities, never merge lines or use the procurement grouping as identity. */
export function similarDemands(lines: Line[], fields: Record<string, unknown>) {
  const read = (k: string) => String(fields[k] ?? "").trim();
  const amount = read("demand");
  if (!/^(0|[1-9]\d{0,13})(\.\d{1,4})?$/.test(amount) || !scaleQty(amount))
    return [];
  const keys = ["name", "variant", "supplier", "unit", "supply"] as const;
  return lines.filter(
    (line) =>
      line.order_id === read("order") &&
      keys.every((key) => line[key].trim() === read(key)) &&
      scaleQty(line.demand) === scaleQty(amount),
  );
}

export function manualLinePath(orderId: string, lineId: string) {
  return (
    "/materials?" +
    new URLSearchParams({
      order: orderId,
      source: "manual",
      line: lineId,
    })
  );
}

export function purchases(lines: Line[]) {
  const groups = new Map<string, Line[]>();
  for (const l of lines) {
    if (l.supply !== "自购") continue;
    const k = JSON.stringify([
      l.supplier,
      l.name,
      l.variant,
      l.unit,
      !l.supplier || !l.variant ? l.id : null,
    ]);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(l);
  }
  return Array.from(groups, ([key, rows]) => {
    const unknown = rows.filter((l) => l.purchased === null).length;
    const shortage = totalQty(
      rows.flatMap((l) =>
        l.purchase_gap && Number(l.purchase_gap) > 0 ? [l.purchase_gap] : [],
      ),
    );
    const received = rows.filter((l) => l.inbound !== null);
    return {
      key,
      rows,
      first: rows[0],
      unknown,
      shortage,
      demand: totalQty(rows.map((l) => l.demand)),
      received: received.length
        ? totalQty(received.map((l) => l.inbound!))
        : null,
      purchased:
        unknown === rows.length
          ? null
          : totalQty(rows.map((l) => l.purchased ?? "0")),
    };
  });
}
export function moveQueue(
  ids: string[],
  from: number,
  to: number,
  locked: boolean[],
) {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= ids.length ||
    to >= ids.length ||
    locked.slice(Math.min(from, to), Math.max(from, to) + 1).some(Boolean)
  )
    return null;
  const result = [...ids];
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}
// An explicit edit remains a simulation until reset, even at the same price.
export function trialBasis(
  confirmed: number | null | undefined,
  base: string,
  edit?: string,
) {
  const input = edit ?? String(confirmed ?? (base === "—" ? "" : base));
  return {
    input,
    source:
      edit !== undefined
        ? "模拟价"
        : confirmed != null
          ? "客户确认价"
          : "基础报价",
    sale:
      input.trim() && Number.isFinite(+input) && +input >= 0 ? +input : null,
  };
}

export function adoptedCnyPrice(
  price: string | number | null,
  currency: string | null,
) {
  return currency === "CNY" &&
    price != null &&
    String(price).trim() &&
    Number.isFinite(+price)
    ? +price
    : null;
}

export function margin(revenue: number | null, cost: number | null) {
  if (
    revenue === null ||
    cost === null ||
    !Number.isFinite(revenue) ||
    !Number.isFinite(cost)
  )
    return { profit: null, rate: null };
  const profit = revenue - cost;
  return { profit, rate: revenue > 0 ? (100 * profit) / revenue : null };
}
