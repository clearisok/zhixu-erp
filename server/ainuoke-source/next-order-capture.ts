import {
  AINUOKE_PAGE_SIZE,
  AINUOKE_PAGINATION,
  reportPageCount,
  reportPageRows,
} from "../../features/ainuoke-api/model/ainuoke-pagination.js";
import { normalizeAinuokeSalesContractNo as bill } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.js";
import type { AdditionBundle } from "./additions.js";
import { accountFingerprint, type CollectorConfig } from "./collector.js";
import { hash, inspect, pagesValid, SourceError } from "./contract.js";
import { grantFor } from "./edge-policy.js";
import { sharedDirectory, type NextWindow } from "./next-directory.js";
import {
  checkNextReferences,
  checkRead,
  validateCaptureFailure,
  validateReliableScope,
  verifyReportPair,
  type ReliableRead,
} from "./reliable-capture.js";
import type { createSessionCollector } from "./session-collector.js";
import { validateRequestDiagnostics } from "./sync-diagnostics.js";

type Pages = AdditionBundle["colors"][string];
export type OrderRead =
  | { contract: string; pages: Pages; verification: Pages }
  | { contract: string; problem: string };
const problems = new Set([
  "report_contract_key",
  "report_contract_missing",
  "report_content_changed",
  "report_total_changed",
  "report_paging_inconsistent",
  "report_identity_unproven",
  "selected_source_row_limit",
  "report_row_limit",
  "selected_source_timeout",
  "source_unavailable",
]);
function requireOrder(ok: unknown, code = "order_read_invalid"): asserts ok {
  if (!ok) throw new SourceError(code);
}
const query = (salesContractNo: string) => ({ salesContractNo });

// Recheck the original paired pages on both sides of the signed transfer.
export function verifyOrderRead(read: OrderRead, now: number) {
  inspect(read);
  requireOrder(
    read &&
      typeof read.contract === "string" &&
      !!read.contract &&
      Number.isFinite(now),
  );
  const { contract } = read;
  const keys = Object.keys(read).sort().join();
  if ("problem" in read) {
    requireOrder(keys === "contract,problem" && problems.has(read.problem));
    return;
  }
  requireOrder(keys === "contract,pages,verification");
  let last = 0;
  function pass(pages: Pages) {
    requireOrder(Array.isArray(pages) && pages.length && pages[0]);
    pagesValid(pages, now, 600000);
    const { total } = pages[0];
    requireOrder(
      total <= AINUOKE_PAGINATION.reportMaxRows &&
        pages.length === reportPageCount(total),
    );
    for (const [i, p] of pages.entries()) {
      requireOrder(
        p.schemaVersion === "ainuoke-direct-read.v2" &&
          p.reportId === "6087105" &&
          p.page === i + 1 &&
          p.pageSize === AINUOKE_PAGE_SIZE &&
          p.total === total &&
          Array.isArray(p.rows) &&
          reportPageRows(total, i + 1) === p.rows.length &&
          typeof p.fetchedAt === "string" &&
          Date.parse(p.fetchedAt) >= last &&
          /^[a-f0-9]{64}$/.test(p.snapshotHash) &&
          p.queryContext &&
          hash(p.queryContext) === hash(query(contract)),
      );
      last = Date.parse(p.fetchedAt);
      for (const row of p.rows) {
        requireOrder(
          row &&
            /^6087105:sha256:[a-f0-9]{64}$/.test(row.sourceRowIdentity) &&
            typeof row.values?.BillNo === "string" &&
            bill(row.values.BillNo) === contract,
          "source_scope_mismatch",
        );
      }
    }
    return {
      outcome: "complete" as const,
      reportId: "6087105" as const,
      queryContext: query(contract),
      contract,
      pages: pages as unknown as ReliableRead["pages"],
    };
  }
  verifyReportPair(pass(read.pages), pass(read.verification));
}

