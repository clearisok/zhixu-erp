import type { QuoteServerListItem } from "@/features/quote-center/server/quote-server-client";

export type Order = {
  id: string;
  orderNo: string;
  styleNo: string;
  brandName: string;
  quantity: number | null;
  contractDeliveryDate: string | null;
  salesContractNo: string | null;
  businessSource: string | null;
  lifecycleState: string;
  attribution: { historicalDuplicate: boolean };
  sourceLifecycle?: { state: string };
};
export type Quote = {
  id: string;
  quoteCode: string;
  defaultRevisionId: string;
  summary: {
    quoteStyleNo: string;
    styleName: string;
    brandName: string;
    status: string;
    revisionLabel: string;
    priceVersionCount: number;
    quoteDate: string;
  };
  styleImage?: QuoteServerListItem["styleImage"];
  plans?: { name: string; target: string | null }[];
};
export type Line = {
  id: string;
  order_id: string;
  name: string;
  unit: string;
  supplier: string;
  variant: string;
  supply: string;
  demand: string;
  inbound: string | null;
  purchased: string | null;
  purchase_gap: string | null;
  staged: string;
  stock: string | null;
  committed: string;
  outbound: string;
  shipped: string;
  reserved: string;
  sent: string;
  arrived: string | null;
  available: string | null;
  gap: string | null;
  version: number;
};
export type Batch = {
  id: string;
  invoice: string;
  departed: string;
  mode: string;
  note: string;
  eta: string | null;
  items: {
    line: string;
    issue?: string | null;
    amount: string;
    arrived: string | null;
  }[];
  version: number;
};
export type Movement = {
  id: string;
  line: string;
  kind: "purchase" | "receive" | "issue";
  reference: string;
  happened: string;
  expected: string | null;
  note: string;
  amount: string;
  remaining: string;
  voided_at: string | null;
  void_reason: string | null;
};
export type Cargo = {
  edition?: { weaveopsAt: string; gpsAt?: string; direct?: boolean; tracking?: boolean; trialOrders?: string[]; materialSync?: boolean; continuity?: import("../../server/edge/continuity").Continuity };
  documents?: Movement[];
  lines: Line[];
  shipments: Batch[];
  links: { quoteId: string; orderId: string; revisionId: string }[];
  history: {
    item_id: string;
    created_at: string;
    display_name: string;
    command: {
      action: string;
      reference?: string;
      amount?: string;
      demand?: string;
      date?: string;
      inbound?: string;
      note?: string;
    };
  }[];
};
export type Workbook = Cargo & {
  orders: Order[];
  quotes: Quote[];
  partial?: { orders: boolean; quotes: boolean };
};
export const todayCN = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
    new Date(),
  );
