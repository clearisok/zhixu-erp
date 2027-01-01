import {
  available, iname, missing, quantity, reservedShipment, route, values,
  type Material, type Options,
} from "./tracking-values.ts";

export const adviceColumns = [
  "款号 / 合同", "品名 / 颜色", "入库数", "已出运", "待办数量",
  "开工日", "需到厂日", "出运建议", "最迟出运 / 已提日", "预计到柬日期",
];

// Pagination counts materials. Each material can produce multiple visible tasks.
export function adviceParts(r: Material, opt: Options, day: string) {
  const free = available(r, opt, day);
  return {
    need: free !== null && free > 0 ? free : null,
    held: r.b.filter(t => reservedShipment(t, day)),
    issues: missing(r),
  };
}

export function adviceRows(
  r: Material, start: string, opt: Options, day: string, canPlan: boolean,
) {
  const { need, held, issues } = adviceParts(r, opt, day);
  const v = values(r, opt, day);
  const plannedStart = canPlan ? start : "";
  const plan = route(plannedStart, day, r.name);
  const action = !canPlan ? "无排单权限" : !plan ? "待排单"
    : plan.mode ? "建议 · " + plan.mode : "快递仍晚，需协调";
  function row(
    id: string, qty: number | null, flag: string, date: string, eta: string,
    col: number, tone: "indigo" | "yellow" | "green", unit = r.unit,
  ) {
    return {
      id, col, tone, unit, qty, flag, name: iname(r), received: v[10], sent: v[17],
      start: plannedStart || "—", due: plan?.due || "—", date: date || "—", eta: eta || "—",
    };
  }
  return [
    ...(need === null ? [] : [row("need", need, action, plan?.limit || "", plan?.eta || "",
      10, plan?.mode ? "indigo" : "yellow")]),
    ...held.map(t => row("held" + t.id, quantity(t, opt.extra), "已提 · " + (t.mode || "方式待核"),
      t.outbound === "waiting" ? t.date : t.day, t.eta, 16, "green", t.unit ?? r.unit)),
    ...issues.map(t => row("issue" + t.id, quantity(t, opt.extra), "已出库待核", "", "", 14, "yellow")),
  ];
}
