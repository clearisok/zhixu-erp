import type { GpsBatch, GpsSnapshot, GpsTrack, GpsItem } from "./gps-source.js";
import type { matchContracts } from "./gps-view.js";
import { materialsByTrack } from "./tracking-index.js";
import {
  allocationId,
  type Material,
  type Shipment,
} from "./tracking-values.js";
import { digest } from "./demand-exceptions.js";

export type Linked = ReturnType<typeof matchContracts>;
export type Receipt = {
  group_key: string;
  fingerprint: string;
  arrived: string;
  capture?: Date;
};
export type Line = {
  owner?: string;
  track: GpsTrack;
  item: GpsItem;
  batch: GpsBatch;
  receiptIssue: string;
};
export function today() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

// Resolve each allocation once by the source detail ID. Neither a shared
// invoice nor a matching quantity proves that a document is effective.
type Allocation = { material: Material; shipment: Shipment };
function proofIndex(track: GpsTrack) {
  const index = new Map<string, Allocation | undefined>();
  for (const material of materialsByTrack.get(track) ?? []) {
    for (const shipment of material.b) {
      const id = shipment[allocationId];
      if (id) index.set(id, index.has(id) ? undefined : { material, shipment });
    }
  }
  return index;
}

function receiptIssue(item: GpsItem, b: GpsBatch, proof?: Allocation) {
  if (!proof || !b.issue || !b.dispatch) return "缺少唯一出运依据";
  const { material: m, shipment: a } = proof;
  if (a.status !== "生效") return "出运单状态待核";
  if (
    !item.unit ||
    item.unitConflict ||
    m.unitMixed ||
    m.unitStatus ||
    item.unit !== m.unit ||
    a.unit !== m.unit
  )
    return "出运单位待核";
  if (
    !Number.isFinite(b.qty) ||
    b.qty <= 0 ||
    b.qty !== a.n ||
    !a.count ||
    item.blocked ||
    item.review ||
    m.incomplete
  )
    return "出库与出运数量待核";
  if (item.stale || a.no !== b.dispatch || a.out !== b.issue)
    return "出运依据待核";
  return "";
}

// Index the entire source before applying any contract filter. A missing or
// ambiguous owner blocks the whole invoice, even if other rows are visible.
export function batches(
  s: GpsSnapshot,
  linked: Linked,
  include: (key: string) => boolean,
) {
  const owners = new Map(
    linked.flatMap((o) => o.tracks.map((t) => [t, o.id] as const)),
  );
  const groups = new Map<string, Line[]>();
  for (const track of s.orders) {
    let proofs: ReturnType<typeof proofIndex> | undefined;
    for (const item of track.items)
      for (const batch of item.batches) {
        if (!include(batch.group)) continue;
        const lines = groups.get(batch.group) ?? [];
        proofs ??= proofIndex(track);
        lines.push({
          owner: owners.get(track),
          track,
          item,
          batch,
          receiptIssue: receiptIssue(item, batch, proofs.get(batch.id)),
        });
        groups.set(batch.group, lines);
      }
  }
  return groups;
}
// v1 omitted material identity. Recognise it for review only, never
// infer its original unit from a later snapshot or rewrite an old receipt.
export function evidence(lines: Line[]) {
  const members = lines
    .map(({ owner, track, item, batch: b }) => ({
      owner,
      contract: track.contract,
      sourceId: track.sourceId,
      item: item.id,
      line: b.id,
      issue: b.issue,
      dispatch: b.dispatch,
      day: b.issueDay,
      mode: b.issueMode,
      invoice: b.invoice,
      originals: b.mergedFrom ? [] : b.originals,
      quantity: b.qty,
      identity: {
        version: 2,
        name: item.name,
        kind: item.kind,
        color: item.color,
        spec: item.spec,
        unit: item.unit,
        status: "生效",
        shipped: b.shipDay,
      },
    }))
    .sort((a, b) => a.line.localeCompare(b.line));
  return {
    members,
    fingerprint: digest(members),
    legacy: () =>
      digest(
        members.map(({ identity, ...member }) => {
          void identity;
          return member;
        }),
      ),
  };
}
