import type {
  GpsDetail,
  GpsFilter,
  GpsMaterial,
  GpsOrderSummary,
  GpsShipmentSummary,
} from "../../server/cargo/gps-view";
import { units, type FollowOrder } from "./model.ts";
import { followPath } from "./flow-model.ts";
import { distance } from "./readiness.ts";

export const filters: Record<GpsFilter, string> = {
  all: "全部物料",
  chase: "自购待催",
  follow: "差额待跟进",
  check: "待核对",
  self: "全部自购",
  "missing-unit": "单位待核",
  "not-shipped": "尚未出运",
  transit: "出运未记到厂",
  undated: "含无日期到厂",
  excluded: "来源已排除",
};

const transport = new Map([
  ["Sea", "海运"],
  ["Land", "陆运"],
  ["Land quickly", "陆运快线"],
  ["Air", "空运"],
  ["Express", "快递"],
]);
export const mode = (value: string) =>
  transport.get(value) || value || "方式待核";
export const amount = (n: number | null) =>
  n === null ? "—" : units(Number(n.toFixed(8)));
export const stamp = (value: string | null) =>
  value
    ? new Date(Date.parse(value) + 8 * 3600000)
        .toISOString()
        .slice(0, 16)
        .replace("T", " ")
    : "时间未提供";
export const range = (days: string[]) =>
  days.length < 2 ? days[0] : days[0] + " 至 " + days[days.length - 1];
export const lineTitle = (d: Pick<GpsMaterial, "name" | "spec" | "color">) =>
  [d.name || "物料待核", d.color, d.spec].filter(Boolean).join(" · ");
export function unassignedLabel(value: GpsShipmentSummary["unresolved"]) {
  if (value === "undeclared-express") return "未报关快递";
  if (value === "pending") return "暂未报关";
  return value === "ambiguous" ? "跨票待核" : "发票待匹配";
}
export const shipmentTitle = (s: GpsShipmentSummary) =>
  s.independentWaybill ? "独立快递 · " + s.independentWaybill :
    s.invoices.join(" / ") || unassignedLabel(s.unresolved);
