import type { ProgressRow } from "../../features/ainuoke-material-progress/projection.js";
import type { LastGood } from "./material-trial.js";
import type { TrackingEvidence } from "./material-units.js";
import { SourceError } from "./contract.js";

// Keep the complete capture immutable. A missing line can survive many reads,
// but never carries the old contract, a chain of snapshots, or a new timestamp.
type Line = { row: ProgressRow; at: string; proof?: TrackingEvidence };
export type Reconciliation = {
  held: Line[];
  hidden: string[];
  replacements: { before: string[]; after: string[] }[];
};

function captured(good: LastGood): Line[] {
  const { view, at, tracking } = good;
  return view.rows.map((row, i) => ({ row, at, proof: tracking?.[i] }));
}

export function visibleLines(good: LastGood) {
  const lines = captured(good);
  const change = good.reconciliation;
  if (!change?.held.length) return lines;
  const hidden = new Set(change.hidden);
  return [...lines.filter((l) => !hidden.has(id(l))), ...change.held];
}

export function hasCurrentLines(good: LastGood) {
  return good.view.rows.length > (good.reconciliation?.hidden.length ?? 0);
}

const id = (l: Line) => l.row.demand.sourceDetailId!;
const norm = (s?: string | null) => (s ?? "").normalize("NFKC").trim();
function family(l: Line) {
  const d = l.row.demand;
  return JSON.stringify([d.salesContractNo, d.materialType, d.materialCode,
    d.materialName, d.specification, d.width, d.gsm, d.supplyMethod].map(norm));
}

function unit({ row, proof }: Line) {
  if (row.unitStatus === "conflict" || proof?.demand?.problem) return null;
  const units = new Set([row.unit, proof?.unit, proof?.demand?.unit,
    row.business?.flows.purchase.unit].map(norm).filter(Boolean));
  return units.size === 1 ? [...units][0] : null;
}

// Source quantities are decimal. Do not accept rounding a difference to zero.
function quantity(lines: Line[]) {
  let sum = BigInt(0);
  for (const { row } of lines) {
    const n = row.demand.requiredQuantity;
    if (!Number.isFinite(n) || n <= 0 || n > Number.MAX_SAFE_INTEGER) return null;
    const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(String(n));
    if (!match) return null;
    sum += BigInt(match[1] + (match[2] ?? "").padEnd(9, "0"));
  }
  return sum;
}

function covered(single: Line, parts: Line[]) {
  const d = single.row.demand;
  const u = unit(single);
  if (!norm(d.materialCode) || !norm(d.materialName) || !norm(d.supplyMethod) ||
      !u || parts.some((l) => unit(l) !== u)) return false;
  const amount = quantity([single]);
  if (amount === null || quantity(parts) !== amount) return false;
  const colors = (l: Line) => l.row.demand.garmentColors.map(norm).filter(Boolean);
  const original = new Set(colors(single));
  const split = new Set(parts.flatMap(colors));
  if (original.size !== split.size || [...split].some((c) => !original.has(c))) return false;
  const color = norm(d.materialColor);
  if (parts.every((l) => norm(l.row.demand.materialColor) === color)) return true;
  // A common accessory may be replaced by separate garment colors. A mere
  // matching total of unrelated colors is not evidence of a split.
  if ((color && color !== "通用") || original.size < 2) return false;
  const seen = new Set<string>();
  for (const part of parts) {
    const scope = colors(part);
    if (!scope.length || !norm(part.row.demand.materialColor)) return false;
    for (const c of scope) {
      if (seen.has(c)) return false;
      seen.add(c);
    }
  }
  return true;
}

function index(lines: Line[]) {
  const result = new Map<string, Line>();
  for (const l of lines) {
    if (!id(l) || result.has(id(l))) throw new SourceError("trial_material_identity");
    result.set(id(l), l);
  }
  return result;
}

// Used independently by the collector and the receiver. Compare the last
// trusted lines (including earlier holds) with this complete report only.
export function reconcile(previous: LastGood | undefined, fresh: LastGood) {
  const current = captured(fresh);
  const now = index(current);
  if (!previous) return;
  const prior = visibleLines(previous);
  const old = index(prior);
  const groups = new Map<string, { before: Line[]; after: Line[] }>();
  for (const l of prior) {
    if (!now.has(id(l))) groups.set(family(l), { before: [], after: [] });
  }
  if (!groups.size) return;
  for (const l of prior) {
    const group = groups.get(family(l));
    if (!group) continue;
    const next = now.get(id(l));
    // A merge may retain one of the original IDs. Exclude unchanged siblings
    // from the balance so their new receipts always advance independently.
    if (!next || (family(next) === family(l) &&
        next.row.demand.requiredQuantity !== l.row.demand.requiredQuantity)) {
      group.before.push(l);
      if (next) group.after.push(next);
    }
  }
  for (const l of current) {
    if (!old.has(id(l))) groups.get(family(l))?.after.push(l);
  }
  const result: Reconciliation = { held: [], hidden: [], replacements: [] };
  for (const { before, after } of groups.values()) {
    const safe = (before.length === 1 && after.length > 1 && covered(before[0], after)) ||
      (after.length === 1 && before.length > 1 && covered(after[0], before));
    if (safe) {
      result.replacements.push({ before: before.map(id), after: after.map(id) });
    } else {
      result.held.push(...before);
      result.hidden.push(...after.map(id));
    }
  }
  return result;
}
