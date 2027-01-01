import type { Pool } from "pg";
import { blocked, readArrivals } from "../cargo/batch-arrivals.js";
import { ownedContracts } from "../cargo/contract-scope.js";
import { digest } from "../cargo/demand-exceptions.js";
import { projectFreight } from "../cargo/direct-freight.js";
import type { GpsSnapshot } from "../cargo/gps-source.js";
import {
  matchContracts,
  verifyGpsPhases,
  type ContractLink,
} from "../cargo/gps-view.js";
import { batches, evidence, type Receipt } from "../cargo/shipment-scope.js";
import type { materialFeed } from "./material-feed.js";

export function validateArchivedReceipts(
  s: GpsSnapshot,
  owners: ContractLink[],
  rows: Receipt[],
) {
  const verified = new Map<string, string>();
  if (!s.direct || !s.tracking) return verified;
  const saved = new Map(rows.map((r) => [r.group_key, r]));
  const linked = matchContracts(s, owners);
  for (const [key, lines] of batches(s, linked, (k) => saved.has(k))) {
    const old = saved.get(key)!;
    const at = old.capture?.getTime();
    // Verify the actual issuance at the pinned capture. The full fingerprint
    // binds both unit labels and warehouse details again on every live read.
    if (at !== Date.parse(s.capturedAt) || blocked(s, lines, s.day, true))
      continue;
    const proof = evidence(lines);
    if (proof.legacy() !== old.fingerprint) continue;
    verified.set(
      digest([key, old.fingerprint, old.arrived]),
      proof.fingerprint,
    );
  }
  return verified;
}

// Original manifests are pinned at release from the site's verified backups.
// The live projection still checks the entire restored identity on every read.
export async function historicalArrivals(
  pool: Pool,
  feed: ReturnType<typeof materialFeed>,
  archive: GpsSnapshot,
) {
  const proofs = new Map<string, string>();
  // Never extend the app role's three-column receipt grant. The sealed
  // references bind exactly the immutable receipt, timestamp and pointer.
  const pins = await feed.receiptPins().catch(() => []);
  if (!pins.length) return proofs;
  const c = await pool.connect();
  let rows: Receipt[], owners: ContractLink[];
  try {
    rows = await readArrivals(c);
    owners = await ownedContracts(c);
  } finally {
    c.release();
  }
  const seen = new Set<string>();
  for (const [at, manifest, ids] of pins) {
    try {
      const { value, key } = await feed.freight.arrivalProof(at);
      if (
        key !== manifest ||
        Date.parse(value.at) !== at ||
        value.isolated?.length
      )
        continue;
      const references = new Set(ids);
      const receipts = rows
        .filter((r) =>
          references.has(digest([at, r.group_key, r.fingerprint, r.arrived])),
        )
        .map((r) => ({ ...r, capture: new Date(at) }));
      if (!receipts.length) continue;
      const snapshot = verifyGpsPhases(projectFreight(value, archive));
      for (const [id, hash] of validateArchivedReceipts(
        snapshot,
        owners,
        receipts,
      )) {
        if (seen.has(id)) proofs.delete(id);
        else proofs.set(id, hash);
        seen.add(id);
      }
    } catch {
      console.warn("Historical arrival proof unavailable, retaining review");
    }
  }
  return proofs;
}
