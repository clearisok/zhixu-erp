import type { PoolClient } from "pg";
import { digest } from "./demand-exceptions.js";
import type { GpsBatch, GpsSnapshot } from "./gps-source.js";
import { matchContracts, type ContractLink } from "./gps-view.js";
import { complete, copyTrack } from "./shipment-merges.js";
import { batches, evidence, type Line } from "./shipment-scope.js";

export type StoredDecision = {
  id: string;
  group_key: string;
  line_id: string | null;
  choice: string;
  basis: string;
  created_at: string;
  waybill: string | null;
  document_key: string | null;
  member_ids: string[] | null;
};

export async function readDecisions(c: PoolClient, expressOnly = false) {
  // Never expose the audit payload, raw operator identity or signature.
  return (
    await c.query<StoredDecision>(
      `SELECT id::text, group_key, line_id, choice, basis, waybill, document_key, member_ids,
       to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
     FROM cargo_shipment_decisions d
     ${expressOnly ? "WHERE choice = 'express'" : ""}
     ORDER BY d.id`,
    )
  ).rows;
}

export function documentKey({ batch: b, item }: Line) {
  return digest([item.kind, b.issue, b.dispatch]);
}

export function eligibleExpress(s: GpsSnapshot, group: string, lines: Line[]) {
  return (
    !!s.tracking &&
    complete(s, group, lines) &&
    lines.every((l) => {
      const b = l.batch;
      return (
        documentKey(l) === documentKey(lines[0]) &&
        b.unresolved === "undeclared-express" &&
        b.issueMode === "Express" &&
        !b.invoice &&
        !b.arrived &&
        !b.undated &&
        !b.independentWaybill &&
        !b.check?.removedCount &&
        !b.mergedFrom &&
        !l.item.excluded
      );
    })
  );
}

// Bind to the immutable allocation identities AND their original document.
// No invoice is invented. A later declaration or a changed/split group must
// not sign again, inherit a receipt, or trigger automatic historical backfill.
export function projectExpress(
  snapshot: GpsSnapshot,
  owners: ContractLink[],
  records: StoredDecision[],
) {
  const issued = records.filter((r) => r.choice === "express");
  if (!snapshot.direct || !issued.length) return snapshot;
  const byGroup = new Map(issued.map((r) => [r.group_key, r]));
  const byDoc = new Map(issued.map((r) => [r.document_key, r]));
  const byLine = new Map(
    issued.flatMap((r) => r.member_ids!.map((id) => [id, r] as const)),
  );
  const changes = new Map<string, GpsBatch>();
  for (const [group, lines] of batches(
    snapshot,
    matchContracts(snapshot, owners),
    () => true,
  )) {
    const original = byGroup.get(group);
    if (
      !original &&
      !lines.some((l) => byLine.has(l.batch.id) || byDoc.has(documentKey(l)))
    )
      continue;
    const valid =
      original &&
      eligibleExpress(snapshot, group, lines) &&
      original.basis === evidence(lines).fingerprint &&
      lines.every(
        (l) =>
          byLine.get(l.batch.id) === original &&
          byDoc.get(documentKey(l)) === original,
      );
    for (const { batch: b } of lines) {
      changes.set(
        b.id,
        original && valid
          ? {
              ...b,
              independentWaybill: original.waybill!,
              unresolved: undefined,
              review: false,
            }
          : {
              ...b,
              expressConflict: true,
              review: true,
              arrived: null,
              arrivalSource: undefined,
            },
      );
    }
  }
  return changes.size
    ? { ...snapshot, orders: snapshot.orders.map((t) => copyTrack(t, changes)) }
    : snapshot;
}
