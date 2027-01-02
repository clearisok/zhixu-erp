import { projectExpress, type StoredDecision } from "./express-batches.js";
import { digest } from "./demand-exceptions.js";
import { estimate } from "./direct-freight.js";
import type { GpsBatch, GpsSnapshot, GpsTrack } from "./gps-source.js";
import { matchContracts, type ContractLink } from "./gps-view.js";
import type { ShipmentAction } from "./shipment-actions.js";
import { projectMerges, type readMerges } from "./shipment-merges.js";
import {
  batches,
  evidence,
  freshCapture,
  type Line,
  type Receipt,
} from "./shipment-scope.js";
import { materialsByTrack } from "./tracking-index.js";
import { allocationId } from "./tracking-values.js";

export type ReviewLine = {
  id: string;
  contract: string;
  style: string;
  name: string;
  color: string;
  spec: string;
  qty: number;
  unit: string;
  out: number | null;
  outUnit?: string;
  issue: string;
  dispatch: string;
  reason: string;
  explanation?: string;
  ledgerQty?: number;
  unitWarning?: string;
  removed: boolean;
  action?: ShipmentAction["action"];
  history: { action: ShipmentAction["action"]; at: string }[];
};
export type ShipmentReview = {
  group: string;
  capturedAt: string;
  total: number;
  signature?: string;
  readonlyReason?: string;
  lines: ReviewLine[];
};

type ReviewGroup = {
  lines: Line[];
  removed: Set<string>;
  locked: boolean;
  waiting: boolean;
};

// The source remains intact. Only the current request's signing scope and
// in-transit quantities lose the removed allocations, never the demand.
function projectTrack(track: GpsTrack, changes: Map<string, GpsBatch | null>) {
  if (!track.items.some((i) => i.batches.some((b) => changes.has(b.id))))
    return track;
  const copy = {
    ...track,
    items: track.items.map((item) => {
      const batches = item.batches.flatMap((b) =>
        changes.has(b.id) ? (changes.get(b.id) ?? []) : b,
      );
      return {
        ...item,
        batches,
        shipment: batches.reduce((n, b) => n + b.qty, 0),
      };
    }),
  };
  const materials = materialsByTrack.get(track);
  if (materials)
    materialsByTrack.set(
      copy,
      materials.map((m) => {
        const removed = new Set<string>();
        const b = m.b.flatMap((b) => {
          const next = changes.get(b[allocationId] ?? "");
          if (next === null) {
            removed.add(b.id);
            return [];
          }
          return next
            ? [
                {
                  ...b,
                  day: next.issueDay ?? "",
                  eta: next.eta ?? "",
                  review: next.review || !!next.check?.checkCount,
                },
              ]
            : [b];
        });
        // A reservation can carry a future issue ID. It is not an actual
        // warehouse movement and must not consume stock after removal.
        return {
          ...m,
          b,
          o: removed.size ? m.o.filter((o) => !removed.has(o.sid)) : m.o,
        };
      }),
    );
  return copy;
}