export function reviewLabel(s: GpsShipmentSummary) {
  if (s.checkCount) return "处理待核对（" + s.checkCount + "）";
  if (s.removedCount) return "已移出（" + s.removedCount + "）";
  return s.hasActions ? "处理记录" : "";
}
// Keep follow-up priority local to the direct shipment list. The phase is
// resolved against the server snapshot, never against the browser clock.
const shipmentPriority = [
  "逾期待核实", "今日预计", "暂未报关", "未报关快递", "待核对", "待复核", "待补时效",
  "部分到厂", "在途", "待出库", "预约出运", "历史未核实", "全部到厂",
];
const documentNumber = new Intl.Collator("zh-CN", { numeric: true });
function shipmentDate(s: GpsShipmentSummary) {
  switch (s.phase) {
    case "逾期待核实":
    case "部分到厂":
    case "在途":
      return s.eta[0];
    case "全部到厂":
      return s.arrivals.at(-1);
    default:
      return s.day;
  }
}
export function compareShipments(a: GpsShipmentSummary, b: GpsShipmentSummary) {
  const rank = shipmentPriority.indexOf(a.phase) - shipmentPriority.indexOf(b.phase);
  if (rank) return rank;
  const x = shipmentDate(a), y = shipmentDate(b);
  if (!!x !== !!y) return x ? -1 : 1;
  const soonest = ["逾期待核实", "部分到厂", "在途", "待出库", "预约出运"].includes(a.phase);
  return (
    (x && y && (soonest ? x.localeCompare(y) : y.localeCompare(x))) ||
    (b.day || "").localeCompare(a.day || "") ||
    documentNumber.compare(a.unassignedIssue || shipmentTitle(a), b.unassignedIssue || shipmentTitle(b)) ||
    a.id.localeCompare(b.id)
  );
}
export const shipmentFields = (s: GpsShipmentSummary) => [
  s.invoices.join(" / "),
  s.day || "",
  mode(s.mode),
  s.lines,
  s.unmatched,
  s.confirmed,
  range(s.eta) || "",
  s.arrivals.join(" / "),
  s.phase,
  [
    s.mergeConflict ? "归并待复核" : s.mergedIssues?.length ? "人工归并 "+s.mergedIssues.join(" / ") :
    s.expressByDay ? "按出库日归批" : s.unassignedIssue || (s.undated ? s.undated + " 行历史到厂未录日期" : ""),
    s.checkCount ? s.checkCount + " 行待核对" : "",
    s.removedCount ? "已移出 " + s.removedCount + " 行" : "",
    s.unitWarnings ? s.unitWarnings + " 行单位不同，未换算" : "",
  ].filter(Boolean).join(" · "),
];
export function materialState(d: GpsMaterial) {
  if (d.excluded) return "来源已排除";
  if (d.failed) return "追踪异常";
  if (d.stale || d.blocked) return "来源待核";
  if (d.review && d.accepted === null) return "数量待核";
  if (d.unitConflict || !d.unit) return "单位待核";
  if (d.reviewLines) return "出运待复核";
  if (d.need === null || d.need <= 0 || !d.supply) return "待核实";
  if (d.dispatched) return "出运已满足";
  if (d.stocked) return "入库已满足";
  if (d.chase) return "自购待催";
  return d.supply === "厂供" ? "厂供跟踪" : d.supply + "待跟进";
}
export function pendingReason(d: GpsMaterial) {
  return [
    d.failed && "追踪未成功，当前为留存记录",
    d.stale && "来源记录已过期",
    d.blocked && "来源限制判断",
    d.mergeMember && "来源合并成员",
    d.excluded && "来源已排除",
    d.unitConflict ? "单位有冲突" : !d.unit && "缺少单位",
    d.need === null && "缺少需求数量",
    d.review &&
      (d.accepted === null
        ? "数量待确认"
        : "已确认数量上限 " + amount(d.accepted)),
    d.reviewLines > 0 && d.reviewLines + " 行出运待复核",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function arrivalLabel(source?: string) {
  if (source === "manual") return "人工登记";
  if (source === "eta") return "按预计日补录";
  if (source === "recorded") return "原到厂记录";
  return "";
}
export function receipt(b: GpsDetail["items"][number]["batches"][number]) {
  if (b.freightHeld) return "到厂数量待核";
  if (b.freightParts?.length && !b.arrived)
    return "部分到厂 · " + amount(b.freightParts.reduce((n,p)=>n+p.amount,0)) + " / " + amount(b.qty);
  if (b.expressConflict) return "快递归属待复核";
  if (b.unresolved) return unassignedLabel(b.unresolved);
  if (b.arrivalSource) return b.arrived + " · " + arrivalLabel(b.arrivalSource);
  if (b.ledgerIssue) return b.ledgerIssue;
  if (b.outbound === "waiting") return "待出库";
  if (b.outbound === "conflict") return "待核对";
  return b.review
    ? "待复核"
    : b.arrived || (b.undated ? "历史已记，日期未录" : "未记到厂");
}
export function gpsPriority(o: GpsOrderSummary) {
  if (o.failed) return { rank: 2, label: "追踪异常" };
  if (o.late) return { rank: 0, label: o.late + " 批逾期待核" };
  if (o.reviewLines) return { rank: 2, label: o.reviewLines + " 行出运待复核" };
  if (o.chase) return { rank: 3, label: o.chase + " 行自购待催" };
  if (o.needsCheck) return { rank: 5, label: o.needsCheck + " 行物料待核" };
  return { rank: 7, label: "已关联物流" };
}
/** One actionable reminder per source. Do not combine shipment counts. */
export function followAlerts(
  f: FollowOrder,
  linked: GpsOrderSummary | undefined,
  now: string,
  snapshot?: string,
) {
  const alerts: { href: string; rank: number; label: string; gps: boolean }[] =
    [];
  const id = f.order.id;
  const eta = f.attention?.eta;
  if (f.rank < 6) {
    const label =
      f.rank === 0 && eta ? "逾期 " + distance(eta, now) + " 天" : f.label;
    alerts.push({
      href:
        followPath(id, "manual") +
        (f.attention ? "&batch=" + encodeURIComponent(f.attention.id) : ""),
      label: "本站 · " + label + " · " + (eta || now),
      rank: f.rank,
      gps: false,
    });
  }
  if (!linked || !snapshot) return alerts;
  const priority = gpsPriority(linked);
  if (priority.rank < 6) {
    const risk = linked.failed
      ? ""
      : linked.late
        ? "late"
        : linked.reviewLines
          ? "review"
          : linked.chase
            ? "chase"
            : "check";
    alerts.push({
      href: followPath(id, "gps") + (risk ? "&gpsRisk=" + risk : ""),
      label: "GPS · " + priority.label + " · " + snapshot,
      rank: priority.rank,
      gps: true,
    });
  }
  return alerts.sort((a, b) => a.rank - b.rank);
}

export function gpsText(o: GpsOrderSummary, day: string,direct=false) {
  return [
    (direct?"艾诺科 · ":"Cargo-GPS · ") + day + " 快照",
    o.items +
      " 行物料，" +
      o.needsCheck +
      " 行待核，" +
      o.chase +
      " 行自购待催",
    o.batches +
      " 批出运，" +
      o.late +
      " 批逾期待核，" +
      o.confirmed +
      "/" +
      o.lines +
      " 行已记到厂" +
      (o.undated ? "（含 " + o.undated + " 行无日期）" : ""),
    o.failed && "追踪异常，仅供核对",
  ]
    .filter(Boolean)
    .join("\n");
}
export function shipmentMatches(
  s: GpsShipmentSummary,
  index: Map<string, GpsOrderSummary>,
  q: string,
) {
  const keys = q.normalize("NFKC").toLowerCase().trim().split(/\s+/);
  const text = [
    s.mode,
    mode(s.mode),
    s.mode === "Land quickly" ? "快陆" : "",
    s.day,
    shipmentTitle(s),
    s.unassignedIssue,
    ...(s.mergedIssues ?? []),
    ...(s.originals??[]),
    ...s.orderIds.flatMap((id) => {
      const o = index.get(id);
      return o ? [o.contract, ...o.styles] : [];
    }),
  ]
    .join(" ")
    .normalize("NFKC")
    .toLowerCase();
  return keys.every((k) => text.includes(k));
}

export const rateText = (rate: number | null) =>
  rate === null
    ? "—"
    : rate < 99 && rate >= 98.995
      ? "<99%"
      : rate.toFixed(2) + "%";
