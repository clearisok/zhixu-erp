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
  line_ids?: string[];
  arrived: string;
  capture?: Date;
};
export type Line = {
  owner?: string;
  track: GpsTrack;
  item: GpsItem;
  batch: GpsBatch;
  receiptIssue: string;
  explanation?: string;
  compatibleUnit: boolean;
};
export function freshCapture(snapshot: GpsSnapshot, now = Date.now()) {
  const age = now - Date.parse(snapshot.capturedAt);
  return age >= -60000 && age <= 3600000;
}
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
  if (!proof || !b.dispatch) return "缺少唯一出运依据";
  if (b.ledgerIssue) return b.ledgerIssue;
  const { material: m, shipment: a } = proof;
  if (
    item.stale ||
    a.no !== b.dispatch ||
    a.out !== b.issue ||
    !b.issueProof ||
    a.outbound !== b.outbound
  )
    return "出运依据待核";
  // The projection must preserve the dispatch ledger's own unit.
  if (
    !item.unit || item.unitConflict || !m.unit || m.unitMixed ||
    !a.unit || a.unit !== b.shipmentUnit
  )
    return "出运单位待核";
  if (
    b.outbound === "waiting" &&
    !m.incomplete &&
    !item.blocked &&
    a.n === b.qty &&
    b.qty > 0
  )
    return "待出库";
  if (
    !Number.isFinite(b.qty) ||
    b.qty <= 0 ||
    b.qty !== a.n ||
    !b.issue ||
    !a.count ||
    b.outbound !== "shipped" ||
    b.outQuantity !== b.qty ||
    item.blocked ||
    item.review ||
    m.incomplete
  )
    return "出库与出运数量待核";
  return "";
}

// Keep the receipt gate and its historic messages stable. Give the operator
// the specific evidence behind the aggregate quantity warning.
function explanation(item: GpsItem, b: GpsBatch, proof: Allocation | undefined, reason: string) {
  if (!reason) return;
  if (!b.dispatch) return "缺出运单号";
  if (!proof) return;
  if (reason === "出运单位待核") return !b.shipmentUnit ? "出运单缺少单位" :
    item.unitConflict || proof.material.unitMixed ? "同一物料存在多个单位" : "物料或出运单位依据不完整";
  if (reason !== "出库与出运数量待核") return;
  const issues: string[] = [];
  if (!b.issue) issues.push("缺出库单号");
  if (!b.issueDay) issues.push("缺出库日期");
  if (b.qty <= 0) issues.push("分配数量非正数");
  if (b.outQuantity == null || !proof.shipment.count) issues.push("缺可核实的出库数量");
  else if (b.outQuantity < b.qty) issues.push("尚未足量出库");
  else if (b.outQuantity > b.qty) issues.push("出库超过分配数量");
  if (item.need === null) issues.push("需求数量缺失");
  if (item.purchase === null) issues.push("采购数量不完整");
  if (item.inbound === null) issues.push("入库数量不完整");
  if (item.outbound === null) issues.push("物料出库合计不完整");
  if (item.batches.some(other => other.id !== b.id && other.outbound === "conflict"))
    issues.push("同物料其他出运分配存在冲突");
  if (!issues.length && proof.material.incomplete)
    issues.push(...proof.material.review.filter(s => /缺少|待核|冲突|不一致|不完整/.test(s)));
  return [...new Set(issues)].join("、") || "尚缺完整依据，需核实物料与关联单据";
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
        const proof = proofs.get(batch.id);
        const reason = receiptIssue(item, batch, proof);
        lines.push({
          owner: owners.get(track),
          track,
          item,
          batch,
          receiptIssue: reason,
          explanation: explanation(item, batch, proof, reason),
          compatibleUnit:
            !!proof &&
            !proof.material.unitStatus &&
            proof.material.unit === item.unit &&
            proof.shipment.unit === item.unit,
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
        version: 3,
        name: item.name,
        kind: item.kind,
        color: item.color,
        spec: item.spec,
        unit: item.unit,
        warehouse: b.issueProof,
        shipmentUnit: b.shipmentUnit,
        shipped: b.shipDay,
      },
    }))
    .sort((a, b) => a.line.localeCompare(b.line));
  return {
    members,
    fingerprint: digest(members),
    // Reproduce the immutable v2 encoding only for comparing an old hash.
    // New receipts never write a fabricated approval state.
    previous: () =>
      !lines.every((l) => l.compatibleUnit)
        ? undefined
        : digest(
            members.map(({ identity: i, ...rest }) => ({
              ...rest,
              identity: {
                version: 2,
                name: i.name,
                kind: i.kind,
                color: i.color,
                spec: i.spec,
                unit: i.unit,
                status: "生效",
                shipped: i.shipped,
              },
            })),
          ),
    legacy: () =>
      digest(
        members.map(({ identity, ...member }) => {
          void identity;
          return member;
        }),
      ),
  };
}
