import type { readReconciliationLedger } from "../../server/cargo/reconciliation";
import type { OrderMaterialReadModel } from "../ainuoke-material-progress/read-service";
import type { EditableServerQuoteRecord } from "../quote-center/server/quote-server-editor-adapter";
import type { PlanOrderRead } from "../production-scheduling/server/production-plan-client";
import type { Batch, Line, Movement } from "./model";
import { materialUsage } from "./material-usage.ts";
import { readiness } from "./readiness.ts";
import { scaleQty, totalQty } from "./flow-model.ts";

type Document = Pick<
  Movement,
  "id" | "line" | "kind" | "reference" | "amount" | "happened"
>;
export type Ledger = Omit<
  Awaited<ReturnType<typeof readReconciliationLedger>>,
  "lines" | "documents" | "shipments"
> & {
  lines: Line[];
  documents: Document[];
  shipments: Pick<Batch, "id" | "invoice" | "items" | "departed" | "eta">[];
};

export function consumption(ledger: Ledger, data?: EditableServerQuoteRecord) {
  const { deal, quantity } = ledger;
  const pending = (reason: string) => ({ reason, pieces: null, rows: [] });
  if (!ledger.canEstimate) return pending("无报价成本查看权限");
  if (!deal) return pending("尚未采用成交方案");
  if (
    !data ||
    data.quote.id !== deal.quoteId ||
    data.expectedVersion !== deal.quoteVersion
  )
    return pending("采用时的报价版本无法核实");
  const revision = data.quote.revisions.find(
    (r) => r.revisionId === deal.revisionId,
  );
  if (!revision) return pending("采用的修订不存在");
  const colors = new Map(deal.colors.map((c) => [c.id, c]));
  const seen = new Set<string>();
  let pieces = 0;
  const rows = [];
  for (const part of deal.lines) {
    const color = part.colorId && colors.get(part.colorId);
    const n = Number(part.quantity);
    if (
      !color ||
      color.ambiguous ||
      seen.has(color.id) ||
      !Number.isSafeInteger(n) ||
      n <= 0 ||
      n !== Number(color.quantity)
    )
      return pending("成交颜色、件数与订单未核齐");
    seen.add(color.id);
    const plan = revision.priceVersions.find(
      (v) => v.id === part.priceVersionId,
    );
    if (!plan) return pending("采用的价格方案不存在");
    pieces += n;
    for (const item of materialUsage(plan, part.colorName)) {
      const amount = item.usage * n;
      rows.push({
        ...item,
        plan: plan.name,
        pieces: n,
        amount:
          item.name &&
          item.unit &&
          amount > 0 &&
          amount <= Number.MAX_SAFE_INTEGER / 10000 &&
          Number(amount.toFixed(4)) > 0
            ? String(Number(amount.toFixed(4)))
            : null,
      });
    }
  }
  if (
    !pieces ||
    pieces !== quantity ||
    !Number.isSafeInteger(pieces) ||
    seen.size !== deal.colors.length
  )
    return pending("成交颜色、件数与订单未核齐");
  return {
    reason: data.quote.quoteCode + " · " + revision.revisionLabel,
    pieces,
    rows,
  };
}

export function exposure(
  ledger: Ledger,
  plan?: PlanOrderRead,
  canSchedule = true,
) {
  const available = canSchedule && plan?.order.id === ledger.orderId;
  const planStatus = !canSchedule
    ? "无排单查看权限"
    : !available
      ? "排单读取失败"
      : "暂无在排窗口";
  const start = available
    ? (plan.assignments
        .filter((a) => a.status === "planned")
        .map((a) => a.plannedStartDate)
        .sort()[0] ?? null)
    : null;
  const result = readiness(
    ledger,
    ledger.orderId,
    start,
    ledger.today,
    planStatus,
  );
  const cargo = new Map(result.rows.map((r) => [r.line.id, r]));
  const pending = new Map<string, string[]>();
  for (const batch of ledger.shipments) {
    if (batch.departed > ledger.today) continue;
    for (const item of batch.items) {
      if (item.arrived && item.arrived <= ledger.today) continue;
      const amounts = pending.get(item.line) ?? [];
      amounts.push(item.amount);
      pending.set(item.line, amounts);
    }
  }
  return {
    start,
    planStatus: start ? "最早上线 " + start : planStatus,
    rows: ledger.lines.map((line) => ({
      line,
      risk: cargo.get(line.id),
      pending: totalQty(pending.get(line.id) ?? []),
    })),
  };
}

