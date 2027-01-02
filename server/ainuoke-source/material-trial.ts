import {
  projectMaterialProgress,
  type MaterialProgressView,
} from "../../features/ainuoke-material-progress/projection.js";
import type { AinuokeReportSnapshot } from "../../features/ainuoke-api/model/ainuoke-api.js";
import { trackingEvidence, type TrackingEvidence } from "./material-units.js";
import { linkDemands } from "./material-demands.js";
import { reconcile, type Reconciliation } from "./material-reconciliation.js";
import { selectMaterials } from "./material-selection.js";
import { normalizeAinuokeSalesContractNo } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.js";
import { hash, nextMaterialViewPages, SourceError, sourceIdText } from "./contract.js";
import {
  accountFingerprint,
  parseCollectorConfig,
  type CollectorConfig,
} from "./collector.js";
import type { createSessionCollector } from "./session-collector.js";
import type { NextWindow } from "./next-directory.js";
import { validateMaterialCapture } from "./material-recapture.js";
import { checkDirectoryScope, grantFor } from "./edge-policy.js";
import { syncSchedule, validDateOnly } from "./sync-schedule.js";

// Original pins identify the historical installation. Live discovery also
// admits later matches, independently of the fixed replay cohort.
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
  next = false,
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
  // Check every non-empty reference before allowing a bad line to be isolated.
  // Missing detail IDs must never hide another row belonging to a different order.
  const number = (r: Record<string, unknown>) =>
    next ? normalizeAinuokeSalesContractNo(r.ExpContractNo) : r.ExpContractNo;
  const id = (r: Record<string, unknown>) =>
    next ? sourceIdText(r.ExpContractID) : String(r.ExpContractID);
  if (
    rows.some(
      (r) =>
        (number(r) && number(r) !== t.contract) ||
        (id(r) && id(r) !== t.sourceId),
    )
  )
    return reject("trial_material_identity");
  if (
    rows.some(
      (r) =>
        !["面料", "辅料"].includes(String(r.lx)) ||
        !number(r) ||
        !id(r) ||
        !/^[1-9]\d*$/.test(String(r.ExpContractDetailID)),
    )
  )
    return reject(
      next ? "trial_material_incomplete" : "trial_material_identity",
    );
  reconcileShipments(rows);
  const view = projectMaterialProgress(
    { ...order, salesContractNo: t.contract },
    next ? nextMaterialViewPages(pages, t.contract) : pages,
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

export type LastGood = {
  view: MaterialProgressView;
  at: string;
  reconciliation?: Reconciliation;
  tracking?: TrackingEvidence[];
  factoryHistory?: import("./factory-review.js").FactoryHistory;
};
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

export function verifyOwnership(results: Map<string, TrialResult>) {
  const owners = new Map<string, string>();
  for (const [id, r] of results) {
    const good = r.lastGood;
    if (!good) continue;
    // A held identity must not be reused by another contract. Check the raw
    // capture too, including any candidates withheld from the user index.
    const held = good.reconciliation?.held.map((l) => l.row) ?? [];
    for (const row of [...good.view.rows, ...held]) {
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

type Collector = Pick<ReturnType<typeof createSessionCollector>, "collect">;
export type LiveState = TrialState & {
  active: TrialContract[];
  known: TrialContract[];
  checkedAt: string;
  review: number;
};

export type NextRun = {
  window: NextWindow;
  material: boolean;
  check: () => Promise<void>;
  onProblem: (code: string, index: number) => void;
  onResult?: (result: TrialResult) => void;
};

// The validation/replay entry point remains fixed to the original cohort.
export async function runMaterialTrial(
  scope: MaterialTrial,
  config: CollectorConfig,
  owner: Pick<ReturnType<typeof createSessionCollector>, "collect">,
  previous?: TrialState,
  clock: () => number = Date.now,
): Promise<TrialState> {
  const { scope: key, results } = await runCycle(
    scope,
    config,
    owner,
    previous,
    clock,
    false,
  );
  return { scope: key, results };
}

export async function runMaterialSync(
  scope: MaterialTrial,
  config: CollectorConfig,
  owner: Collector,
  previous?: LiveState,
  clock: () => number = Date.now,
  direct?: import("../local-edition/direct-sync.js").DirectSink,
  next?: NextRun,
) {
  return runCycle(scope, config, owner, previous, clock, true, direct, next);
}

async function runCycle(
  scope: MaterialTrial,
  config: CollectorConfig,
  owner: Collector,
  previous: TrialState | LiveState | undefined,
  clock: () => number,
  live: boolean,
  direct?: import("../local-edition/direct-sync.js").DirectSink,
  next?: NextRun,
): Promise<LiveState> {
  const cfg = parseCollectorConfig(config);
  const grant = grantFor(cfg);
  if (grant && (!live || !direct || !next || grant.phase !== "live"))
    return reject("trial_scope_invalid");
  const trial = structuredClone(
    checkMaterialTrial(scope, cfg.sourceKey, grant?.logical ?? accountFingerprint(cfg)),
  );
  const key = live ? hash(["next-material.v1", trial]) : hash(trial);
  if (cfg.materialReport !== "6087051" || (previous && previous.scope !== key))
    return reject("trial_scope_invalid");
  const results = new Map(previous?.results);
  const capture = async (request: Request) => {
    const include =
      live &&
      request.mode === "catalog-contracts" &&
      cfg.operatorUsername === "next-material";
    await next?.check();
    let raw = await owner.collect(cfg, request, {
      capturePolicy: "integrity-v2",
      nextWindow: next?.window.key,
      ...(include ? { nextDemands: true } : {}),
    });
    // Keep supplemental evidence outside the original integrity-v2 contract.
    let demands: unknown;
    if (include && raw && typeof raw === "object" && "nextDemands" in raw) {
      const { nextDemands, ...validatedSeparately } = raw;
      demands = nextDemands;
      raw = validatedSeparately;
    }
    const { capture } = await validateMaterialCapture(
      raw,
      cfg,
      request,
      clock(),
      live,
      next?.window,
    );
    if (!("integrity" in capture) || !capture.integrity)
      return reject("trial_capture_unverified");
    return { capture, demands, include };
  };
  const { capture: discovery } = await capture({
    mode: "catalog-discovery",
    contracts: [],
  });
  if (discovery.mode !== "catalog-discovery")
    return reject("trial_capture_unverified");
  if (grant) checkDirectoryScope(grant, discovery.bundle);
  const entries = discovery.bundle.discoveryAfter.flatMap((p) =>
    p.rows.map((r) => r.values),
  );
  const now = clock(),
    attemptedAt = new Date(now).toISOString();
  const priorKnown =
    previous && "known" in previous ? previous.known : trial.contracts;
  const entryId = (v: unknown) => (next ? sourceIdText(v) : String(v));
  const selected = live
    ? selectMaterials(entries, trial.owner, priorKnown, !previous, !!next)
    : { active: trial.contracts, review: 0 };
  const { review } = selected;
  let active = selected.active;
  if (
    live &&
    !trial.contracts.some((t) =>
      entries.some((r) => entryId(r.id) === t.sourceId),
    )
  )
    return reject("trial_directory_changed");
  if (live) {
    const before = selectMaterials(
      discovery.bundle.discoveryBefore.flatMap((p) =>
        p.rows.map((r) => r.values),
      ),
      trial.owner,
      priorKnown,
      !previous,
      !!next,
    );
    const sorted = (rows: TrialContract[]) =>
      [...rows].sort((a, b) => a.sourceId.localeCompare(b.sourceId));
    if (hash(sorted(before.active)) !== hash(sorted(active)))
      return reject("catalog_business_content_changed");
  }
  if (next) next.window.directory = discovery.preview;
  if (live && direct) {
    const inactive = await direct(discovery.bundle);
    if (inactive) active = active.filter(t => !inactive.has(t.sourceId));
  }
  const known = new Map(priorKnown.map((t) => [t.sourceId, t]));
  for (const t of active) known.set(t.sourceId, t);
  const due = active.filter((t) => {
    const entry = entries.find((v) => entryId(v.id) === t.sourceId);
    if (!entry || (!live && !matchesTrialEntry(t, trial.owner, entry)))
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
  due.sort((a, b) =>
    (results.get(a.sourceId)?.attemptedAt ?? "").localeCompare(
      results.get(b.sourceId)?.attemptedAt ?? "",
    ),
  );
  const selectedDue = next && !next.material ? [] : due.slice(0, 25);
  for (const [index, t] of selectedDue.entries()) {
    if (
      next &&
      clock() - Date.parse(discovery.bundle.discoveryBefore[0].fetchedAt) >=
        420000
    ) {
      // Do not start another bounded 180s capture on an expiring pair.
      // Keep already validated contracts. The scheduler can resume the rest.
      next.onProblem("next_directory_expired", index + 1);
      break;
    }
    const prior = results.get(t.sourceId)?.lastGood;
    const keep = (problem: string) => {
      next?.onProblem(problem, index + 1);
      const failed = { attemptedAt, lastGood: prior, problem };
      results.set(t.sourceId, failed);
      next?.onResult?.(failed);
    };
    let detail;
    try {
      detail = await capture({
        mode: "catalog-contracts",
        contracts: [t.contract],
      });
    } catch (error) {
      if (
        !next ||
        !(error instanceof SourceError) ||
        error.code !== "next_directory_expired"
      )
        throw error;
      next.onProblem("next_directory_expired", index + 1);
      break;
    }
    const { capture: batch, demands, include } = detail;
    if (batch.mode !== "catalog-contracts")
      return reject("trial_capture_unverified");
    const directory = batch.directory.bundle;
    for (const pages of [directory.discoveryBefore, directory.discoveryAfter]) {
      const rows = pages.flatMap((p) => p.rows.map((r) => r.values));
      const entry = rows.find((r) => entryId(r.id) === t.sourceId);
      if (
        !entry ||
        (live
          ? !selectMaterials(rows, trial.owner, [t], false, !!next).active.some(
              (c) => c.sourceId === t.sourceId && c.due === t.due,
            )
          : !matchesTrialEntry(t, trial.owner, entry))
      )
        return reject("trial_directory_changed");
    }
    const result = batch.contracts[t.contract];
    if ("code" in result) {
      keep(
        next && result.code === "report_material_empty"
          ? "trial_empty_report"
          : result.code,
      );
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
        !!next,
      );
      const at = result.materials.capturedAt;
      const updated: TrialResult = next && live
        ? { attemptedAt, lastGood: { view, at } }
        : trialUpdate(results.get(t.sourceId), view, attemptedAt, at);
      if (live && !updated.problem && updated.lastGood) {
        updated.lastGood.tracking = trackingEvidence(
          view,
          current.pages,
          updated.lastGood.at,
        );
        if (include)
          updated.lastGood.factoryHistory = linkDemands(
            view,
            updated.lastGood.tracking,
            demands,
            prior?.factoryHistory,
            updated.lastGood.at,
          );
        if (next) {
          const change = reconcile(prior, updated.lastGood);
          if (change) updated.lastGood.reconciliation = change;
          if (change?.held.length) next.onProblem("trial_partial_demand", index + 1);
        }
      }
      if (updated.problem) next?.onProblem(updated.problem, index + 1);
      results.set(t.sourceId, updated);
      next?.onResult?.(updated);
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
  return {
    scope: key,
    results,
    active,
    known: [...known.values()],
    review,
    checkedAt: new Date(clock()).toISOString(),
  };
}
