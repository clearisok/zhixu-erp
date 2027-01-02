import { validDateOnly } from "../ainuoke-source/sync-schedule.ts";
import type { FollowFacts } from "./follow-contract.js";
import type { StartLot } from "./start-contract.js";
import { arrivalSlices, lead, offset, shipped, round, type Material, type Shipment } from "./tracking-values.ts";

type Coverage = Pick<
  FollowFacts,
  | "arrived"
  | "arrivalGap"
  | "covered"
  | "expected"
  | "deadline"
  | "risk"
  | "transit"
>;

export function effectiveNeed(r: Material) {
  const d = r.demand;
  if (
    !d ||
    d.issue ||
    r.incomplete ||
    !r.unit ||
    r.unitMixed ||
    r.unitStatus === "shipment" ||
    !["auto", "confirmed", "overseas"].includes(d.status) ||
    d.quantity === null ||
    !Number.isFinite(d.quantity) ||
    d.quantity <= 0
  )
    return null;
  return d.quantity;
}

// Use the same V5 quantity and dates in the drawer and in the events detail.
// Source dates marked "eta" remain visible in events, never as evidence of receipt.
export function coverage(
  r: Material,
  day: string,
  start: string,
  lots?: StartLot[],
): Coverage {
  const need = effectiveNeed(r);
  const deadline =
    r.demand?.status !== "overseas" && validDateOnly(start)
      ? offset(start, -lead(r.name))
      : "";
  const dates: { date: string; n: number; logged: boolean }[] = [];
  let transit = false;
  // Both the read model and its optional evidence use exactly the same gate.
  function exclude(b: Shipment) {
    if (b.outbound === "waiting") return "待出库";
    if (!validDateOnly(b.day)) return "出库日待核";
    if (b.day > day) return "预约出运";
    if (!shipped(b)) return b.outbound ? "出库待核" : b.status || "单据状态待核";
    if (b.n <= 0) return "数量待核";
    if (b.freightHeld) return "到厂数量待核";
    if (!b.arr) transit = true;
    if (b.review) return "批次待复核";
    if (!b.unit || b.unit !== r.unit) return "单位待核";
    if (!Number.isFinite(b.n)) return "数量待核";
    if (b.arr) {
      if (b.src === "eta") return "按预计补录";
      if ((b.src !== "manual" && b.src !== "recorded") ||
          !validDateOnly(b.arr) || b.arr < b.day ||
          (b.src !== "manual" && b.arr > day)) return "到厂记录待核";
    } else {
      if (!validDateOnly(b.eta)) return "预计日期待核";
      if (b.eta < day) return "逾期未登记";
    }
    return "";
  }
  for (const b of r.b.flatMap(arrivalSlices)) {
    const reason = exclude(b);
    const date = b.arr || b.eta || "";
    const logged = !!b.arr && !reason;
    if (!reason) dates.push({ date, n: b.n, logged });
    if (lots) lots.push({
      group: b.group,
      label: b.inv || b.no || "待归批",
      unit: b.unit || "",
      date,
      n: b.n,
      logged,
      reason,
      cumulative: null,
    });
  }
  const cumulative = lots && new Map<string, number>();
  let logged = 0,
    total = 0,
    covered = "",
    expected = "";
  for (const event of dates.sort((a, b) => a.date.localeCompare(b.date))) {
    total = round(total + event.n);
    if (event.logged) logged = round(logged + event.n);
    cumulative?.set(event.date, total);
    if (need === null) continue;
    if (!covered && logged >= need) covered = event.date;
    if (!expected && total >= need) expected = event.date;
  }
  if (lots && cumulative) {
    // A date is the finest available time grain. Do not arbitrarily single
    // out one of several same-day shipments as the one that covered demand.
    lots.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    for (const lot of lots) {
      if (!lot.reason) lot.cumulative = cumulative.get(lot.date) ?? null;
    }
  }
  if (covered) expected = "";
  const risk =
    !deadline || need === null || covered
      ? ""
      : !expected
        ? "尚未覆盖需求"
        : expected > start
          ? "预计晚于上线"
          : expected > deadline
            ? "备料偏紧"
            : "";
  const arrived =
    r.incomplete || !r.unit || r.unitMixed || r.unitStatus === "shipment"
      ? null
      : logged;
  return {
    arrived,
    arrivalGap:
      need === null || arrived === null
        ? null
        : Math.max(0, round(need - arrived)),
    covered,
    expected,
    deadline,
    risk,
    transit,
  };
}