function difference(manual: string, source: number | null) {
  if (
    source === null ||
    source < 0 ||
    source > Number.MAX_SAFE_INTEGER / 10000 ||
    !/^\d+(\.\d{1,4})?$/.test(String(source))
  )
    return null;
  const delta = scaleQty(manual) - scaleQty(String(source));
  const negative = delta < BigInt(0);
  return (
    (negative ? "-" : "") +
    (negative ? -delta : delta)
      .toString()
      .padStart(5, "0")
      .replace(/(\d{4})$/, ".$1")
      .replace(/\.?0+$/, "")
  );
}

const referenceKey = (kind: string, reference: string) =>
  JSON.stringify([kind, reference.trim()]);
const matchFlow = {
  purchase: "purchase",
  inbound: "receive",
  outbound: "issue",
  shipment: "ship",
} as const;
type Flow = keyof typeof matchFlow;
export const labels = {
  purchase: "采购",
  inbound: "入库",
  outbound: "出库",
  shipment: "物料发运",
};
type Reference = {
  line: string;
  amount: string;
  date: string;
  arrival?: string;
  reference: string;
  kind: string;
};
type Entry = {
  flow: Flow;
  reference: string;
  name: string;
  variant: string;
  date: string | null;
  quantity: number | null;
  unit: string | null;
  reason: string;
  identity: string;
  demand: string;
  demandKey: string;
  detail: string | null;
  supply: string;
  supplier: string;
};
function sourceEntries(source: OrderMaterialReadModel) {
  const entries: Entry[] = [];
  for (const row of source.progress.rows) {
    const d = row.demand;
    const common = {
      name: d.materialName,
      variant: [d.materialColor, d.specification].filter(Boolean).join(" · "),
      supply: d.supplyMethod ?? "",
      demand: d.sourceDetailId ?? d.id,
      demandKey: d.id,
    };
    for (const [flow, events] of [
      ["purchase", row.purchases],
      ["inbound", row.inbounds],
      ["outbound", row.outbounds],
      ["shipment", row.shipments],
    ] as const) {
      for (const event of events) {
        const relation = event.relation;
        const unit = event.unit === undefined ? row.unit : event.unit;
        const reason =
          row.confirmationStatus === "stale"
            ? "物料确认已过期"
            : row.procurementResponsibility === "factory_confirmed"
              ? "工厂自采，单列核对"
              : relation?.status === "shared"
                ? "多行共用，分配待核"
                : !relation?.sourceDetailId || relation.status !== "linked"
                  ? "来源明细身份待核"
                  : relation.problems.length
                    ? "规格或关联待核"
                    : !unit ||
                        event.unitMatchStatus === "conflict" ||
                        row.unitStatus === "conflict"
                      ? "单位待核"
                      : row.business &&
                          row.business.flows[flow].state !== "known"
                        ? "流水分配或单位待核"
                        : "";
        entries.push({
          ...common,
          flow,
          detail: relation?.sourceDetailId ?? null,
          quantity: event.quantity,
          unit,
          reason,
          reference:
            "purchaseOrderNo" in event
              ? event.purchaseOrderNo
              : event.documentNo,
          date: "purchaseDate" in event ? event.purchaseDate : event.eventDate,
          supplier: "supplier" in event ? event.supplier : "",
          identity: JSON.stringify([
            d.materialType,
            flow,
            relation?.sourceDetailId || event.id,
          ]),
        });
      }
    }
    for (const item of row.unverifiedEvents ?? [])
      entries.push({
        ...common,
        flow: item.flow,
        detail: item.sourceDetailId,
        identity: item.sourceDetailId
          ? JSON.stringify([d.materialType, item.flow, item.sourceDetailId])
          : "",
        quantity: item.quantity,
        unit: null,
        reason: item.reason || "未核实明细",
        reference: item.documentNo ?? "",
        date: null,
        supplier: "",
      });
  }
  return entries;
}

