import { validDateOnly } from "../ainuoke-source/sync-schedule.js";
import type { StartLot } from "./start-contract.js";
import type { FollowFacts } from "./follow-contract.js";
import { coverage, effectiveNeed } from "./follow-coverage.js";
import { materialProgress } from "./material-progress.js";
import { colorKey, supplierConflict } from "./tracking-index.js";
import { allocateReceipts, sentShipment, shipped, round, spec, sum, type Material, type PurchaseTotal } from "./tracking-values.js";

// This key is only for reading across contracts. It never identifies a demand
// for confirmation or moves a purchase/receipt from one order to another.
export function materialGroupKey(r: Material): string {
  const d = r.d[0];
  if (
    !d?.code ||
    !r.unit ||
    !r.name ||
    !spec(r) ||
    !r.color ||
    r.unitMixed ||
    r.d.some((v) => v.code !== d.code || v.w !== d.w || v.g !== d.g)
  )
    return JSON.stringify(["row", r.order, r.contract, r.kind, r.id]);
  return JSON.stringify([
    "material",
    r.kind,
    r.brand,
    d.code,
    r.name,
    r.spec.normalize("NFKC").trim(),
    d.w,
    d.g,
    colorKey(r.color),
    colorKey(r.applicable),
    d.way === "客供" ? [d.styleColor, d.sizes] : null,
    r.unit,
  ]);
}

function responsibility(r: Material) {
  if (!r.name || !spec(r)) return "品名或规格待核";
  if (r.d.some((d) => d.way === "自购" && d.rawWay === ""))
    return "采购方式待核";
  if (r.d.every((d) => d.way === "自购")) return "";
  // If a factory-supplied body sets the need, only an explicitly linked
  // self-purchase can be followed. Never assign the balance proportionally.
  const owned = new Set<string>();
  for (const d of r.d) {
    if (d.way !== "自购" && d.purchaseIds?.length)
      return "混合供料的采购归属待核";
    if (d.way === "自购") for (const id of d.purchaseIds ?? []) owned.add(id);
  }
  return r.ps.every((p) => owned.has(p.id)) ? "" : "混合供料的采购归属待核";
}

// One plain-text cell per line. A fixed prefix and no embedded cell/line
// separators prevent source values from opening a formula cell when pasted.
function copyLines(r: Material, orders: PurchaseTotal[], gap: number) {
  const item = [r.name, r.color, spec(r)].filter(Boolean).join(" ");
  return orders
    .filter((p) => p.ordered > p.received)
    .map((p, index) => {
      const remainder = round(p.ordered - p.received);
      const shortage = index === 0 ? `，该物料需求缺口 ${gap} ${r.unit}` : "";
      return (
        `采购单 ${p.no}，${item}，已入库 ${p.received} ${r.unit}，` +
        `采购余量 ${remainder} ${r.unit}${shortage}，请确认剩余交期。`
      ).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ");
    });
}

export function followFacts(
  r: Material,
  day: string,
  start: string,
  stale: boolean,
  lots?: StartLot[],
): FollowFacts {
  const arrivals = coverage(r, day, start, lots);
  const need = effectiveNeed(r);
  const inbound = sum(r.i);
  const supplier =
    r.ps[0]?.supplier &&
    !r.review.includes(supplierConflict) &&
    r.ps.every((p) => p.supplier === r.ps[0].supplier)
      ? r.ps[0].supplier
      : "";
  const self =
    r.demand?.status !== "overseas" && r.d.some((d) => d.way === "自购");
  const allocation = r.ps.length && !supplier
    ? { reason: "供应商待核", orders: [] }
    : allocateReceipts(r);
  const shipmentIssue =
    r.b.some(
      (b) =>
        (b.outbound !== "waiting" && (!validDateOnly(b.day) || !shipped(b))) ||
        b.unit !== r.unit ||
        !Number.isFinite(b.n) ||
        b.n < 0,
    ) ||
    r.o.some((o) => o.n < 0 || (o.sid && !r.b.some((b) => b.id === o.sid)));
  const inputIssue = stale
    ? "快照已过期"
    : need === null
      ? r.demand?.issue || "需求待核"
      : !Number.isFinite(inbound) || inbound < 0
        ? "净入库数量待核"
        : r.i.some((i) => i.unit !== r.unit)
          ? "入库单位待核"
          : "";
  const reason =
    inputIssue ||
    (shipmentIssue ? "出运单据待核" : "") ||
    (self ? allocation.reason || responsibility(r) : "");
  const metrics = materialProgress({
    valid: !inputIssue,
    need,
    inbound,
    purchase: allocation.orders.length ? sum(r.ps) : null,
    supply: self && !reason ? "自购" : null,
    sent: sum(r.b.filter((b) => b.unit === r.unit && sentShipment(b, day))),
  });
  const outstanding =
    !stale && !r.incomplete && allocation.orders.length
      ? round(
          allocation.orders.reduce(
            (n, p) => n + Math.max(0, p.ordered - p.received),
            0,
          ),
        )
      : null;
  const copy =
    metrics.chase && metrics.demandGap !== null
      ? copyLines(r, allocation.orders, metrics.demandGap)
      : [];
  return {
    ...arrivals,
    ...(stale ? { covered: "", expected: "", risk: "", arrivalGap: null } : {}),
    supplier,
    gap: metrics.demandGap,
    outstanding,
    reason,
    chase: copy.length > 0,
    copy,
  };
}