export async function captureOrderColors(
  cfg: CollectorConfig,
  owner: ReturnType<typeof createSessionCollector>,
  window: NextWindow,
  contract: string,
  now: () => number,
): Promise<OrderRead> {
  requireOrder(
    grantFor(cfg)?.phase === "live",
    "selected_source_scope_invalid",
  );
  const start = now();
  const proof = sharedDirectory(
    window,
    accountFingerprint(cfg),
    contract,
    start,
  );
  requireOrder(
    start - Date.parse(proof.bundle.discoveryBefore[0].fetchedAt) < 420000,
    "next_directory_expired",
  );
  if (!/^[A-Z0-9][A-Z0-9/._-]{0,79}$/u.test(contract))
    return { contract, problem: "report_contract_key" };
  const request = { mode: "catalog-contracts" as const, contracts: [contract] };
  const raw = await owner.collect(cfg, request, {
    capturePolicy: "integrity-v2",
    nextWindow: window.key,
    nextOrderOnly: true,
  });
  const end = now();
  requireOrder(
    raw &&
      typeof raw === "object" &&
      Object.keys(raw).sort().join() === "capture,requests,schemaVersion" &&
      "schemaVersion" in raw &&
      raw.schemaVersion === "ainuoke-session-diagnostics.v1" &&
      "requests" in raw &&
      "capture" in raw,
  );
  const events = validateRequestDiagnostics(raw.requests);
  const { value, directory, m } = await validateReliableScope(
    raw.capture,
    cfg,
    request,
    end,
    window,
  );
  const row = directory.rows.find((r) => r.salesContractNo === contract);
  requireOrder(
    row &&
      directory === proof &&
      value.reads.length <= 2 &&
      Object.keys(value.contractFailures).every((c) => c === contract),
    "source_scope_mismatch",
  );
  requireOrder(
    !m.logins &&
      !m.authRenewals &&
      events.length === m.httpAttempts &&
      events.every(
        (e) =>
          e.kind === "report" &&
          e.reportId === 6087105 &&
          e.pageSize === AINUOKE_PAGE_SIZE &&
          e.httpStatus !== 401 &&
          e.httpStatus !== 403 &&
          e.outcome !== "auth_error" &&
          e.outcome !== "tls_error",
      ),
    "sync_diagnostics_invalid",
  );
  const missing = checkNextReferences(value.reads, contract, row.sourceId);
  const fault = value.contractFailures[contract];
  for (const [i, r] of value.reads.entries()) {
    requireOrder(
      r.reportId === "6087105" &&
        r.contract === contract &&
        r.phase === (i ? "verification" : "primary") &&
        r.queryContext &&
        hash(r.queryContext) === hash(query(contract)),
      "source_scope_mismatch",
    );
    if (r.failure)
      requireOrder(
        fault && fault.code === r.failure.code && r.failure.scope !== "SOURCE",
      );
    if (!fault) requireOrder(r.outcome === "complete" && !r.rejectedResponse);
  }
  if (fault) {
    const f = validateCaptureFailure(fault, "CONTRACT");
    if (fault.scope === "SOURCE" || !problems.has(f.code))
      throw new SourceError(f.code, f);
    return { contract, problem: f.code };
  }
  try {
    requireOrder(!missing, "report_contract_missing");
    requireOrder(value.reads.length === 2);
    let index = 0;
    for (const r of value.reads) {
      checkRead(r, end);
      requireOrder(r.requestCount === r.pages.length);
      for (const page of r.pages) {
        const event = events[index++];
        requireOrder(
          event &&
            event.page === page.page &&
            event.outcome === "complete" &&
            event.responseIsOk &&
            event.receivedRows === page.rows.length,
          "sync_diagnostics_invalid",
        );
      }
    }
    requireOrder(index === events.length);
    const [a, b] = value.reads;
    const result = {
      contract,
      pages: a.pages as unknown as Pages,
      verification: b.pages as unknown as Pages,
    };
    verifyOrderRead(result, end);
    return result;
  } catch (e) {
    if (
      e instanceof SourceError &&
      e.failure?.scope !== "SOURCE" &&
      problems.has(e.code)
    )
      return { contract, problem: e.code };
    throw e;
  }
}
