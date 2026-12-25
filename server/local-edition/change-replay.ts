import { promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import type { Pool } from "pg";
import { previewCatalog } from "../ainuoke-source/catalog.js";
import { hash } from "../ainuoke-source/contract.js";
import { ownedContracts } from "../cargo/contract-scope.js";
import { verifyGpsPhases } from "../cargo/gps-view.js";
import type { GpsSnapshot } from "../cargo/gps-source.js";
import { projectFreight } from "../cargo/direct-freight.js";
import {
  collectFacts,
  compareFacts,
  type Baseline,
} from "../cargo/change-facts.js";
import { appendChanges } from "../cargo/change-store.js";
import { publicationScope, type materialFeed } from "./material-feed.js";

const encode = promisify(gzip),
  decode = promisify(gunzip);
type Feed = ReturnType<typeof materialFeed>;
type Frame = Awaited<ReturnType<Feed["freight"]["at"]>>;
async function verified(feed: Feed, archive: GpsSnapshot, key: string) {
  const frame = await feed.freight.at(key);
  const { value: f, link } = frame;
  if (
    !link ||
    link.round.binding !== feed.binding ||
    link.request !== f.requestId ||
    link.scope !== publicationScope(f) ||
    !Number.isFinite(Date.parse(f.at)) ||
    Date.parse(f.at) > Date.now() + 60000 ||
    Date.parse(f.at) < link.checked ||
    link.checked < link.round.start
  )
    throw Error("change_publication_invalid");
  const directory = (await feed.directory.at(link.directory)).value;
  const catalog = await previewCatalog(directory.bundle, link.checked);
  if (
    directory.requestId !== link.request ||
    hash(
      catalog.rows.map((r) => [r.sourceId, r.salesContractNo, r.styleNo ?? ""]),
    ) !== hash(f.contracts)
  )
    throw Error("change_directory_invalid");
  const facts = collectFacts(frame.key);
  const snapshot = verifyGpsPhases(projectFreight(f, archive, facts.observe));
  if (
    !snapshot.tracking ||
    !["6086257", "6086259", "6086875", "6086354", "6086930"].every(
      (report) => f.ledgers?.[report]?.report === report,
    )
  )
    throw Error("change_coverage_incomplete");
  return { frame, facts, snapshot };
}

// Follow only immutable links reachable from the verified live pointer. No
// directory scans, mtimes, old catalogue intake or upstream access on replay.
export async function pendingPublications(
  feed: Feed,
  tip: string,
  checkpoint?: string,
) {
  const queue: string[] = [];
  let cursor: string | null = tip;
  const seen = new Set<string>();
  while (cursor && cursor !== checkpoint) {
    if (seen.has(cursor)) throw Error("change_cycle");
    seen.add(cursor);
    const next: Frame["link"] = await feed.freight
      .manifest(cursor)
      .then((x) => x.meta.link)
      .catch(() => undefined);
    if (!next) break;
    queue.push(cursor);
    cursor = next.round.previous;
  }
  return queue.reverse();
}
export async function replayChanges(
  pool: Pool,
  feed: Feed,
  archive: GpsSnapshot,
  tip: string,
) {
  const binding = feed.binding;
  const c = await pool.connect();
  try {
    const {
      rows: [saved],
    } = await c.query(
      "SELECT publication FROM material_change_heads WHERE binding=$1",
      [binding],
    );
    let previous: string | undefined = saved?.publication;
    const queue = await pendingPublications(feed, tip, previous);
    if (!queue.length && previous !== tip) throw Error("change_missing");
    for (const key of queue) {
      const loaded = await verified(feed, archive, key).catch(() => undefined);
      if (!loaded) {
        if (key === tip) throw Error("change_unverified");
        continue; // An unavailable intermediate publication breaks the comparison.
      }
      const { frame, facts, snapshot } = loaded;
      const { round } = frame.link!;
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "material-history-" + binding,
      ]);
      const {
        rows: [head],
      } = await c.query(
        "SELECT * FROM material_change_heads WHERE binding=$1",
        [binding],
      );
      if (
        head?.publication !== previous ||
        (head && head.captured_at.getTime() >= Date.parse(snapshot.capturedAt))
      )
        throw Error("change_head_moved");
      await c.query("SELECT lock_order_attribution_write_guard()");
      const baseline = facts.finish(snapshot, await ownedContracts(c));
      const continuous =
        head &&
        !round.interrupted &&
        round.previous === previous &&
        Date.parse(snapshot.capturedAt) - head.captured_at.getTime() <= 3600000;
      if (continuous) {
        const before = JSON.parse(
          (await decode(head.baseline)).toString(),
        ) as Baseline;
        const events = compareFacts(
          before,
          baseline,
          key,
          snapshot.capturedAt,
          head.captured_at.toISOString(),
        );
        await appendChanges(c, binding, events);
      }
      const gap = head && !continuous;
      await c.query(
        `INSERT INTO material_change_heads(binding,publication,captured_at,baseline,gap_from,gap_to,initial)
 VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(binding) DO UPDATE SET
 publication=excluded.publication,captured_at=excluded.captured_at,baseline=excluded.baseline,
 gap_from=excluded.gap_from,gap_to=excluded.gap_to,initial=excluded.initial`,
        [
          binding,
          key,
          snapshot.capturedAt,
          await encode(JSON.stringify(baseline)),
          gap ? head.captured_at : head?.gap_from,
          gap ? snapshot.capturedAt : head?.gap_to,
          !continuous,
        ],
      );
      await c.query("COMMIT");
      previous = key;
    }
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
