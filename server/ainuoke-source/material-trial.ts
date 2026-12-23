import {
  projectMaterialProgress,
  type MaterialProgressView,
} from "../../features/ainuoke-material-progress/projection.js";
import type { AinuokeReportSnapshot } from "../../features/ainuoke-api/model/ainuoke-api.js";
import { hash, SourceError } from "./contract.js";
import {
  accountFingerprint,
  parseCollectorConfig,
  type CollectorConfig,
} from "./collector.js";
import type { createSessionCollector } from "./session-collector.js";
import { validateCatalogDiagnostic } from "./sync-diagnostics.js";
import { syncSchedule, validDateOnly } from "./sync-schedule.js";

// Fixed first cohort. The three directory labels happen to agree for these
// contracts. None is an approved stand-alone owner field for future orders.
export interface TrialContract {
  sourceId: string;
  contract: string;
  due: string;
}
export interface MaterialTrial {
  sourceKey: string;
  accountFingerprint: string;
  owner: string;
  contracts: TrialContract[];
}

const reject = (code: string): never => {
  throw new SourceError(code);
};
export function checkMaterialTrial(
  value: MaterialTrial,
  sourceKey: string,
  fingerprint: string,
) {
  if (
    !value ||
    value.sourceKey !== sourceKey ||
    value.accountFingerprint !== fingerprint ||
    !/^[a-f0-9]{64}$/.test(fingerprint) ||
    !sourceKey ||
    typeof value.owner !== "string" ||
    !value.owner.trim() ||
    value.owner !== value.owner.trim() ||
    !Array.isArray(value.contracts) ||
    value.contracts.length !== 13 ||
    value.contracts.some(
      (t) =>
        !t ||
        typeof t.sourceId !== "string" ||
        !/^[1-9]\d*$/.test(t.sourceId) ||
        typeof t.contract !== "string" ||
        !/^[A-Z0-9][A-Z0-9/._-]{0,79}$/.test(t.contract) ||
        !validDateOnly(t.due) ||
        t.due <= "2027-01-01",
    ) ||
    new Set(value.contracts.map((t) => t.sourceId)).size !== 13 ||
    new Set(value.contracts.map((t) => t.contract)).size !== 13
  )
    return reject("trial_scope_invalid");
  return value;
}

export function matchesTrialEntry(
  t: TrialContract,
  owner: string,
  entry: Record<string, unknown>,
) {
  return (
    String(entry.id) === t.sourceId &&
    entry.BillNo === t.contract &&
    typeof entry.DeliveryDate === "string" &&
    entry.DeliveryDate.slice(0, 10) === t.due &&
    ["userName", "FSingleName", "MSingleName"].every(
      (k) => typeof entry[k] === "string" && entry[k].trim() === owner,
    )
  );
}

// Shipment rows are expanded over warehouse issues. Check each shipment
// against distinct issue lines, independently of how many joined rows exist.
// This check never assigns a shared shipment to individual demands.
function reconcileShipments(rows: Record<string, unknown>[]) {
  const totals = new Map<string, number>();
  const issues = new Map<
    string,
    { shipment: string; quantity: number; demand: string }
  >();
  const sums = new Map<string, number>();
  for (const r of rows) {
    if (r.cymxid === null || r.cymxid === undefined || r.cymxid === "")
      continue;
    const shipment = String(r.cymxid),
      quantity = Number(r.OutStoreNum),
      total = Number(r.CYNum);
    if (
      ![r.cymxid, r.ckmxid].every((id) => /^[1-9]\d*$/.test(String(id))) ||
      ![r.OutStoreNum, r.CYNum].every(
        (q) =>
          (typeof q === "number" ||
            (typeof q === "string" && q.trim() !== "")) &&
          Number.isFinite(Number(q)),
      ) ||
      quantity < 0 ||
      total < 0 ||
      (totals.has(shipment) && totals.get(shipment) !== total)
    )
      return reject("trial_shipment_unverified");
    totals.set(shipment, total);
    const id = r.lx + ":" + String(r.ckmxid),
      prior = issues.get(id);
    if (
      prior &&
      (prior.shipment !== shipment ||
        prior.quantity !== quantity ||
        prior.demand !== String(r.id))
    )
      return reject("trial_issue_conflict");
    if (!prior) {
      issues.set(id, { shipment, quantity, demand: String(r.id) });
      sums.set(shipment, (sums.get(shipment) ?? 0) + quantity);
    }
  }
  for (const [id, total] of totals)
    if (Math.abs(sums.get(id)! - total) > 1e-6)
      return reject("trial_shipment_mismatch");
}

export function projectTrialMaterials(
  t: TrialContract,
  order: { styleNo: string; insideOrderNo: string },
  pages: AinuokeReportSnapshot[],
) {
  const main = pages.filter((p) => p.reportId === "6087051");
  if (
    !main.length ||
    main.some(
      (p) =>
        !("salesContractNo" in p.queryContext) ||
        p.queryContext.salesContractNo !== t.contract,
    )
  )
    return reject("trial_material_scope");
  const rows = main.flatMap((p) => p.rows.map((r) => r.values));
  if (!rows.length) return reject("trial_empty_report");
  if (
    rows.some(
      (r) =>
        !["面料", "辅料"].includes(String(r.lx)) ||
        r.ExpContractNo !== t.contract ||
        String(r.ExpContractID) !== t.sourceId ||
        !/^[1-9]\d*$/.test(String(r.ExpContractDetailID)),
    )
  )
    return reject("trial_material_identity");
  reconcileShipments(rows);
  const view = projectMaterialProgress(
    { ...order, salesContractNo: t.contract },
    pages,
  );
  const demands = new Set(rows.map((r) => String(r.id)));
  if (
    view.sourceStatus !== "ready" ||
    view.rows.length !== demands.size ||
    view.rows.some(
      (r) =>
        !r.demand.sourceDetailId || !demands.delete(r.demand.sourceDetailId),
    )
  )
    return reject("trial_material_incomplete");
  return view;
}

