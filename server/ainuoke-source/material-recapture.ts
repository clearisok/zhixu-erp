import {
  bindDirectory,
  DirectoryIssue,
  nextPagingDrift,
  type NextWindow,
} from "./next-directory.js";
import { isDeepStrictEqual } from "node:util";
import type { CollectorConfig } from "./collector.js";
import { SourceError } from "./contract.js";
import {
  CatalogConsistencyError,
  mutableCatalogFields,
} from "./catalog-consistency.js";
import {
  checkContractReports,
  RELIABLE_CAPTURE_VERSION,
  type ReliableEnvelope,
} from "./reliable-capture.js";
import {
  CatalogDiagnosticValidationError,
  retryableCapture,
  retryDelayMs,
  validateCatalogDiagnostic,
  type RequestDiagnostic,
} from "./sync-diagnostics.js";
import type { SelectedSourceRequest } from "./selected-source-once.js";

// Only a locally proved difference can enter this branch. Never grant retry
// permission from an upstream error string or use the rejected pages as data.
class MaterialDrift extends SourceError {}

// A failed page stays failed, including its original retryable flag. Only
// this local proof permits a fresh discovery, never a retry of that page.
class NextDrift extends CatalogDiagnosticValidationError {
  constructor(error: CatalogDiagnosticValidationError, code = error.code) {
    super(
      code,
      error.diagnostics,
      error.catalogChange,
      error.differences,
      error.recaptured,
      error.cause as SourceError,
      true,
    );
  }
}

function successful(r: RequestDiagnostic) {
  return (
    r.outcome === "complete" &&
    r.responseIsOk === true &&
    (r.httpStatus === null || (r.httpStatus >= 200 && r.httpStatus < 300)) &&
    (r.kind === "login"
      ? r.loginEvidence?.result === "accepted"
      : !r.loginEvidence && !r.loginDetails)
  );
}

function cleanTrace(capture: ReliableEnvelope, requests: RequestDiagnostic[]) {
  const m = capture.metrics;
  if (
    m.authRenewals !== 0 ||
    requests.length !== m.httpAttempts ||
    !isDeepStrictEqual(capture.contractFailures, {}) ||
    !requests.every(successful)
  )
    return false;
  if (
    m.logins &&
    (requests[0]?.kind !== "login" ||
      requests[0].loginEvidence?.result !== "accepted")
  )
    return false;
  return true;
}

function cleanRequests(
  capture: ReliableEnvelope,
  requests: RequestDiagnostic[],
) {
  if (!cleanTrace(capture, requests)) return false;
  let i = capture.metrics.logins;
  for (const read of capture.reads) {
    if (
      read.outcome !== "complete" ||
      read.requestCount !== read.pages.length ||
      read.failure ||
      read.rejectedResponse
    )
      return false;
    for (const page of read.pages) {
      const event = requests[i++];
      if (
        event?.kind !== "report" ||
        String(event.reportId) !== read.reportId ||
        event.page !== page.page ||
        event.pageSize !== page.pageSize ||
        event.receivedRows !== page.rows.length
      )
        return false;
    }
  }
  return i === requests.length;
}

function rejectNextDirectory(
  capture: ReliableEnvelope,
  error: CatalogDiagnosticValidationError,
  now: number,
): never {
  const reason = error.cause;
  const trace = error.diagnostics;
  if (
    reason instanceof CatalogConsistencyError ||
    (reason instanceof DirectoryIssue && reason.kind === "boundary")
  ) {
    // The complete pair has passed checkNextDirectory, including normalization
    // and both directions of the id/BillNo binding. The generic catalog also
    // calls style and formatting changes identity changes. Only this specific
    // Next window can reinterpret those as grounds to start over.
    if (!cleanRequests(capture, trace) || error.catalogChange?.scopeChanged)
      throw new CatalogDiagnosticValidationError(
        "sync_diagnostics_invalid",
        trace,
        error.catalogChange,
        error.differences,
        [],
        reason,
        true,
      );
    if (
      reason instanceof DirectoryIssue ||
      error.code === "catalog_additions_observed"
    )
      throw new NextDrift(error);
    throw new NextDrift(
      error,
      error.differences.some((d) => d.field === "InsideOrderNo")
        ? "material_factory_style_changed"
        : "catalog_business_content_changed",
    );
  }
  if (
    error.failure &&
    isDeepStrictEqual(error.failure, capture.failure) &&
    [
      "report_paging_inconsistent",
      "report_schema_invalid",
      "selected_source_row_limit",
    ].includes(error.code) &&
    cleanTrace(capture, trace)
  ) {
    let retry;
    try {
      retry = nextPagingDrift(capture, trace, now);
    } catch (issue) {
      if (issue instanceof SourceError)
        throw new CatalogDiagnosticValidationError(
          issue.code,
          trace,
          undefined,
          [],
          [],
          issue,
          true,
        );
      throw issue;
    }
    if (retry) throw new NextDrift(error);
  }
  throw error;
}

