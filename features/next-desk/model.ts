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
  styleImage?: { attachmentId: string } | null;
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
export type Workbook = Cargo & { orders: Order[]; quotes: Quote[] };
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
export const ourl = (o: Order) =>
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