export function shipmentView(
  source: GpsSnapshot,
  owners: ContractLink[],
  receipts: Receipt[],
  merges: Awaited<ReturnType<typeof readMerges>>,
  actions: ShipmentAction[],
  decisions: StoredDecision[] = [],
  freight: import("./freight-events.js").FreightEvent[] = [],
) {
  const snapshot = projectExpress(source, owners, decisions);
  const reviews = new Map<string, ReviewGroup>();
  const history = new Map<string, ShipmentAction[]>();
  const revisions = new Map<string, string>();
  const bases = new Map<string, string>();
  const changes = new Map<string, GpsBatch | null>();
  for (const row of actions) {
    const list = history.get(row.line_id) ?? [];
    list.push(row);
    history.set(row.line_id, list);
    revisions.set(row.group_key, row.id);
  }
  const freightGroups = new Set(freight.map(e=>e.group_key));
  const freightLines = new Set(freight.flatMap(e=>e.members.map(m=>m.line)));
  const signed = new Set(receipts.map((r) => r.group_key));
  const merged = new Set(merges.flatMap((r) => [r.source_key, r.target_key]));
  if (snapshot.direct && snapshot.tracking) {
    const linked = matchContracts(snapshot, owners);
    const groups = batches(snapshot, linked, () => true);
    for (const [group, lines] of groups) {
      if (
        snapshot.incompleteBatches?.has(group) ||
        lines.some(
          (l) => !l.owner || l.track.failed || !l.track.active || l.item.stale,
        )
      )
        continue;
      if (lines.some(l=>freightLines.has(l.batch.id))) freightGroups.add(group);
      const records = (l: Line) =>
        history.get(l.batch.id)?.filter((r) => r.group_key === group);
      const hasActions = lines.some((l) => records(l)?.length);
      if (!hasActions && !lines.some((l) => l.receiptIssue)) continue;
      const locked =
        freightGroups.has(group) ||
        signed.has(group) ||
        merged.has(group) ||
        lines.some(
          (l) =>
            l.batch.arrived ||
            l.batch.undated ||
            l.batch.mergeConflict || l.batch.expressConflict ||
            (l.batch.unresolved && l.batch.unresolved !== "pending"),
        );
      // An entirely pending ticket has no discrepancy and must never be
      // removable as a whole. Re-evaluate this even when an old action exists.
      const hasShipped = lines.some((l) => !l.receiptIssue);
      const removed = new Set<string>();
      for (const l of lines) {
        if (l.receiptIssue !== "待出库" || !hasShipped) continue;
        const id = l.batch.id;
        const basis = digest([group, evidence([l]).fingerprint]);
        bases.set(id, basis);
        const last = records(l)?.at(-1);
        if (last?.action === "remove" && last.basis === basis) removed.add(id);
      }
      const active = lines.filter((l) => !removed.has(l.batch.id));
      const waiting = active.every((l) => l.receiptIssue === "待出库");
      const checkCount = waiting
        ? 0
        : active.filter((l) => l.receiptIssue).length;
      const check: GpsBatch["check"] = {
        phase: waiting ? "待出库" : checkCount ? "待核对" : undefined,
        checkCount,
        removedCount: removed.size,
        hasActions,
        revision: hasActions
          ? digest([group, revisions.get(group)])
          : undefined,
      };
      reviews.set(group, { lines, removed, locked, waiting });
      const days = active
        .map((l) => l.batch.issueDay ?? "")
        .filter(Boolean)
        .sort();
      const modes = new Set(active.map((l) => l.batch.issueMode));
      const etas = active.map((l) =>
        estimate(l.batch.issueDay ?? null, l.batch.issueMode ?? ""),
      );
      const eta = etas.every(Boolean) ? (etas.sort().at(-1) ?? null) : null;
      for (const { batch: b } of lines) {
        if (removed.has(b.id)) {
          changes.set(b.id, null);
          continue;
        }
        const next = { ...b, check };
        if (b.missingEtaOnly && (waiting || checkCount > 0))
          next.review = false;
        if (removed.size) {
          next.day = days.at(-1) ?? null;
          next.mode = modes.size > 1 ? "多种运输方式" : (b.issueMode ?? b.mode);
          next.eta = eta;
          if (eta && b.missingEtaOnly) {
            next.review = false;
            next.missingEtaOnly = false;
          }
        }
        changes.set(b.id, next);
      }
    }
  }
  const scoped = changes.size
    ? {
        ...snapshot,
        orders: snapshot.orders.map((t) => projectTrack(t, changes)),
      }
    : snapshot;
  const projected = projectMerges(scoped, owners, receipts, merges);
  if (freight.length) for (const t of projected.snapshot.orders) for (const item of t.items)
    for (const b of item.batches) if (freightLines.has(b.id)) freightGroups.add(b.group);
  return {
    ...projected,
    freight,
    freightGroups,
    decisions,
    merges,
    signedLines: new Map(receipts.flatMap((r) => (r.line_ids ?? []).map((id) => [id, r] as const))),
    reviews,
    bases,
    history,
  };
}

export function reviewLine({ batch: b, item, track, receiptIssue, explanation }: Line): ReviewLine {
  return {
    id: b.id, contract: track.contract, style: track.style,
    name: item.name, color: item.color, spec: item.spec,
    qty: b.qty, unit: b.shipmentUnit || item.unit, out: b.outQuantity ?? null,
    outUnit: item.unit, issue: b.issue, dispatch: b.dispatch, ledgerQty: b.ledgerQty, unitWarning: b.unitWarning,
    explanation, reason: receiptIssue || "已出库", removed: false, history: [],
  };
}

export function shipmentReview(
  view: ReturnType<typeof shipmentView>,
  group: string,
  editor?: string,
): ShipmentReview | undefined {
  const state = view.reviews.get(group);
  if (!state) return;
  const { capturedAt } = view.snapshot;
  const readonlyReason = !editor
    ? "仅可查看，无进度编辑权限"
    : state.locked
      ? "已登记、已归并或归属待核，不能更改本票范围"
      : state.waiting
        ? "整票待出库，等待同步"
        : !freshCapture(view.snapshot)
          ? "快照已过期，等待同步后再处理"
          : undefined;
  const editable = !readonlyReason;
  const lines: ReviewLine[] = [];
  const revisions: string[] = [];
  for (const l of state.lines) {
    const { batch: b } = l;
    const events =
      view.history.get(b.id)?.filter((r) => r.group_key === group) ?? [];
    if (!l.receiptIssue && !events.length) continue;
    const removed = state.removed.has(b.id);
    revisions.push(...events.map((e) => e.id));
    lines.push({
      ...reviewLine(l),
      reason: removed ? "已移出本票" : l.receiptIssue || "已出库",
      removed,
      action:
        editable && view.bases.has(b.id)
          ? removed
            ? "restore"
            : "remove"
          : undefined,
      history: events.map((e) => ({ action: e.action, at: e.created_at })),
    });
  }
  return {
    group,
    capturedAt,
    readonlyReason,
    total: state.lines.length - state.removed.size,
    lines,
    signature: editable
      ? digest([
          editor,
          capturedAt,
          group,
          evidence(state.lines).fingerprint,
          revisions,
          lines,
        ])
      : undefined,
  };
}
