import { normalizeSourceUnit } from "../../features/ainuoke-material-progress/confirmed-facts.js";
import type {
  ProgressRow,
  MaterialProgressView,
} from "../../features/ainuoke-material-progress/projection.js";
import type { AinuokeReportSnapshot } from "../../features/ainuoke-api/model/ainuoke-api.js";
import { beijingDate, validDateOnly } from "./sync-schedule.js";

// Only the independent Next tracker uses this reference. Never assign QtyUnit
// to the original demand or ledger, and never join by material name or SKU.
export type TrackingEvidence = {
  demand?: import("./material-demands.js").DemandProof;
  unit: string | null;
  reasons: string[];
  issued: number | null;
  sent: number | null;
  reserved: number | null;
  shipments: number;
};

type SourceRow = AinuokeReportSnapshot["rows"][number]["values"];
const fields = [
  ["cgmxid", "cgdh", "cgnum", "采购"],
  ["rkmxid", "rkdh", "rknum", "入库"],
  ["ckmxid", "ckdh", "OutStoreNum", "出库"],
  ["cymxid", "cydh", "CYNum", "出运"],
] as const;

function evidence(
  row: ProgressRow,
  raw: SourceRow[],
  day: string,
): TrackingEvidence {
  const reasons = new Set<string>();
  const units = new Set(raw.map((v) => normalizeSourceUnit(v.QtyUnit)));
  const ref = units.size === 1 ? [...units][0] : null;
  const flows = row.business?.flows;
  const purchase = flows?.purchase;
  const linked = new Set(row.purchases.map((e) => e.relation?.sourceDetailId));
  const conflict =
    row.unitStatus === "conflict" ||
    units.size > 1 ||
    (ref &&
      ((row.unit && row.unit !== ref) ||
        (purchase?.unit && purchase.unit !== ref))) ||
    row.purchases.some((p) => p.unitMatchStatus === "conflict") ||
    purchase?.state === "mixed_units";
  const unit =
    !conflict &&
    ref &&
    purchase?.state === "known" &&
    purchase.unit === ref &&
    row.purchases.length &&
    row.purchases.every(
      (p) => p.unitMatchStatus === "matched" && p.unit === ref,
    )
      ? ref
      : null;
  if (!unit)
    reasons.add(
      conflict
        ? "单位冲突或明细单位不一致"
        : !ref
          ? "物料报表缺少采购单位"
          : "采购单位未获明细证实",
    );
  if (!row.demand.supplyMethod) reasons.add("缺少供料方式");
  if (
    !Number.isFinite(row.demand.requiredQuantity) ||
    row.demand.requiredQuantity <= 0
  )
    reasons.add("需求数量待核");
  if (row.purchases.some((p) => p.relation?.problems.length))
    reasons.add("采购规格或颜色与需求不符");
  if (row.unverifiedEvents?.length) reasons.add("存在未核实的流水");
  const sets = [
    row.purchases,
    row.inbounds,
    row.outbounds,
    row.shipments,
  ] as const;
  const states = [
    purchase,
    flows?.inbound,
    flows?.outbound,
    flows?.shipment,
  ] as const;
  const totals = fields.map(([id, doc, qty, label], i) => {
    const events = sets[i],
      flow = states[i];
    const present = (v: unknown) => v !== null && v !== undefined && v !== "";
    const ids = new Set(events.map((e) => e.relation?.sourceDetailId));
    const reportIds = new Set(
      raw.filter((v) => present(v[id])).map((v) => String(v[id])),
    );
    const loose = raw.some(
      (v) => !present(v[id]) && (present(v[doc]) || present(v[qty])),
    );
    // A blank group in the complete report is distinct from an orphan detail.
    if (
      !flow ||
      loose ||
      ids.size !== events.length ||
      ids.size !== reportIds.size ||
      events.some((e) => {
        const r = e.relation;
        return (
          !r?.sourceDetailId ||
          !reportIds.has(r.sourceDetailId) ||
          r.status !== "linked" ||
          r.sourceDemandId !== row.demand.sourceDetailId ||
          !r.purchaseDetailId ||
          !linked.has(r.purchaseDetailId) ||
          r.relatedDemandIds.length !== 1 ||
          r.relatedDemandIds[0] !== r.sourceDemandId
        );
      })
    ) {
      reasons.add(label + "明细归属或分摊待核");
      return null;
    }
    if (!events.length && flow.state === "empty") return null;
    if (
      !events.length ||
      flow.state === "incomplete" ||
      events.some((e) => !Number.isFinite(e.quantity) || e.quantity < 0)
    ) {
      reasons.add(label + "数量或单据待核");
      return null;
    }
    if (
      flow.state === "mixed_units" ||
      events.some(
        (e) =>
          e.unitMatchStatus === "conflict" || (e.unit && ref && e.unit !== ref),
      )
    ) {
      reasons.add(label + "单位冲突");
      return null;
    }
    if (i <= 1 && (flow.state !== "known" || !flow.unit)) {
      reasons.add(label + "单位待核");
      return null;
    }
    const total = events.reduce((a, e) => a + e.quantity, 0);
    if (!Number.isFinite(total)) {
      reasons.add(label + "合计异常");
      return null;
    }
    return Number(total.toFixed(8));
  });
  const [, received, issued, all] = totals;
  let sent = null,
    reserved = null;
  if (all !== null) {
    if (row.shipments.some((e) => !validDateOnly(e.eventDate)))
      reasons.add("出运日期待核");
    else {
      sent = Number(
        row.shipments
          .reduce((a, e) => a + (e.eventDate! <= day ? e.quantity : 0), 0)
          .toFixed(8),
      );
      reserved = Number((all - sent).toFixed(8));
    }
  }
  if (
    (issued !== null &&
      issued > (received ?? 0) + 1e-8 &&
      flows?.inbound.state !== "unit_unknown") ||
    (all !== null && all > (issued ?? 0) + 1e-8)
  )
    reasons.add("出库或出运超过上游数量");
  return {
    unit,
    reasons: [...reasons],
    issued: unit ? issued : null,
    sent: unit ? sent : null,
    reserved: unit ? reserved : null,
    shipments: row.shipments.length,
  };
}

export function trackingEvidence(
  view: MaterialProgressView,
  pages: AinuokeReportSnapshot[],
  at: string,
) {
  const day = beijingDate(Date.parse(at));
  const groups = new Map<string, SourceRow[]>();
  for (const page of pages)
    if (page.reportId === "6087051")
      for (const { values: v } of page.rows) {
        const id = String(v.id);
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id)!.push(v);
      }
  return view.rows.map((row) =>
    evidence(row, groups.get(row.demand.sourceDetailId!) ?? [], day),
  );
}