export const units = (n: string | number | null) =>
  n === null
    ? "—"
    : String(n)
        .replace(/(\.\d*?)0+$/, "$1")
        .replace(/\.$/, "")
        .replace(/^\d+/, (v) => v.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
export const stage = (b: Batch, today: string) => {
  const left = b.items.filter((i) => !i.arrived).length;
  if (!left) return "全部到厂";
  if (b.departed > today) return "预约出运";
  if (left < b.items.length) return "部分到厂";
  if (!b.eta) return "待补时效";
  return b.eta < today ? "逾期待核实" : b.eta === today ? "今日预计" : "在途";
};
export const flag = (l: Line) =>
  l.supply === "厂供"
    ? "厂供单列"
    : l.gap === null
      ? "待核实"
      : Number(l.gap) > 0
        ? "入库不足"
        : "入库满足";
export const blocked = (o: Order) =>
  o.attribution.historicalDuplicate ||
  o.sourceLifecycle?.state === "source_deleted" ||
  ["completed", "cancelled"].includes(o.lifecycleState);
export const qurl = (q: Quote) =>
  "/quote-center/detail?id=" + encodeURIComponent(q.id);
export const ourl = (o: Pick<Order, "id">) =>
  "/order-center/server-detail?id=" + encodeURIComponent(o.id);
export const status = (q: Quote) =>
  ({
    confirmed: "已确认",
    partially_confirmed: "部分确认",
    draft: "草稿",
    quoting: "报价中",
  })[q.summary.status] || "待核实";
export const actions: Record<string, string> = {
  line: "新增物料需求",
  purchase: "登记采购",
  purchaseGroup: "合并采购",
  receive: "登记入库",
  issue: "登记出库",
  demand: "调整需求",
  void: "作废单据",
  inbound: "更新累计入库",
  eta: "预计到厂与备注",
  arrive: "登记到厂",
  ship: "新建出运批次",
};
export const columns = [
  "报关发票号",
  "出库日期",
  "运输方式",
  "明细数",
  "未匹配发票行数",
  "已到厂行数",
  "预计到厂",
  "实际到厂",
  "状态",
  "备注",
];
export const shipFields = (s: Batch, now: string) => [
  s.invoice,
  s.departed,
  s.mode,
  s.items.length,
  0,
  s.items.filter((i) => i.arrived).length,
  s.eta || "",
  Array.from(new Set(s.items.map((i) => i.arrived).filter(Boolean)))
    .sort()
    .join(" / "),
  stage(s, now),
  s.note,
];
export function reconcile(raw: string[][], shipments: Batch[], now: string) {
  if (!raw.length || columns.some((k, i) => k !== raw[0][i]))
    throw Error("表头不符，请选择 Cargo-GPS 2.3 的出运批次 Excel");
  const rows = raw.slice(1).filter((r) => r.some(Boolean));
  if (!rows.length) throw Error("没有批次明细");
  const index = new Map(shipments.map((s) => [s.invoice, s]));
  const seen = new Set<string>(),
    dup = new Set<string>();
  for (const [id] of rows) {
    if (seen.has(id)) dup.add(id);
    seen.add(id);
  }
  return rows.map((row) => {
    const id = row[0],
      s = index.get(id),
      values = s && shipFields(s, now);
    const diff = values
      ? columns.flatMap((k, i) =>
          String(values[i]) !== row[i]
            ? [
                k +
                  "（表中 " +
                  (row[i] || "空") +
                  "，本地 " +
                  (values[i] || "空") +
                  "）",
              ]
            : [],
        )
      : [];
    return {
      invoice: id || "缺少发票号",
      status:
        !id || dup.has(id)
          ? "发票号待核实"
          : !s
            ? "本地未登记"
            : diff.length
              ? diff.join("、")
              : "汇总字段一致",
    };
  });
}

export function procurement(l: Line) {
  if (l.supply !== "自购") return l.supply;
  if (l.purchase_gap == null) return "采购待核";
  return Number(l.purchase_gap) > 0 ? "采购不足" : "采购覆盖";
}
export const materialFilter = (l: Line, k: string) =>
  k === "全部" ||
  k === flag(l) ||
  k === procurement(l) ||
  (k === "待发运" && Number(l.staged) > 0) ||
  (k === "需处理" &&
    (["入库不足", "待核实"].includes(flag(l)) ||
      ["采购待核", "采购不足"].includes(procurement(l)) ||
      Number(l.staged) > 0));

// Pick work by recorded events. A partial receipt never hides an overdue remainder.
export function followOrders(book: Workbook, now: string) {
  const byOrder = new Map(
    book.orders.filter(order => order.lifecycleState !== "cancelled").map((order) => [
      order.id,
      { order, lines: [] as Line[], batches: [] as Batch[] },
    ]),
  );
  const byLine = new Map(book.lines.map((line) => [line.id, line.order_id]));
  for (const line of book.lines) byOrder.get(line.order_id)?.lines.push(line);
  for (const batch of book.shipments) {
    for (const id of new Set(batch.items.map((item) => byLine.get(item.line))))
      if (id) byOrder.get(id)?.batches.push(batch);
  }
  return Array.from(byOrder.values(), ({ order, lines, batches }) => {
    const ids = new Set(lines.map((l) => l.id));
    const due = batches
      .filter(
        (b) =>
          b.departed <= now &&
          b.items.some((i) => ids.has(i.line) && !i.arrived),
      )
      .sort((a, b) => (a.eta || "9999").localeCompare(b.eta || "9999"));
    const late = due.filter((b) => b.eta && b.eta < now);
    const today = due.filter((b) => b.eta === now);
    const missing = due.filter((b) => !b.eta);
    const inbound = lines.filter((l) =>
      ["待核实", "入库不足"].includes(flag(l)),
    );
    const purchase = lines.filter((l) =>
      ["采购不足", "采购待核"].includes(procurement(l)),
    );
    const staged = lines.filter((l) => Number(l.staged) > 0);
    const attention = late[0] || today[0] || missing[0];
    const rank = blocked(order)
      ? 9
      : late.length
        ? 0
        : today.length
          ? 1
          : missing.length
            ? 2
            : inbound.length
              ? 3
              : staged.length
                ? 4
                : purchase.length
                  ? 5
                  : !order.businessSource
                    ? 6
                    : 7;
    const label = [
      "逾期待核",
      "今日到厂待核",
      "待补预计日",
      "入库待跟进",
      "出库待发",
      "采购待核",
      "待匹配报价",
      "跟进中",
      "",
      "只读",
    ][rank];
    const quoteId = book.links.find((k) => k.orderId === order.id)?.quoteId;
    const quote = book.quotes.find((q) => q.id === quoteId);
    const references = (book.documents || [])
      .filter((d) => ids.has(d.line))
      .map((d) => d.reference);
    const index = [
      order.styleNo,
      order.salesContractNo,
      order.orderNo,
      order.brandName,
      quote?.quoteCode,
      quote?.summary.styleName,
      ...references,
      ...lines.flatMap((l) => [l.name, l.supplier, l.variant]),
      ...batches.map((b) => b.invoice),
    ]
      .join(" ")
      .toLowerCase();
    return {
      order,
      lines,
      batches,
      quote,
      due,
      attention,
      late,
      inbound,
      purchase,
      staged,
      rank,
      label,
      index,
    };
  }).sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.order.contractDeliveryDate || "9999").localeCompare(
        b.order.contractDeliveryDate || "9999",
      ) ||
      a.order.orderNo.localeCompare(b.order.orderNo),
  );
}
export type FollowOrder = ReturnType<typeof followOrders>[number];
export function followText(f: FollowOrder, now: string) {
  const o = f.order;
  return [
    o.styleNo + " · " + (o.salesContractNo || o.orderNo) + "　" + now,
    "订单 " +
      units(o.quantity) +
      " 件　合同交期 " +
      (o.contractDeliveryDate || "待核实"),
    ...f.lines.map((l) =>
      [
        l.name,
        l.variant,
        "需求 " + units(l.demand) + l.unit,
        l.supply === "自购"
          ? "采购 " + (l.purchased === null ? "待核" : units(l.purchased))
          : l.supply,
        "入库 " + (l.inbound === null ? "待核" : units(l.inbound)),
        Number(l.gap) > 0 ? "尚缺 " + units(l.gap) + l.unit : "",
        "出库 " + units(l.outbound),
        "到厂 " + (l.arrived === null ? "未登记" : units(l.arrived)),
      ]
        .filter(Boolean)
        .join(" · "),
    ),
    ...f.due.map(
      (b) =>
        b.invoice +
        " · " +
        (b.eta ? "预计 " + b.eta : "预计日期待补") +
        " · " +
        (b.eta && b.eta < now ? "逾期待核" : stage(b, now)),
    ),
  ].join("\n");
}
export function focusLink(order: string, line?: string, batch?: string) {
  const params = new URLSearchParams({ focus: order });
  if (line) params.set("line", line);
  if (batch) params.set("batch", batch);
  return "/workbench?" + params;
}

// Quantities from numeric(18,4) can exceed the safe integer range after scaling.
export function covers(value: string, demand: string) {
  const scale = (raw: string) => {
    const [a, b = ""] = raw.split(".");
    return BigInt(a + b.padEnd(4, "0"));
  };
  return scale(value) >= scale(demand);
}
