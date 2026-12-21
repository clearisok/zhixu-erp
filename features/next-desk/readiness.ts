import type { Batch, Line } from "./model";

type Shipment = Pick<Batch, "invoice" | "departed" | "eta" | "items">;

// Cargo-GPS 2.3 production.exposure. The local ledger has dated receipts,
// one demand per line and no independent packing date or review overrides.
export const risks = [
  "预计晚于上线",
  "待核实",
  "备料偏紧",
  "预计按时",
  "已记到厂",
];
export function lead(name: string) {
  if (/包装|纸箱|胶袋|吊牌|衣架/.test(name)) return 0;
  if (/主唛|洗标|洗唛|织标|商标/.test(name)) return 2;
  if (/里料|里布|衬里/.test(name)) return 5;
  if (/拉链|扣子|钮扣|纽扣|四合扣/.test(name)) return 3;
  return 7;
}
export const shift = (date: string, n: number) =>
  new Date(Date.parse(date + "T00:00:00Z") + 86400000 * n)
    .toISOString()
    .slice(0, 10);
export const distance = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / 86400000;
// Same precision as the two numeric(18,4) columns, including large quantities.
function fixed(n: string) {
  const [integer, fraction = ""] = n.split(".");
  return BigInt(integer + fraction.padEnd(4, "0"));
}
const decimal = (n: bigint) =>
  String(n)
    .padStart(5, "0")
    .replace(/(\d{4})$/, ".$1")
    .replace(/\.?0+$/, "");
function coverage(
  line: Line,
  batches: Shipment[],
  start: string | null,
  today: string,
  missingSchedule = "未定上线日",
) {
  const deadline = start ? shift(start, -lead(line.name)) : null;
  let logged = BigInt(0),
    total = BigInt(0),
    unknown = false;
  const events: {
    day: string;
    qty: bigint;
    amount: string;
    invoice: string;
    actual: boolean;
  }[] = [];
  const unverified: { invoice: string; reason: string; amount: string }[] = [];
  for (const batch of batches)
    for (const item of batch.items) {
      if (item.line !== line.id) continue;
      const day = item.arrived || batch.eta;
      if (
        !batch.departed ||
        batch.departed > today ||
        !day ||
        (!item.arrived && day < today) ||
        (item.arrived && day > today)
      ) {
        unknown = true;
        unverified.push({
          invoice: batch.invoice,
          amount: item.amount,
          reason: !batch.departed
            ? "出运日期缺失"
            : batch.departed > today
              ? "预约 " + batch.departed
              : !day
                ? "待补时效"
                : item.arrived
                  ? "到厂日期待核实"
                  : "逾期 " + day,
        });
        continue;
      }
      const qty = fixed(item.amount);
      if (item.arrived) logged += qty;
      events.push({
        day,
        qty,
        amount: item.amount,
        invoice: batch.invoice,
        actual: !!item.arrived,
      });
    }
  const need = fixed(line.demand);
  let eta = "";
  for (const event of events.sort((a, b) => a.day.localeCompare(b.day))) {
    total += event.qty;
    if (total >= need && !eta) eta = event.day;
  }
  const result = (rank: number, reason: string) => ({
    line,
    rank,
    reason,
    deadline,
    eta,
    events,
    unverified,
    received: decimal(logged),
  });
  if (!line.unit || need <= 0) return result(1, "待核对需求和单位");
  if (!eta)
    return result(
      1,
      unknown
        ? "含预约、缺日期或逾期批次，待核实"
        : "尚差 " + decimal(need - total) + line.unit + " 未出运",
    );
  if (logged >= need) return result(4, "到厂记录已覆盖，待验收");
  if (!start || !deadline) return result(1, missingSchedule);
  if (eta > start)
    return result(0, "预计晚于上线 " + distance(start, eta) + " 天");
  if (eta > deadline)
    return result(2, "晚于备料截止 " + distance(deadline, eta) + " 天");
  return result(3, "预计可按时备齐");
}
export function readiness(
  cargo: { lines: Line[]; shipments: Shipment[] },
  orderId: string,
  start: string | null,
  today: string,
  missingSchedule = "未定上线日",
) {
  const all = cargo.lines.filter((l) => l.order_id === orderId);
  const rows = all
    .filter((l) => l.supply !== "厂供")
    .map((l) => coverage(l, cargo.shipments, start, today, missingSchedule))
    .sort(
      (a, b) =>
        a.rank - b.rank || (a.deadline ?? "").localeCompare(b.deadline ?? ""),
    );
  const rank = rows[0]?.rank ?? 1;
  return {
    rank,
    rows,
    excluded: all.length - rows.length,
    label: risks[rank],
    issues: rows.filter((r) => r.rank <= 2).length,
    eta:
      rows.length && rows.every((r) => r.eta)
        ? rows
            .map((r) => r.eta)
            .sort()
            .at(-1)
        : null,
  };
}
