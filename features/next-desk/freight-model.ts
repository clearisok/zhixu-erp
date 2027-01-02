import type {
  GpsOverview,
  GpsShipmentSummary as Ticket,
} from "../../server/cargo/gps-view";
import type { FreightOption } from "../../server/cargo/freight-events";
import { amount, compareShipments } from "./gps-model.ts";

export const freightFilters = [
  "待到货",
  "在途",
  "已到港",
  "部分到厂",
  "已到厂",
  "待出库",
  "历史待确认",
  "单据核对",
  "全部批次",
];

// Progress is physical. A receipt may have arrived with zero *verified* stock.
// Old estimates and document disagreements are independent filters.
export function freightStatus(batch: Ticket, o?: FreightOption) {
  if (o?.last) return o.complete === batch.lines ? "已到厂" : "部分到厂";
  if (o?.port) return "已到港";
  if (
    batch.arrivalSource === "eta" ||
    batch.phase === "历史未核实" ||
    o?.historical
  )
    return "历史待确认";
  if (batch.confirmed === batch.lines && batch.lines > 0) return "已到厂";
  if (batch.confirmed > 0) return "部分到厂";
  if (
    batch.phase === "待出库" ||
    batch.phase === "预约出运" ||
    o?.reason === "等待实际出库"
  )
    return "待出库";
  return "在途";
}

export function factoryProgress(s: Ticket) {
  const p = s.factoryProgress;
  if (p?.unit && p.received !== undefined && p.total !== undefined)
    return amount(p.received) + " / " + amount(p.total) + " " + p.unit;
  const rows = s.factoryLines ?? (s.arrivalSource === "eta" ? 0 : s.confirmed);
  return (
    rows +
    " / " +
    s.lines +
    " 行" +
    (p ? " · " + p.partial + " 行部分到厂" : "")
  );
}

export function freightRows(rows: Ticket[], overview: GpsOverview) {
  const whole = new Map(overview.shipments.map((b) => [b.id, b]));
  const facts = new Map(
    rows.map((row) => {
      const b = whole.get(row.id) ?? row;
      const o = overview.freight?.[b.id];
      const status = freightStatus(b, o);
      const open = ["在途", "已到港", "部分到厂"].includes(status);
      const review = !!(
        b.unresolved ||
        b.checkCount ||
        b.removedCount ||
        b.mergeConflict ||
        b.expressConflict ||
        b.reviewLines ||
        b.hasActions ||
        b.unitWarnings ||
        o?.held ||
        o?.pending ||
        o?.reason?.includes("变更") ||
        (overview.decisions?.[b.id] &&
          b.phase !== "待出库" &&
          b.arrivalSource !== "eta")
      );
      const eta = b.eta[0] || "";
      const late = !!(open && eta && eta < overview.day);
      const due = open && eta === overview.day;
      // Calendar proximity has priority over review labels, including unassigned tickets.
      const rank = late
        ? 0
        : due
          ? 1
          : status === "部分到厂"
            ? 2
            : status === "已到港"
              ? 3
              : open
                ? 4
                : status === "待出库"
                  ? 5
                  : status === "已到厂"
                    ? 6
                    : 7;
      return [
        row.id,
        { b, o, status, review, late, due, open, rank, eta },
      ] as const;
    }),
  );
  function get(b: Ticket) {
    return facts.get(b.id)!;
  }
  function matches(row: Ticket, filter: string) {
    const f = get(row);
    switch (filter) {
      case "全部批次":
        return true;
      case "待到货":
        return f.open;
      case "单据核对":
        return f.review;
      case "逾期待核实":
        return f.late;
      case "今日预计":
        return f.due;
      default:
        return filter === f.status;
    }
  }
  function compare(a: Ticket, b: Ticket) {
    const x = get(a),
      y = get(b);
    return (
      x.rank - y.rank ||
      (x.open ? (x.eta || "9999").localeCompare(y.eta || "9999") : 0) ||
      compareShipments(a, b)
    );
  }
  return { get, matches, compare };
}
