import { isDeepStrictEqual } from "node:util";
import { AINUOKE_PAGINATION } from "../../features/ainuoke-api/model/ainuoke-pagination.js";
import { SourceError, hash, pagesValid, sourceIdText } from "./contract.js";
import type { previewCatalog } from "./catalog.js";
import type { ReliableEnvelope, ReliableRead } from "./reliable-capture.js";
import type { RequestDiagnostic } from "./sync-diagnostics.js";

type Proof = Awaited<ReturnType<typeof previewCatalog>>;
export type NextWindow = { key: string; directory?: Proof };
// Only an in-process, accepted double read can supply the detail validator.
// Neither an archived file nor a same-key object reconstructed from JSON can.
const accepted = new WeakMap<
  Proof,
  { key: string; fingerprint: string; digest: string }
>();
export function bindDirectory(p: Proof, key: string, fingerprint: string) {
  accepted.set(p, { key, fingerprint, digest: hash(p) });
}
export function sharedDirectory(
  w: NextWindow,
  fingerprint: string,
  contract: string,
  now: number,
) {
  const p = w.directory;
  const proof = p && accepted.get(p);
  if (
    !p ||
    !proof ||
    proof.key !== w.key ||
    proof.fingerprint !== fingerprint ||
    proof.digest !== hash(p) ||
    !p.rows.some((r) => r.salesContractNo === contract)
  )
    throw new SourceError("selected_source_scope_mismatch");
  const first = Date.parse(p.bundle.discoveryBefore[0].fetchedAt);
  if (!Number.isFinite(first) || now - first > 600000 || now < first)
    throw new SourceError("next_directory_expired");
  return p;
}
type Position = { phase: ReliableRead["phase"]; page: number; row: number };
export class DirectoryIssue extends SourceError {
  constructor(
    readonly kind: "missing" | "duplicate" | "conflict" | "boundary",
    readonly position: Position,
    readonly prior?: Position,
  ) {
    super(
      kind === "boundary" ? "next_page_overlap" : "catalog_identity_ambiguous",
    );
  }
}

type Values = Record<string, unknown>;
type Row = { values: Values; sourceRowIdentity?: string };
const object = (v: unknown): v is Values =>
  !!v && typeof v === "object" && !Array.isArray(v);
const identity = (v: unknown) =>
  typeof v === "string" || Number.isSafeInteger(v) ? sourceIdText(v) : "";

// Compare the full rows, including additions and fields omitted from bounded
// change summaries. Scope markers must agree even if no order survives both reads.
export function directoryScope(values: Values): Values {
  return Object.fromEntries(
    Object.entries(values).filter(([key]) =>
      /tenant|permission|scope|accessright|accesscontrol|租户|权限/u.test(
        key
          .normalize("NFKC")
          .toLowerCase()
          .replace(/[\s_.-]/gu, ""),
      ),
    ),
  );
}

export function checkNextDirectory(before: ReliableRead, after: ReliableRead) {
  checkRows([before, after], true);
}

