import type {
  MaterialProgressView,
  ProgressRow,
} from "../../features/ainuoke-material-progress/projection.js";
import { normalizeSourceUnit } from "../../features/ainuoke-material-progress/confirmed-facts.js";
import { inspect } from "./contract.js";
import type { TrackingEvidence } from "./material-units.js";

import {
  factoryFact,
  remember,
  type FactoryHistory,
  type FactoryRecord,
} from "./factory-review.js";
type Req = Record<string, unknown>;
export type DemandProof = {
  factory?: FactoryRecord;
  unit: string | null;
  problem: string | null;
};
const ids = { fabric: 6086257, trim: 6086259 };
const norm = (s: unknown) =>
  typeof s === "string"
    ? s.normalize("NFKC").toUpperCase().replace(/\s+/gu, "")
    : "";
const same = (a: unknown, b: string) =>
  (typeof a === "string" || a === null) && norm(a) === norm(b);

// In the IT statistics only, trim IDs occupy the 9 billion namespace.
// Never match on a suffix, colour or quantity alone.
function indexReports(raw: unknown, contract: string) {
  const byId = new Map<string, Req>();
  if (!Array.isArray(raw) || raw.length > 2) return byId;
  for (const kind of ["fabric", "trim"] as const) {
    const reports = raw.filter((x) => x?.report === ids[kind]);
    if (reports.length !== 1) continue;
    const list = reports[0].rows;
    if (!Array.isArray(list) || list.length > 500) continue;
    const pending = new Map<string, Req>();
    for (const r of list) {
      if (
        !r ||
        r.ExpContractNo !== contract ||
        !Number.isSafeInteger(r.id) ||
        r.id <= 0 ||
        r.id >= 1_000_000_000
      )
        break;
      const k = kind + ":" + (r.id + (kind === "trim" ? 9_000_000_000 : 0));
      if (pending.has(k)) break;
      pending.set(k, r);
    }
    if (pending.size === list.length)
      for (const [k, r] of pending) byId.set(k, r);
  }
  return byId;
}

function verify(
  row: ProgressRow,
  proof: TrackingEvidence,
  r: Req | undefined,
): DemandProof {
  const d = row.demand;
  const problem = (message: string) => ({ unit: null, problem: message });
  if (!r) return problem("缺少唯一的申购明细");
  const material =
    d.materialType === "fabric"
      ? same(r.MenFu, d.width) && same(r.KeZhong, d.gsm)
      : same(r.ProductSpec, d.specification);
  if (
    !material ||
    r.ExpContractNo !== d.salesContractNo ||
    !norm(d.materialName) ||
    !same(r.CnName, d.materialName) ||
    !same(r.CnColor, d.materialColor) ||
    !d.supplyMethod ||
    r.SupplyType !== d.supplyMethod ||
    typeof r.TotalNum !== "number" ||
    r.TotalNum <= 0 ||
    r.TotalNum !== d.requiredQuantity
  )
    return problem("申购属性或数量不符");
  const unit = normalizeSourceUnit(r.QtyUnit);
  if (!unit || !/^[\p{L}0-9²³./]+$/u.test(unit)) return problem("申购单位待核");
  if (
    row.unitStatus === "conflict" ||
    [row.unit, proof.unit, row.business?.flows.purchase.unit].some(
      (v) => v && v !== unit,
    )
  )
    return problem("需求与现有单位冲突");
  return { unit, problem: null };
}

export function linkDemands(
  view: MaterialProgressView,
  tracking: TrackingEvidence[],
  raw: unknown,
  previous: FactoryHistory = {},
  at: string = view.fetchedAt ?? "",
) {
  const history = { ...previous };
  inspect(raw);
  const byId = indexReports(raw, view.rows[0]?.demand.salesContractNo ?? "");
  for (const [i, row] of view.rows.entries()) {
    const r = byId.get(
      row.demand.materialType + ":" + row.demand.sourceDetailId,
    );
    const p = tracking[i];
    const demand = verify(row, p, r);
    if (
      r &&
      row.demand.materialType === "fabric" &&
      row.demand.supplyMethod === "厂供" &&
      demand.unit &&
      row.demand.sourceDetailId
    ) {
      const fact = factoryFact(r, demand.unit, row.demand.requiredQuantity);
      if (fact)
        demand.factory = remember(history, row.demand.sourceDetailId, fact, at);
    }
    p.demand = demand;
    if (demand.problem && r && demand.problem !== "申购单位待核")
      p.reasons.push(demand.problem);
  }
  return history;
}
