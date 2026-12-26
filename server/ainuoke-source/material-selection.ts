import { normalizeAinuokeSalesContractNo } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.js";
import { SourceError, sourceIdText } from "./contract.js";
import { validDateOnly } from "./sync-schedule.js";
import type { TrialContract } from "./material-trial.js";

export const ownerFields = ["userName", "FSingleName", "MSingleName"] as const;

type Entry = Record<string, unknown>;

function dueDate(entry: Entry) {
  const raw = entry.DeliveryDate;
  if (
    typeof raw !== "string" ||
    !/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(
      raw,
    )
  )
    return null;
  const day = raw.slice(0, 10);
  // Live qualification follows the contract delivery day, independent of the
  // original thirteen installation pins and the scheduling reference date.
  return validDateOnly(day) && day > "2026-12-01" ? day : null;
}

export function matchesOwner(entry: Entry, owner: string) {
  const matches = (k: string) =>
    typeof entry[k] === "string" && entry[k].trim() === owner;
  return ownerFields.some(matches);
}

export function selectMaterials(
  entries: Entry[],
  owner: string,
  known: TrialContract[],
  initial: boolean,
  next = false,
) {
  const byId = new Map(known.map((t) => [t.sourceId, t.contract]));
  const byNumber = new Map(known.map((t) => [t.contract, t.sourceId]));
  const visited = new Set<string>(),
    numbers = new Set<string>();
  const active: TrialContract[] = [];
  let review = 0;
  for (const r of entries) {
    const sourceId = next ? sourceIdText(r.id) : String(r.id ?? ""),
      contract =
        next && typeof r.BillNo === "string"
          ? normalizeAinuokeSalesContractNo(r.BillNo)
          : r.BillNo;
    if (
      typeof contract !== "string" ||
      !contract ||
      !sourceId ||
      visited.has(sourceId) ||
      numbers.has(contract) ||
      (byId.has(sourceId) && byId.get(sourceId) !== contract) ||
      (byNumber.has(contract) && byNumber.get(contract) !== sourceId)
    )
      throw new SourceError("catalog_identity_changed");
    visited.add(sourceId);
    numbers.add(contract);
    const due = dueDate(r);
    if (!due) continue;
    if (!matchesOwner(r, owner)) continue;
    if (
      !/^[1-9]\d*$/.test(sourceId) ||
      !/^[A-Z0-9][A-Z0-9/._-]{0,79}$/.test(contract)
    ) {
      review++;
      continue;
    }
    active.push({ sourceId, contract, due });
  }
  // Establish tenant visibility using all pins before the first detail request.
  if (initial && known.some((t) => !visited.has(t.sourceId)))
    throw new SourceError("trial_directory_changed");
  return { active, review };
}
