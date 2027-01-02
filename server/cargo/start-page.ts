import { HttpError } from "../http/errors.js";
import type { readDemandView } from "./demand-routes.js";
import { digest } from "./demand-exceptions.js";
import { clamp, followCandidates, followScopeRevision, type followQuery } from "./follow-page.js";
import { effectiveNeed } from "./follow-coverage.js";
import { followFacts } from "./follow-up.js";
import type { GpsSnapshot } from "./gps-source.js";
import { gpsShipment, type matchContracts } from "./gps-view.js";
import type { StartDispatch, StartGroup, StartLot, StartPage, StartRow } from "./start-contract.js";
import { colorKey } from "./tracking-index.js";
import type { ScheduleHint } from "./tracking-page.js";
import { allocationId, domesticMismatch, missing as unlinkedIssues, offset, round, route, sum, type Material } from "./tracking-values.js";

type Query = ReturnType<typeof followQuery>;
type Candidate = ReturnType<typeof followCandidates>["candidates"][number];
type Shipment = NonNullable<ReturnType<typeof gpsShipment>>;
type Linked = ReturnType<typeof matchContracts>;

function missing(): never {
  throw new HttpError(404, "start_missing", "没有匹配的物料或批次");
}
function conflict(): never {
  throw new HttpError(409, "start_allocation_changed", "批次物料归属待核，请刷新后核对");
}

// A projection may combine several source demands. Compare the paired freight
// allocation IDs, never the raw cymxid, invoice text or a material name.
function forShipment(candidates: Candidate[], shipment: Shipment) {
  const remaining = new Map(shipment.lines.map((l) => [l.batch.id, l]));
  if (remaining.size !== shipment.lines.length) conflict();
  const linked: Candidate[] = [];
  for (const c of candidates) {
    let matched = false;
    for (const b of c.r.b) {
      if (b.group !== shipment.shipment.id) continue;
      const key = b[allocationId];
      if (!key) conflict();
      const line = remaining.get(key);
      if (
        !line || line.orderId !== c.order ||
        line.batch.qty !== b.n || line.batch.dispatch !== b.no
      ) conflict();
      remaining.delete(key);
      matched = true;
    }
    if (matched) linked.push(c);
  }
  if (remaining.size) conflict();
  return linked;
}

function combineLots(lots: StartLot[], stale: boolean) {
  const grouped = new Map<string, StartLot>();
  for (const lot of lots) {
    const key = JSON.stringify([lot.group, lot.unit, lot.date, lot.logged, lot.reason]);
    const prior = grouped.get(key);
    if (prior) prior.n = round(prior.n + lot.n);
    else grouped.set(key, lot);
    if (stale) lot.cumulative = null;
  }
  return [...grouped.values()];
}

const urgency = {
  海运: "常规运输",
  陆运: "需加急",
  快陆: "紧急出运",
  快递: "开工风险",
} as const satisfies Record<StartDispatch["mode"], StartDispatch["urgency"]>;

// Estimate the time left to ship the balance. Never treat this hypothetical
// trip as dated coverage, an inventory balance, or a request to ship twice.
function dispatchTiming(
  material: Material, lots: StartLot[], day: string, start: string, need: number,
): StartDispatch | undefined {
  if (lots.some(l => l.reason) || unlinkedIssues(material).length || domesticMismatch(material, day) ||
      material.o.some(o => !Number.isFinite(o.n) || o.n < 0)) return;
  const quantity = round(need - sum(lots));
  if (quantity <= 0) return;
  const plan = route(start, day, material.name);
  if (!plan) return;
  const mode = plan.mode || "快递";
  // Every existing lot is needed if we still have a balance to ship.
  const latest = lots.reduce((d, l) => !l.logged && l.date > d ? l.date : d, "");
  return {
    mode, quantity, urgency: urgency[mode], limit: plan.limit, eta: plan.eta,
    tooLate: !plan.mode,
    transitRisk: latest > start ? "预计晚于上线" : latest > plan.due ? "备料偏紧" : "",
  };
}

function dispatchStatus(dispatch: StartDispatch) {
  if (dispatch.transitRisk === "预计晚于上线") return dispatch.transitRisk;
  if (dispatch.urgency === "常规运输" && dispatch.transitRisk) return dispatch.transitRisk;
  return dispatch.urgency;
}

function startRow(c: Candidate, day: string, stale: boolean): StartRow {
  const material = { ...c.r, order: c.order };
  const lots: StartLot[] = [];
  const facts = followFacts(material, day, c.start, stale, lots);
  const need = effectiveNeed(material);
  const dispatch = !stale && need !== null && facts.deadline && !facts.covered && !facts.expected
    ? dispatchTiming(material, lots, day, c.start, need)
    : undefined;
  // Purchase-only exceptions are separate from physical coverage decisions.
  const label = stale
    ? "快照已过期"
    : !c.start
      ? "未排单"
      : material.demand?.status === "overseas"
        ? "海外采购"
        : need === null
          ? "待核"
          : facts.covered
            ? "已登记覆盖"
            : dispatch ? dispatchStatus(dispatch) : facts.risk || "预计按时";
  const output: StartRow["facts"] & { copy?: string[] } = facts;
  delete output.copy;
  if (dispatch) output.risk = label === "常规运输" ? "" : label;
  return {
    material,
    facts: output,
    start: c.start,
    label,
    dispatch,
    planVersion: c.assignments[0]?.planVersion ?? 0,
    assignments: c.assignments.flatMap(({ id, start, color }) =>
      id ? [{ id, start, color }] : []),
    lots: combineLots(lots, stale),
  };
}
function rank(row: StartRow) {
  switch (row.label) {
    case "预计晚于上线": return 0;
    case "开工风险": return row.dispatch?.tooLate ? 1 : 2;
    case "紧急出运": return 3;
    case "尚未覆盖需求": return 4;
    case "需加急":
    case "备料偏紧": return 5;
    case "待核":
    case "快照已过期": return 6;
    default: return 7;
  }
}

