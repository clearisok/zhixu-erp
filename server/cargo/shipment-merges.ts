import type { PoolClient } from "pg";
import { digest } from "./demand-exceptions.js";
import { estimate, shipmentId } from "./direct-freight.js";
import type { GpsBatch, GpsSnapshot, GpsTrack } from "./gps-source.js";
import { matchContracts, type ContractLink } from "./gps-view.js";
import {
  batches,
  evidence,
  today,
  type Line,
  type Receipt,
} from "./shipment-scope.js";
import { materialsByTrack } from "./tracking-index.js";

type Basis = NonNullable<GpsBatch["arrivalSource"]>;
export type Merge = {
  source_key: string;
  target_key: string;
  invoice: string;
  before_count: number;
  source_hash: string;
  before_hash: string;
  after_hash: string;
  eta: string;
  arrived: string | null;
  basis: Basis | null;
};

export async function readMerges(c: PoolClient) {
  // Each addition strictly increases the number of allocations on that invoice.
  return (
    await c.query<Merge & { source_ids: string[] }>(
      "SELECT source_ids,source_key,target_key,invoice,before_count,source_hash,before_hash,after_hash,eta::text,arrived::text,basis FROM cargo_shipment_merges ORDER BY target_key,before_count",
    )
  ).rows;
}

// The attribution guard is shared. Serialize just the two whole-shipment commands
// before reading either ledger, so a competing confirmation invalidates a preview.
export async function lockShipments(c: PoolClient) {
  await c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('cargo-whole-shipment',0))",
  );
}

export function complete(s: GpsSnapshot, key: string, lines: Line[]) {
  const limit = today();
  return (
    lines.length > 0 &&
    !s.incompleteBatches?.has(key) &&
    lines.every(
      ({ owner, track, item, batch: b, receiptIssue }) =>
        !receiptIssue &&
        owner &&
        track.active &&
        !track.failed &&
        !item.stale &&
        !b.mergeConflict &&
        !b.expressConflict &&
        b.issue &&
        b.dispatch &&
        b.issueDay &&
        b.issueDay <= limit &&
        b.issueDay <= s.day,
    )
  );
}