// The shared reference is only a comparison candidate. Never merge either ledger,
// and never divide a document header total among multiple demands.
export function compareJournal(ledger: Ledger, model?: OrderMaterialReadModel) {
  const lines = new Map(ledger.lines.map((l) => [l.id, l]));
  const manual: Reference[] = ledger.documents.map((d) => ({
    ...d,
    date: d.happened,
  }));
  for (const b of ledger.shipments)
    for (const a of b.items)
      manual.push({
        line: a.line,
        amount: a.amount,
        date: b.departed,
        arrival: a.arrived
          ? "到厂 " + a.arrived
          : b.eta
            ? "预计 " + b.eta
            : "预计日期待核",
        reference: b.invoice,
        kind: "ship",
      });
  // Group by the physical ledger line, never by material name or invoice alone.
  const byLine = new Map<string, Reference[]>();
  for (const doc of manual) {
    const group = byLine.get(doc.line);
    if (group) group.push(doc);
    else byLine.set(doc.line, [doc]);
  }
  const manualOnly = new Set(manual);
  const source =
    model &&
    model.salesOrderId === ledger.orderId &&
    model.orderVersion === ledger.orderVersion &&
    !!ledger.contract &&
    model.progress.order.salesContractNo === ledger.contract
      ? model
      : undefined;
  const status = source?.progress.sourceStatus;
  const current =
    !!source &&
    status === "ready" &&
    (source.provenance === "synthetic" ||
      source.provenance === "server_snapshot") &&
    Number.isFinite(Date.parse(source.progress.fetchedAt ?? "")) &&
    !source.progress.insideOrderDrift &&
    !ledger.restricted;
  const facts =
    source &&
    (status === "ready" || status === "stale" || status === "source_failed")
      ? sourceEntries(source)
      : [];
  const byRef = new Map<string, Reference[]>();
  for (const item of manual) {
    const key = referenceKey(item.kind, item.reference);
    const list = byRef.get(key) ?? [];
    list.push(item);
    byRef.set(key, list);
  }
  const count = new Map<string, number>();
  for (const item of facts) {
    const key = referenceKey(matchFlow[item.flow], item.reference);
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const comparisons = facts.flatMap((item) => {
    if (item.identity && seen.has(item.identity)) return [];
    if (item.identity) seen.add(item.identity);
    const key = referenceKey(matchFlow[item.flow], item.reference);
    const candidates = byRef.get(key) ?? [];
    const candidate =
      candidates.length === 1 && count.get(key) === 1 && item.reference.trim()
        ? candidates[0]
        : null;
    const line = candidate && lines.get(candidate.line);
    if (candidate && line) manualOnly.delete(candidate);
    let reason = item.reason;
    if (!reason) {
      if (!current) reason = "来源或订单状态待核";
      else if (!item.reference.trim()) reason = "单号待核";
      else if (!candidates.length) reason = "本单无同号手工行";
      else if (!line || !candidate) reason = "同号多行，分配待核";
      else if (line.unit !== item.unit) reason = "单位不同，分列核对";
      else if (
        !item.variant ||
        line.variant !== item.variant ||
        line.name !== item.name ||
        line.supply !== item.supply ||
        (item.flow === "purchase" &&
          (!item.supplier || line.supplier !== item.supplier))
      )
        reason = "物料、规格、供料或供应商待核";
    }
    const delta =
      !reason && candidate ? difference(candidate.amount, item.quantity) : null;
    return [
      {
        item,
        candidate,
        line,
        reason:
          reason || (delta === null ? "数量或精度待核" : "同号待核，未合并"),
        delta,
      },
    ];
  });

  // Compare demand quantities only where document evidence points to one
  // candidate in BOTH directions. Never infer a link from a material name.
  const candidates = new Map<string, Set<string>>();
  const owners = new Map<string, Set<string>>();
  for (const { item, line, delta } of comparisons) {
    if (!line || delta === null) continue;
    if (!candidates.has(item.demandKey))
      candidates.set(item.demandKey, new Set());
    if (!owners.has(line.id)) owners.set(line.id, new Set());
    candidates.get(item.demandKey)!.add(line.id);
    owners.get(line.id)!.add(item.demandKey);
  }
  const demands = (source?.progress.rows ?? []).map((row) => {
    const ids = candidates.get(row.demand.id);
    const id = ids?.size === 1 ? [...ids][0] : null;
    const line = id && owners.get(id)?.size === 1 ? lines.get(id) : undefined;
    const delta =
      line && row.unitStatus === "known" && row.unit === line.unit
        ? difference(line.demand, row.demand.requiredQuantity)
        : null;
    const reason = !current
      ? "来源或订单状态待核"
      : !line
        ? "缺少唯一单据对应"
        : row.unit !== line.unit || row.unitStatus !== "known"
          ? "需求单位待核"
          : delta === null
            ? "需求数量待核"
            : "同号候选，待核";
    return { row, line, delta, reason };
  });
  return {
    source,
    current,
    demands,
    comparisons,
    byLine,
    manualOnly: Array.from(manualOnly),
  };
}
