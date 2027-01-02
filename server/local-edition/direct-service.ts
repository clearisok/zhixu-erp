import { acknowledgement } from "../edge/consumption.js";
import { historicalArrivals } from "./historical-arrivals.js";
import { verifyFreightDirectory } from "./freight-isolation.js";
import { replayChanges } from "./change-replay.js";
import type { Pool } from "pg";
import type { GpsSnapshot } from "../cargo/gps-source.js";
import { verifyGpsPhases } from "../cargo/gps-view.js";
import { projectFreight } from "../cargo/direct-freight.js";
import { consumeDirectory } from "./direct-sync.js";
import { publicationScope, type materialFeed } from "./material-feed.js";

// App side only. Directory intake does not wait for the slower shipment report.
// Replace the entire view together so even order-scoped reads see the same ETA.
export async function directService(
  pool: Pool,
  feed: ReturnType<typeof materialFeed>,
  key: string,
  fingerprint: string,
  archive: GpsSnapshot,
) {
  const acknowledge = process.env.WEAVEOPS_EDGE_OBSERVE === "1"
    ? acknowledgement("/edge-observed",feed.binding) : undefined;
  const arrivalProofs = await historicalArrivals(pool, feed, archive);
  let directory: string | undefined,
    freight: string | undefined,
    current: GpsSnapshot | undefined;
  // An unavailable receipt mount must withhold the ACK, never the web site.
  // The next refresh retries the exact observed hashes without republishing.
  async function observe() {
    if (!acknowledge) return;
    try {
      await acknowledge(directory, freight, await feed.observedMaterial());
    } catch {
      console.warn("edge_observation_pending");
    }
  }
  async function refresh() {
    directory = await consumeDirectory(pool, feed, key, fingerprint, directory);
    const next = await feed.freight.load(freight);
    if (!next) {
      await observe();
      return;
    }
    const f = next.value;
    const { rows } = await pool.query(
      `SELECT r.captured_at,e.source_id,e.sales_contract_no FROM ainuoke_catalog_runs r
    JOIN ainuoke_source_profiles p ON p.source_key=r.source_key AND p.enabled AND p.account_fingerprint=r.account_fingerprint
    JOIN ainuoke_catalog_entries e ON e.source_key=p.source_key
    WHERE r.source_key=$1 AND r.account_fingerprint=$2 AND r.request_id=$3`,
      [key, fingerprint, f.requestId],
    );
    const identities = new Map(
      rows.map((r) => [r.source_id, r.sales_contract_no]),
    );
    if (
      !rows.length ||
      !f.contracts.every(
        ([sourceId, contract]) => identities.get(sourceId) === contract,
      ) ||
      Date.parse(f.at) < new Date(rows[0].captured_at).getTime() ||
      Date.parse(f.at) > Date.now() + 60000 ||
      (current && Date.parse(f.at) <= Date.parse(current.capturedAt))
    )
      throw Error("direct_unpublished");
    if (f.isolated || f.materials.issues !== undefined) {
      const pair = next.link ?? next.pair;
      if (
        !pair ||
        pair.request !== f.requestId ||
        pair.scope !== publicationScope(f) ||
        !Number.isFinite(pair.checked) ||
        Date.parse(f.at) < pair.checked
      )
        throw Error("direct_unpublished");
      const paired = (await feed.directory.at(pair.directory)).value;
      await verifyFreightDirectory(paired, f, pair.checked);
    }
    const snapshot = verifyGpsPhases(projectFreight(f, archive));
    snapshot.arrivalProofs = arrivalProofs;
    current = snapshot;
    freight = next.key;
    await observe();
    console.log(
      JSON.stringify({
        freight: snapshot.capturedAt,
        contracts: snapshot.orders.length,
        phases: snapshot.phaseCounts,
      }),
    );
  }
  let replayed: string | undefined;
  let interrupted = true;
  async function history() {
    if (!freight || process.env.WEAVEOPS_DISABLE_MATERIAL_CHANGES === "1")
      return;
    try {
      if (replayed !== freight) {
        await replayChanges(pool, feed, archive, freight);
        replayed = freight;
      }
      interrupted = !!(await feed.interrupted());
    } catch {
      interrupted = true;
      console.warn("Material history retained last verified checkpoint");
    }
  }
  await refresh();
  if (!current) throw Error("direct_snapshot_missing");
  let busy = true;
  void history().finally(() => {
    busy = false;
  });
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await refresh();
      await history();
    } catch {
      interrupted = true;
      console.warn("Next direct refresh retained previous snapshot");
    } finally {
      busy = false;
    }
  }, 15000);
  timer.unref();
  return {
    read: () => current!,
    changes: {
      binding: feed.binding,
      interrupted: () => interrupted || replayed !== freight,
    },
    stop: () => clearInterval(timer),
  };
}