// Called only after v2 validated both full directory reads, account binding,
// envelope, pagination, row uniqueness and request budgets. The summary is
// bounded, so compare the original rows as well, including unknown fields.
function businessOnly(
  raw: unknown,
  error: CatalogDiagnosticValidationError,
  cfg: CollectorConfig,
  now: number,
) {
  const change = error.catalogChange;
  if (
    !change ||
    change.added ||
    change.removed ||
    change.identityChanges ||
    change.scopeChanged ||
    !change.changedFields.length
  )
    return false;
  const { schemaVersion, capture } = raw as {
    schemaVersion: string;
    capture: ReliableEnvelope;
  };
  if (
    schemaVersion !== "ainuoke-session-diagnostics.v1" ||
    capture.schemaVersion !== RELIABLE_CAPTURE_VERSION ||
    !cleanRequests(capture, error.diagnostics)
  )
    return false;
  const before = capture.reads[0],
    after = capture.reads.at(-1)!;
  if (
    before.contract !== null ||
    after.contract !== null ||
    before.phase !== "primary" ||
    after.phase !== "verification" ||
    before.pages.length !== after.pages.length
  )
    return false;

  let changed = 0;
  for (const [i, a] of before.pages.entries()) {
    const b = after.pages[i];
    const metadata = (p: typeof a) => ({
      ...p,
      rows: null,
      snapshotHash: null,
      fetchedAt: null,
    });
    if (
      !isDeepStrictEqual(metadata(a), metadata(b)) ||
      a.rows.length !== b.rows.length
    )
      return false;
    for (const [j, left] of a.rows.entries()) {
      const right = b.rows[j];
      if (
        [left, right].some(
          (row) =>
            Object.keys(row).sort().join(",") !== "sourceRowIdentity,values" ||
            ("Price" in row.values &&
              row.values.Price !== null &&
              !["string", "number"].includes(typeof row.values.Price)),
        )
      )
        return false;
      if (isDeepStrictEqual(left, right)) continue;
      const from = left.values,
        to = right.values;
      if (!isDeepStrictEqual(Object.keys(from).sort(), Object.keys(to).sort()))
        return false;
      const fields = Object.keys(from).filter(
        (key) => !isDeepStrictEqual(from[key], to[key]),
      );
      if (!fields.length) return false;
      for (const key of fields) {
        if (key === "InsideOrderNo") {
          if (
            [from[key], to[key]].some((v) => typeof v !== "string" || !v.trim())
          )
            return false;
        } else if (!mutableCatalogFields.has(key)) return false;
        changed++;
      }
    }
  }
  if (!changed || changed !== error.differences.length) return false;
  // A directory error normally short-circuits detail proof. A simultaneous
  // cross-contract response, missing page or incomplete pair must still stop.
  for (const contract of capture.selectedContracts) {
    const entry = before.pages
      .flatMap((p) => p.rows)
      .find((r) => r.values.BillNo === contract);
    if (!entry) return false;
    checkContractReports(
      capture,
      contract,
      { insideOrderNo: String(entry.values.InsideOrderNo ?? "") },
      cfg,
      now,
    );
  }
  return true;
}