// Only one exact repeat at adjoining page edges, with the other full read
// independently unique and corroborating every retained row. A rejected page
// contributes evidence of conflicts only. Never build a snapshot from it.
function checkRows(
  reads: ReliableRead[],
  complete: boolean,
  rejected?: Values[],
) {
  const ids = new Map<string, string>(),
    bills = new Map<string, string>();
  let overlap: DirectoryIssue | undefined;
  let scope: Values | undefined;
  const passes = reads.map((read) => {
    const seen = new Map<string, { position: Position; record: Row }>();
    const scan = (rows: Row[], page: number) => {
      for (const [i, r] of rows.entries()) {
        const pos = { phase: read.phase, page, row: i + 1 };
        if (!object(r?.values)) throw new DirectoryIssue("missing", pos);
        const id = identity(r.values.id),
          bill = identity(r.values.BillNo).toUpperCase().replace(/\s/gu, "");
        if (!id || !bill || (!complete && /\[REDACTED\]/iu.test(id + bill)))
          throw new DirectoryIssue("missing", pos);
        const current = directoryScope(r.values);
        scope ??= current;
        if (
          !isDeepStrictEqual(scope, current) ||
          Object.values(r.values).some(
            (v) => v !== null && typeof v === "object",
          )
        )
          throw new SourceError("catalog_identity_or_scope_changed");
        if (
          (ids.has(id) && ids.get(id) !== bill) ||
          (bills.has(bill) && bills.get(bill) !== id)
        )
          throw new DirectoryIssue("conflict", pos, seen.get(id)?.position);
        ids.set(id, bill);
        bills.set(bill, id);
        const first = seen.get(id);
        if (first) {
          if (
            !complete ||
            overlap ||
            i !== 0 ||
            first.position.page !== page - 1 ||
            first.position.row !== 1000 ||
            !isDeepStrictEqual(first.record, r)
          )
            throw new DirectoryIssue("duplicate", pos, first.position);
          overlap = new DirectoryIssue("boundary", pos, first.position);
        } else seen.set(id, { position: pos, record: r });
      }
    };
    for (const p of read.pages) {
      if (
        Object.keys(p).sort().join(",") !==
          "fetchedAt,page,pageSize,queryContext,reportId,rows,schemaVersion,snapshotHash,total" ||
        p.rows.some(
          (r) =>
            !r ||
            Object.keys(r).sort().join(",") !== "sourceRowIdentity,values" ||
            typeof r.sourceRowIdentity !== "string" ||
            !r.sourceRowIdentity.trim(),
        )
      )
        throw new SourceError("catalog_identity_or_scope_changed");
      scan(p.rows, p.page);
    }
    if (rejected && read === reads.at(-1))
      scan(
        rejected.map((values) => ({ values })),
        read.requestCount,
      );
    return seen;
  });
  if (overlap) {
    const bad = overlap.position.phase === "primary" ? 0 : 1;
    const complete = passes[1 - bad],
      other = passes[bad];
    if (
      complete.size !== other.size + 1 ||
      [...other].some(
        ([id, v]) => !isDeepStrictEqual(complete.get(id)?.record, v.record),
      )
    )
      throw new DirectoryIssue("duplicate", overlap.position, overlap.prior);
    throw overlap;
  }
}

const limit = AINUOKE_PAGINATION.directoryMaxRows;
const size = 1000;
const metadataNumber = (value: unknown) => {
  if (typeof value === "string" && /^\d+$/u.test(value.trim()))
    value = Number(value);
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
};

// The SDK keeps an inexact-length page in pages, but a refused page size or
// excess total in rejectedResponse. Verify the actual contradiction and both
// typed failures; a code alone never grants another request.
function pagingEvidence(
  read: ReliableRead,
  fault: NonNullable<ReliableEnvelope["failure"]>,
) {
  const f = read.failure;
  const page = read.requestCount;
  if (
    !f ||
    f.scope !== "REPORT" ||
    f.code !== fault.code ||
    f.originalType !== fault.originalType ||
    f.page !== page ||
    f.pageSize !== size ||
    f.reportId !== read.reportId ||
    f.contract !== null ||
    !isDeepStrictEqual(f.actual, fault.actual) ||
    !isDeepStrictEqual(f.expected, fault.expected)
  )
    return;
  const rejected = read.rejectedResponse;
  if (
    f.code === "report_paging_inconsistent" &&
    f.originalType === "CaptureFault" &&
    fault.scope === "REPORT" &&
    f.ruleId === "REPORT.EXACT_PAGE" &&
    fault.ruleId === f.ruleId
  ) {
    const p = read.pages.at(-1);
    if (!p || rejected !== undefined || read.pages.length !== page) return;
    const total = read.pages[0].total;
    const actual = {
      page,
      pageSize: size,
      total: p.total,
      rows: p.rows.length,
    };
    const expected = {
      page,
      pageSize: size,
      total,
      rows: Math.min(size, total - (page - 1) * size),
    };
    if (
      !isDeepStrictEqual(actual, expected) &&
      isDeepStrictEqual(actual, f.actual) &&
      isDeepStrictEqual(expected, f.expected)
    )
      return { rows: undefined };
    return;
  }
  if (
    !object(rejected) ||
    !Array.isArray(rejected.rows) ||
    !rejected.rows.every(object) ||
    read.pages.length !== page - 1
  )
    return;
  const keys = Object.keys(rejected).sort().join(",");
  if (
    f.code === "selected_source_row_limit" &&
    f.originalType === "Refused" &&
    fault.scope === "BATCH" &&
    f.ruleId === "REPORT.READ" &&
    fault.ruleId === "CAPTURE.SHARED" &&
    keys === "page,pageSize,rows,total" &&
    rejected.page === page &&
    rejected.pageSize === size &&
    (metadataNumber(rejected.total) ?? 0) > limit
  )
    return { rows: rejected.rows };
  if (
    f.code !== "report_schema_invalid" ||
    f.originalType !== "ReportSchemaError" ||
    fault.scope !== "REPORT" ||
    f.ruleId !== fault.ruleId ||
    keys !== "dataCount,pageIndex,pageSize,rows"
  )
    return;
  const { dataCount, pageIndex, pageSize } = rejected;
  const index = metadataNumber(pageIndex),
    width = metadataNumber(pageSize);
  if (index === null || width === null || metadataNumber(dataCount) === null) {
    if (
      f.ruleId === "REPORT.PAGING_METADATA" &&
      isDeepStrictEqual(f.actual, { dataCount, pageIndex, pageSize })
    )
      return { rows: rejected.rows };
    return;
  }
  // 0 means use the requested coordinate, as in the SDK.
  const actual = { page: index || page, pageSize: width || size };
  const expected = { page, pageSize: size };
  if (
    f.ruleId === "REPORT.REQUESTED_PAGINATION" &&
    !isDeepStrictEqual(actual, expected) &&
    isDeepStrictEqual(f.actual, actual) &&
    isDeepStrictEqual(f.expected, expected)
  )
    return { rows: rejected.rows };
}