// Merge replay keeps its own historical evidence and does not grant a receipt.
export function mergeHash(lines: Line[], source = false, legacy = false) {
  return digest(
    lines
      .map(({ owner, track, item, batch: b }) => [
        b.id,
        owner,
        track.contract,
        track.sourceId,
        item.id,
        item.name,
        item.color,
        item.unit,
        item.kind,
        b.issue,
        b.dispatch,
        b.issueDay,
        b.issueMode,
        b.shipDay,
        b.qty,
        source ? null : b.invoice,
        source || b.mergedFrom ? [] : b.originals,
        ...(legacy ? [] : [item.spec, b.issueProof, b.shipmentUnit]),
      ])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
}

export function joinInvoice(
  target: Line[],
  source: Line[],
  sourceKey: string,
  eta = target[0].batch.eta,
) {
  const first = target[0].batch;
  const all = [...target, ...source];
  const day = all.reduce(
    (last, l) => (l.batch.issueDay! > last ? l.batch.issueDay! : last),
    "",
  );
  const modes = new Set(all.map((l) => l.batch.issueMode));
  const mode = modes.size > 1 ? "多种运输方式" : first.issueMode || first.mode;
  return all.map((line, i) => ({
    ...line,
    batch: {
      ...line.batch,
      group: first.group,
      invoice: first.invoice,
      day,
      mode,
      eta,
      arrived: first.arrived,
      arrivalSource: first.arrivalSource,
      unresolved: undefined,
      review: false,
      ...(i >= target.length ? { mergedFrom: sourceKey } : {}),
    },
  }));
}

export function copyTrack(track: GpsTrack, changes: Map<string, GpsBatch>) {
  if (!track.items.some((i) => i.batches.some((b) => changes.has(b.id))))
    return track;
  const copy = {
    ...track,
    items: track.items.map((item) => ({
      ...item,
      batches: item.batches.map((b) => changes.get(b.id) ?? b),
    })),
  };
  const materials = materialsByTrack.get(track);
  if (materials)
    materialsByTrack.set(
      copy,
      materials.map((m) => ({
        ...m,
        b: m.b.map((b) => {
          const p = changes.get(shipmentId(m.kind, b.id));
          return p
            ? {
                ...b,
                group: p.group,
                inv: p.invoice,
                day: (p.outbound ? p.issueDay : p.day) || "",
                eta: p.eta || "",
                arr: p.arrived || "",
                src: p.arrivalSource || "",
                review: p.review,
              }
            : b;
        }),
      })),
    );
  return copy;
}

// Replay only approved additions on a request-local view. A later declaration
// of the same document is verified as that addition, never counted a second time.
export function projectMerges(
  snapshot: GpsSnapshot,
  owners: ContractLink[],
  receipts: Receipt[],
  records: Awaited<ReturnType<typeof readMerges>>,
) {
  if (snapshot.arrivalProofs?.size)
    receipts = receipts.map((r) => {
      const fingerprint = snapshot.arrivalProofs?.get(
        digest([r.group_key, r.fingerprint, r.arrived]),
      );
      return fingerprint ? { ...r, fingerprint } : r;
    });
  if (!snapshot.direct || !records.length) return { snapshot, receipts };
  const keys = new Set(records.map((m) => m.source_key));
  const byAllocation = new Map(
    records.flatMap((m) =>
      m.source_ids.map((id) => [id, m.source_key] as const),
    ),
  );
  const targets = new Set(records.map((m) => m.target_key));
  const groups = batches(
    snapshot,
    matchContracts(snapshot, owners),
    () => true,
  );
  const sources = new Map<string, Line[]>();
  const bases = new Map<string, Line[]>();
  for (const [group, lines] of groups) {
    const base: Line[] = [];
    for (const l of lines) {
      const b = l.batch;
      const key = byAllocation.get(b.id) ?? (keys.has(group) ? group : null);
      if (key) {
        const source = sources.get(key) ?? [];
        source.push(l);
        sources.set(key, source);
      } else base.push(l);
    }
    if (targets.has(group)) bases.set(group, base);
  }
  // Declaring a previously merged document can move the upstream aggregate
  // ETA. Verify the original invoice independently before reusing its ETA.
  const originalEtas = new Map<string, string>();
  for (const [key, base] of bases) {
    if (groups.get(key)?.length === base.length) continue;
    const dates = base.map(({ batch: b }) =>
      estimate(b.issueDay ?? null, b.issueMode ?? ""),
    );
    if (dates.length && dates.every(Boolean))
      originalEtas.set(key, dates.sort().at(-1)!);
  }
  const saved = new Map(receipts.map((r) => [r.group_key, r]));
  const changes = new Map<string, GpsBatch>();
  const failed = new Set<string>();
  for (const m of records) {
    const source = sources.get(m.source_key) ?? [];
    const base = bases.get(m.target_key) ?? [];
    const originalEta = originalEtas.get(m.target_key);
    // A matching declaration also recomputes the historical backfill from
    // the expanded ETA. Only undo that derived change on the replay copy.
    const target =
      m.basis === "eta" &&
      originalEta === m.eta &&
      groups.get(m.target_key)?.every(
        ({ batch: b }) =>
          b.arrivalSource === "eta" && !!b.eta && b.arrived === b.eta,
      )
        ? base.map((line) => ({
            ...line,
            batch: { ...line.batch, eta: originalEta, arrived: originalEta },
          }))
        : base;
    const first = target[0]?.batch;
    const receipt = saved.get(m.target_key);
    const before = evidence(target);
    const approvedReceipt = receipt && (receipt.fingerprint === before.fingerprint ||
      receipt.fingerprint === before.previous());
    // All three hashes belong to one immutable record. Older entries had
    // no warehouse IDs and could only be created under strict unit equality.
    const legacy = mergeHash(source, true) !== m.source_hash;
    const matches =
      (!legacy || (source.every(l => l.compatibleUnit) && target.every(l => l.compatibleUnit) &&
        mergeHash(source, true, true) === m.source_hash)) &&
      !failed.has(m.target_key) &&
      complete(snapshot, m.source_key, source) &&
      complete(snapshot, m.target_key, target) &&
      target.length === m.before_count &&
      first.invoice === m.invoice &&
      !first.expressByDay &&
      target.every((l) => !l.batch.review) &&
      (first.eta === m.eta || originalEta === m.eta) &&
      source.every(
        ({ batch: b }) =>
          (b.group === m.source_key && b.unresolved === "pending") ||
          (b.group === m.target_key &&
            b.invoice === m.invoice &&
            !b.expressByDay),
      ) &&
      mergeHash(target, false, legacy) === m.before_hash &&
      (m.basis === "manual"
        ? approvedReceipt && receipt.arrived === m.arrived && !first.arrived
        : !m.basis ||
          (first.arrivalSource === m.basis && first.arrived === m.arrived));
    const joined = matches
      ? joinInvoice(target, source, m.source_key, m.eta)
      : [];
    if (
      !matches ||
      mergeHash(joined, false, legacy) !== m.after_hash ||
      (first.arrived && first.arrived < joined[0].batch.day!)
    ) {
      failed.add(m.target_key);
      for (const { batch: b } of source) {
        changes.set(b.id, {
          ...b,
          unresolved: undefined,
          mergeConflict: true,
          review: true,
          arrived: null,
          arrivalSource: undefined,
        });
      }
      continue;
    }
    // Bridge only the exact receipt prefix witnessed by this explicit addition.
    if (approvedReceipt && m.basis === "manual")
      saved.set(m.target_key, {
        ...receipt,
        fingerprint: evidence(joined).fingerprint,
      });
    bases.set(m.target_key, joined);
    for (const l of joined) changes.set(l.batch.id, l.batch);
  }
  for (const key of failed) {
    for (const { batch: b } of bases.get(key) ?? [])
      changes.set(b.id, { ...b, mergeConflict: true });
  }
  return {
    snapshot: {
      ...snapshot,
      orders: snapshot.orders.map((t) => copyTrack(t, changes)),
    },
    receipts: [...saved.values()],
  };
}