type LastGood = { view: MaterialProgressView; at: string };
export type TrialResult = {
  attemptedAt: string;
  lastGood?: LastGood;
  problem?: string;
};
export type TrialState = { scope: string; results: Map<string, TrialResult> };
export function trialUpdate(
  prior: TrialResult | undefined,
  view: MaterialProgressView,
  attemptedAt: string,
  at: string,
): TrialResult {
  const ids = new Set(view.rows.map((r) => r.demand.sourceDetailId));
  if (prior?.lastGood?.view.rows.some((r) => !ids.has(r.demand.sourceDetailId)))
    return {
      attemptedAt,
      lastGood: prior.lastGood,
      problem: "trial_missing_demand",
    };
  return { attemptedAt, lastGood: { view, at } };
}

function verifyOwnership(results: Map<string, TrialResult>) {
  const owners = new Map<string, string>();
  for (const [id, r] of results) {
    for (const row of r.lastGood?.view.rows ?? []) {
      const entries = [
        ["purchase", row.purchases],
        ["inbound", row.inbounds],
        ["outbound", row.outbounds],
        ["shipment", row.shipments],
      ] as const;
      const check = (key: string) => {
        if (owners.has(key) && owners.get(key) !== id)
          return reject("trial_cross_contract_collision");
        owners.set(key, id);
      };
      check("demand:" + row.demand.sourceDetailId);
      for (const [kind, events] of entries)
        for (const event of events) {
          if (event.relation?.sourceDetailId)
            check(
              [
                kind,
                kind === "shipment" ? "" : row.demand.materialType,
                event.relation.sourceDetailId,
              ].join(":"),
            );
        }
    }
  }
}
type Request =
  | { mode: "catalog-discovery"; contracts: [] }
  | { mode: "catalog-contracts"; contracts: string[] };

// Only an existing, explicitly provided owner may perform reads. No DB handles,
// publication hooks, automatic startup, credentials on the client or retry loop.
export async function runMaterialTrial(
  scope: MaterialTrial,
  config: CollectorConfig,
  owner: Pick<ReturnType<typeof createSessionCollector>, "collect">,
  previous?: TrialState,
  clock: () => number = Date.now,
): Promise<TrialState> {
  const cfg = parseCollectorConfig(config);
  const trial = structuredClone(
    checkMaterialTrial(scope, cfg.sourceKey, accountFingerprint(cfg)),
  );
  const key = hash(trial);
  if (cfg.materialReport !== "6087051" || (previous && previous.scope !== key))
    return reject("trial_scope_invalid");
  const results = new Map(previous?.results);
  const capture = async (request: Request) => {
    const raw = await owner.collect(cfg, request, {
      capturePolicy: "integrity-v2",
    });
    const { capture } = await validateCatalogDiagnostic(
      raw,
      cfg,
      request,
      clock(),
    );
    if (!("integrity" in capture) || !capture.integrity)
      return reject("trial_capture_unverified");
    return capture;
  };
  const discovery = await capture({ mode: "catalog-discovery", contracts: [] });
  if (discovery.mode !== "catalog-discovery")
    return reject("trial_capture_unverified");
  const entries = discovery.bundle.discoveryAfter.flatMap((p) =>
    p.rows.map((r) => r.values),
  );
  const now = clock(),
    attemptedAt = new Date(now).toISOString();
  const due = trial.contracts.filter((t) => {
    const entry = entries.find((v) => String(v.id) === t.sourceId);
    if (!entry || !matchesTrialEntry(t, trial.owner, entry))
      return reject("trial_directory_changed");
    const prior = results.get(t.sourceId);
    return syncSchedule({
      deliveryDate: t.due,
      contractDate:
        typeof entry.ContractDate === "string"
          ? entry.ContractDate.slice(0, 10)
          : null,
      now,
      lastSuccessAt: prior?.lastGood?.at ?? null,
      lastAutomaticAttemptAt: prior?.attemptedAt ?? null,
    }).due;
  });
  // Isolate each contract's row, request and validation budgets. Reuse a single
  // session and re-check the actual directory used by each paired detail read.
  for (const t of due) {
    const prior = results.get(t.sourceId)?.lastGood;
    const keep = (problem: string) =>
      results.set(t.sourceId, { attemptedAt, lastGood: prior, problem });
    const batch = await capture({
      mode: "catalog-contracts",
      contracts: [t.contract],
    });
    if (batch.mode !== "catalog-contracts")
      return reject("trial_capture_unverified");
    const entry = batch.directory.bundle.discoveryAfter
      .flatMap((p) => p.rows)
      .find((r) => String(r.values.id) === t.sourceId);
    if (!entry || !matchesTrialEntry(t, trial.owner, entry.values))
      return reject("trial_directory_changed");
    const result = batch.contracts[t.contract];
    if ("code" in result) {
      keep(result.code);
      continue;
    }
    const current = result.materials.rows[0];
    try {
      const view = projectTrialMaterials(
        t,
        {
          styleNo: current.order.styleNo,
          insideOrderNo: current.order.insideOrderNo ?? "",
        },
        current.pages,
      );
      results.set(
        t.sourceId,
        trialUpdate(
          results.get(t.sourceId),
          view,
          attemptedAt,
          result.materials.capturedAt,
        ),
      );
    } catch (e) {
      if (
        !(e instanceof SourceError) ||
        e.code === "trial_material_identity" ||
        e.code === "trial_material_scope"
      )
        throw e;
      keep(e.code);
    }
  }
  verifyOwnership(results);
  return { scope: key, results };
}