export async function validateMaterialCapture(
  raw: unknown,
  cfg: CollectorConfig,
  request: SelectedSourceRequest,
  now: number,
  live: boolean,
  window?: NextWindow,
) {
  if (window && !live) throw new SourceError("selected_source_scope_mismatch");
  try {
    const checked = await validateCatalogDiagnostic(
      raw,
      cfg,
      request,
      now,
      [],
      [],
      window,
    );
    const { capture } = checked;
    if (
      window &&
      "integrity" in capture &&
      capture.mode === "catalog-discovery"
    ) {
      const envelope = (raw as { capture: ReliableEnvelope }).capture;
      if (
        !envelope.metrics.authRenewals &&
        !cleanRequests(envelope, checked.diagnostics)
      )
        throw new SourceError("sync_diagnostics_invalid");
      bindDirectory(capture.preview, window.key, envelope.sourceFingerprint);
    }
    return checked;
  } catch (error) {
    if (
      window &&
      request.mode === "catalog-discovery" &&
      error instanceof CatalogDiagnosticValidationError
    ) {
      rejectNextDirectory(
        (raw as { capture: ReliableEnvelope }).capture,
        error,
        now,
      );
    }
    if (
      live &&
      cfg.operatorUsername === "next-material" &&
      cfg.materialReport === "6087051" &&
      error instanceof CatalogDiagnosticValidationError &&
      error.cause instanceof CatalogConsistencyError &&
      ((error.code === "catalog_identity_or_scope_changed" && !error.failure) ||
        (error.code === "catalog_business_content_changed" &&
          error.failure?.scope === "BATCH" &&
          error.failure.retryable)) &&
      businessOnly(raw, error, cfg, now)
    ) {
      throw new MaterialDrift(
        error.catalogChange!.changedFields.includes("InsideOrderNo")
          ? "material_factory_style_changed"
          : "catalog_business_content_changed",
      );
    }
    throw error;
  }
}

// Only a proven request failure may cross the normal cycle boundary. A
// rejected login, a mixed trace or an unclassified error is never a timer.
function transientRequest(error: CatalogDiagnosticValidationError) {
  const f = error.failure,
    tail = error.diagnostics.at(-1);
  if (
    error.code !== "source_unavailable" ||
    f?.scope !== "REQUEST" ||
    !f.retryable ||
    f.originalType !== "NetworkAinuokeError" ||
    !tail ||
    tail.responseIsOk !== undefined ||
    tail.loginEvidence ||
    tail.loginDetails ||
    !error.diagnostics.slice(0, -1).every(successful)
  )
    return false;
  return tail.outcome === "http_error"
    ? tail.httpStatus === 429 || Number(tail.httpStatus) >= 500
    : tail.httpStatus === null &&
        [
          "timeout",
          "dns_error",
          "connection_refused",
          "connection_reset",
          "network_error",
        ].includes(tail.outcome);
}

export function materialRetry(
  error: unknown,
  attempt: number,
  available: boolean,
  allowDeferral: boolean,
) {
  const next = error instanceof NextDrift;
  if (
    !(error instanceof SourceError) ||
    error.failure?.scope === "SOURCE" ||
    (!next && error.failure?.retryable === false)
  )
    return null;
  const diagnostic =
    !next && error instanceof CatalogDiagnosticValidationError ? error : null;
  const timeout =
    error.code === "source_timeout" &&
    !diagnostic &&
    !error.failure &&
    !available;
  const transport = diagnostic && transientRequest(diagnostic);
  if (error.code === "source_unavailable" && !transport) return null;
  if (
    diagnostic &&
    !transport &&
    (!diagnostic.diagnostics.every(successful) ||
      !(error.cause instanceof CatalogConsistencyError))
  )
    return null;
  const drift = next || error instanceof MaterialDrift;
  if (drift && !available) return null;
  if (!drift && !retryableCapture(error.code, diagnostic?.diagnostics ?? null))
    return null;
  const canDefer = allowDeferral && !!(drift || transport || timeout);
  const delay = retryDelayMs(attempt + 1);
  if (delay === null && !canDefer) return null;
  return { delay, canDefer };
}