// Called only after account, window, request/row budgets and successful HTTP
// traces have been checked. All visible rows must still prove unique bindings.
export function nextPagingDrift(
  capture: ReliableEnvelope,
  requests: RequestDiagnostic[],
  now: number,
) {
  const { reads, failure } = capture;
  const last = reads.at(-1);
  if (
    capture.result !== "failed" ||
    !failure ||
    !last ||
    reads.length > 2 ||
    last.outcome !== "failed"
  )
    return false;
  const evidence = pagingEvidence(last, failure);
  if (!evidence) return false;
  let i = capture.metrics.logins;
  for (const [index, read] of reads.entries()) {
    if (
      read.reportId !== "6086103" ||
      read.contract !== null ||
      read.phase !== (index ? "verification" : "primary") ||
      !isDeepStrictEqual(read.queryContext, {}) ||
      read.requestCount < 1 ||
      read.requestCount > Math.ceil(limit / size) ||
      (read !== last &&
        (read.outcome !== "complete" || read.rejectedResponse !== undefined))
    )
      return false;
    if (read.pages.length) pagesValid(read.pages, now, 600000);
    let rows = 0;
    for (let j = 0; j < read.requestCount; j++) {
      const event = requests[i++],
        p = read.pages[j];
      if (
        !event ||
        event.kind !== "report" ||
        event.reportId !== 6086103 ||
        event.page !== j + 1 ||
        event.pageSize !== size ||
        event.receivedRows === undefined ||
        event.receivedRows !== (p ? p.rows?.length : evidence.rows?.length)
      )
        return false;
      rows += event.receivedRows;
      if (
        p &&
        (p.schemaVersion !== "ainuoke-direct-read.v2" ||
          p.reportId !== read.reportId ||
          p.page !== j + 1 ||
          p.pageSize !== size ||
          p.total > limit ||
          !Array.isArray(p.rows) ||
          !isDeepStrictEqual(p.queryContext, {}))
      )
        return false;
      if (
        j + 1 < read.requestCount &&
        (!p || p.total <= size || p.rows.length !== size)
      )
        return false;
    }
    if (read.rowsReceived !== rows) return false;
  }
  if (i !== requests.length) return false;
  checkRows(reads, false, evidence.rows);
  return true;
}

// Python str.strip() on a source style is part of the Next unit query.
// NFKC would change the actual query. JS trim() treats BOM differently.
export function nextUnitKey(v: unknown) {
  if (typeof v !== "string") return "";
  const space = (i: number) =>
    /\p{White_Space}/u.test(v[i]) ||
    (v.charCodeAt(i) >= 0x1c && v.charCodeAt(i) <= 0x1f);
  let start = 0,
    end = v.length;
  while (start < end && space(start)) start++;
  while (end > start && space(end - 1)) end--;
  return v.slice(start, end);
}