const compare = new Intl.Collator("zh-CN", { numeric: true }).compare;
function orderRows(a: StartRow, b: StartRow) {
  return (
    compare(a.start || "9999", b.start || "9999") ||
    rank(a) - rank(b) ||
    compare(a.facts.deadline || "9999", b.facts.deadline || "9999") ||
    compare(a.material.contract, b.material.contract) ||
    a.material.id.localeCompare(b.material.id)
  );
}

function groupOf(id: string, rows: StartRow[]): StartGroup {
  const { material: m, facts, start, label, dispatch } = rows[0];
  return {
    id,
    count: rows.length,
    contract: m.contract,
    style: m.style,
    name: m.name,
    color: m.color,
    start,
    deadline: facts.deadline,
    covered: facts.covered,
    expected: facts.expected,
    label,
    dispatch: dispatch && { mode: dispatch.mode, tooLate: dispatch.tooLate },
    chase: facts.chase,
  };
}

export function startPage(
  s: GpsSnapshot,
  linked: Linked,
  p: Query,
  plans: ScheduleHint[] | null,
  view: Awaited<ReturnType<typeof readDemandView>>,
  now = Date.now(),
): StartPage {
  if (!plans) throw new HttpError(403, "schedule_denied", "无排单查看权限");
  const lookup = p.shipmentGroup || p.demandKey;
  const shipment = p.shipmentGroup ? gpsShipment(s, linked, p.shipmentGroup) : null;
  if (p.shipmentGroup && !shipment) missing();
  // A ticket limits which contracts need a V5 projection, never the evidence
  // used for one material's coverage, nor the scope revision checked on return.
  const owners = shipment && new Set(shipment.shipment.orderIds);
  const subset = owners ? linked.filter((o) => owners.has(o.id)) : linked;
  const { day, stale, candidates, pending, unmatched } =
    followCandidates(s, subset, p, plans, view, now);
  const scope = followScopeRevision(s, linked, p, plans, view.revision(), day, stale);
  const end = offset(day, 6);
  const selected = shipment ? forShipment(candidates, shipment) : candidates;
  const rows: StartRow[] = [];
  for (const candidate of selected) {
    const start = candidate.start;
    if (!lookup && (
      (p.window === "none" ? !!start : !start) ||
      (p.window === "week" && (start < day || start > end))
    )) continue;
    rows.push(startRow(candidate, day, stale));
  }
  rows.sort(orderRows);
  const buckets = new Map<string, StartRow[]>();
  const allGroups = new Set<string>();
  if (!lookup) {
    for (const row of rows) {
      const m = row.material;
      const key = digest([m.order, row.start, colorKey(m.applicable || m.color)]);
      allGroups.add(key);
      if (p.window !== "none" && p.riskOnly && !row.facts.risk &&
          row.label !== "待核" && !stale) continue;
      const items = buckets.get(key) ?? [];
      items.push(row);
      buckets.set(key, items);
    }
  }
  const revision = digest([
    scope, p.window, p.riskOnly, p.q, [...p.keys.keys()], p.review, p.overseas,
    p.focusOrder, p.demandKey, p.shipmentGroup, pending,
    rows.map((r) => [r.material.order, r.material.id, r.material.demand?.key, r.label, r.dispatch]),
  ]);
  const total = lookup ? rows.length : buckets.size;
  const size = lookup ? 20 : 15;
  const page = clamp(p.page, total, size);
  const groups = [...buckets].slice(page * size, (page + 1) * size)
    .map(([key, members]) => groupOf(key, members));
  const result: StartPage = {
    day,
    capturedAt: s.capturedAt,
    stale,
    pending,
    changed: p.revision !== null && p.revision !== revision,
    scopeRevision: scope,
    revision,
    canPlan: true,
    total,
    allTotal: lookup ? total : allGroups.size,
    page,
    size,
    unmatched: [...unmatched.values()],
    groups,
  };
  if (result.changed) return result;
  if (shipment) result.shipment = shipment.shipment;
  if (lookup || p.group) {
    const entries = lookup ? rows : buckets.get(p.group!);
    if (!entries || (!lookup && !groups.some((g) => g.id === p.group))) missing();
    const part = lookup ? page : clamp(p.part, entries.length, 20);
    result.detail = {
      id: lookup || p.group!,
      total: entries.length,
      page: part,
      size: 20,
      rows: entries.slice(part * 20, (part + 1) * 20),
    };
  }
  return result;
}
