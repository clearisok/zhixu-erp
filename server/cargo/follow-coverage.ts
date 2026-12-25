import { validDateOnly } from "../ainuoke-source/sync-schedule.ts";
import type { FollowFacts } from "./follow-contract.js";
import { lead, offset, round, type Material } from "./tracking-values.ts";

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
export function coverage(r: Material, day: string, start: string): Coverage {
  const need = effectiveNeed(r);
  const deadline =
    r.demand?.status !== "overseas" && validDateOnly(start)
      ? offset(start, -lead(r.name))
      : "";
  const dates: { date: string; n: number; logged: boolean }[] = [];
  let transit = false;
  for (const b of r.b) {
    if (!validDateOnly(b.day) || b.day > day || b.status !== "生效" || b.n <= 0)
      continue;
    if (!b.arr) transit = true;
    if (b.review || !b.unit || b.unit !== r.unit || !Number.isFinite(b.n))
      continue;
    if (b.arr) {
      if (
        (b.src === "manual" || b.src === "recorded") &&
        validDateOnly(b.arr) &&
        b.arr >= b.day &&
        (b.src === "manual" || b.arr <= day)
      )
        dates.push({ date: b.arr, n: b.n, logged: true });
    } else if (validDateOnly(b.eta) && b.eta >= day) {
      dates.push({ date: b.eta, n: b.n, logged: false });
    }
  }
  let logged = 0,
    total = 0,
    covered = "",
    expected = "";
  for (const event of dates.sort((a, b) => a.date.localeCompare(b.date))) {
    total = round(total + event.n);
    if (event.logged) logged = round(logged + event.n);
    if (need === null) continue;
    if (!covered && logged >= need) covered = event.date;
    if (!expected && total >= need) expected = event.date;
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
