import type { Pool } from "pg";
import { blocked } from "../cargo/batch-arrivals.js";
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
    if (at !== Date.parse(s.capturedAt) || blocked(s, lines, s.day, true))
      continue;
    const proof = evidence(lines);
    if (proof.legacy() !== old.fingerprint) continue;
    verified.set(digest([at, key, old.fingerprint]), proof.fingerprint);
  }
  return verified;
}

// Original manifests are pinned at release from the site's verified backups.
// The live projection still checks the entire v2 identity on every read.
export async function historicalArrivals(
  pool: Pool,
  feed: ReturnType<typeof materialFeed>,
  archive: GpsSnapshot,
) {
  const proofs = new Map<string, string>();
  const { rows } = await pool.query<Receipt>(
    "SELECT group_key, fingerprint, captured_at AS capture, arrived::text FROM cargo_batch_arrivals WHERE NOT (members -> 0 ? 'identity')",
  );
  if (!rows.length) return proofs;
  const c = await pool.connect();
  const owners = await ownedContracts(c).finally(() => c.release());
  for (const at of new Set(rows.map((r) => r.capture!.getTime()))) {
    try {
      const { value } = await feed.freight.arrivalProof(at);
      if (Date.parse(value.at) !== at || value.isolated?.length) continue;
      const snapshot = verifyGpsPhases(projectFreight(value, archive));
      for (const [key, hash] of validateArchivedReceipts(
        snapshot,
        owners,
        rows,
      ))
        proofs.set(key, hash);
    } catch {
      console.warn("Historical arrival proof unavailable, retaining review");
    }
  }
  return proofs;
}
