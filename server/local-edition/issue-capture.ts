import { SourceError, inspect } from "../ainuoke-source/contract.js";
import type { Freight } from "./direct-sync.js";
import { checkIssueEvidence, type IssueEvidence } from "./issue-evidence.js";
import { materialFeedLimit } from "./material-feed.js";

const unavailable = new Set([
  "source_timeout", "source_limit", "capture_session_closed",
  "selected_source_timeout", "selected_source_response_limit", "logistics_transport",
]);
const degraded = new Set([
  "requests", "bytes", "timeout", "changed", "identity", "page", "report", "unavailable", "size",
]);

// Only the optional IPC runs inside the recovery boundary. Never catch
// authorization, lease, original report, publication or receipt failures here.
export async function attachIssues(
  freight: Freight,
  directory: Parameters<typeof checkIssueEvidence>[2],
  read: () => Promise<unknown>,
) {
  const { materials, requestId } = freight;
  const empty: IssueEvidence = { version: 1, requestId, rows: [] };
  const fallback = (reason: string) => {
    materials.issues = empty;
    checkIssueEvidence(materials, requestId, directory);
    console.warn(JSON.stringify({ stage: "domestic_issues", reason, rows: 0 }));
  };
  let response;
  try {
    response = await read();
  } catch (e) {
    if (e instanceof SourceError && unavailable.has(e.code)) return fallback(e.code);
    throw e;
  }

  inspect(response);
  const result = (response as { logistics?: {
    issues?: IssueEvidence; problem?: string; reason?: string | null;
    requests?: number; bytes?: number; activeMs?: number;
  } })?.logistics;
  if (result?.problem) {
    if (unavailable.has(result.problem)) return fallback(result.problem);
    throw new SourceError(
      ["auth_expired", "source_tls_untrusted", "selected_source_secret_reflection"].includes(result.problem)
        ? result.problem : "source_invalid",
    );
  }
  if (!result?.issues || result.issues.requestId !== requestId)
    throw new SourceError("source_scope_mismatch");
  const { issues, reason, requests, bytes, activeMs } = result;
  if (reason != null && (!degraded.has(reason) || issues.rows?.length !== 0))
    throw new SourceError("source_invalid");
  materials.issues = issues;
  try {
    checkIssueEvidence(materials, requestId, directory);
  } catch (e) {
    // Reject the entire optional projection, never repair an invalid line
    // or weaken the independent checks on received or replayed packets.
    if (e instanceof SourceError && e.code === "direct_report_invalid")
      return fallback("invalid");
    throw e;
  }
  // Check the entire uncompressed packet before any journal or transfer write.
  if (issues.rows.length && Buffer.byteLength(JSON.stringify(freight)) > materialFeedLimit)
    return fallback("size");
  const count = (v?: number) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
  console.log(JSON.stringify({
    stage: "domestic_issues", reason, rows: issues.rows.length,
    requests: count(requests), bytes: count(bytes), activeMs: count(activeMs),
  }));
}
