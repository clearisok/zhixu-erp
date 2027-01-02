import type { PoolClient } from "pg";
import { historicalEtaCutoff } from "./direct-freight.js";
import { digest } from "./demand-exceptions.js";
import type { GpsBatch, GpsTrack } from "./gps-source.js";
import type { shipmentView } from "./shipment-review.js";
import {
  batches,
  evidence,
  freshCapture,
  today,
  type Line,
  type Linked,
} from "./shipment-scope.js";
import { materialsByTrack } from "./tracking-index.js";
import { allocationId, round } from "./tracking-values.js";

export type FreightMember = {
  line: string;
  amount: number;
  verified: boolean;
  proof?: string;
};
export type FreightEvent = {
  id: string;
  operation_id: string;
  group_key: string;
  kind: "port" | "factory";
  happened: string;
  fingerprint: string;
  members: FreightMember[];
};

export async function readFreight(c: PoolClient) {
  return (
    await c.query<FreightEvent>(
      "SELECT id::text,operation_id,group_key,kind,happened::text,fingerprint,members FROM cargo_freight_events ORDER BY id",
    )
  ).rows;
}

export type FreightOption = {
  version: string;
  signature?: string;
  today: string;
  earliest: string;
  historical: boolean;
  port?: string;
  voyage?: string;
  canPort: boolean;
  batchPort: boolean;
  reason?: string;
  last?: string;
  complete: number;
  pending: number;
  held: number;
  available: number;
};
export type FreightIndex = Record<string, FreightOption>;
export type FreightPart = { day: string; amount: number; verified: boolean };
export type FreightScope = {
  option: FreightOption;
  lines: Map<
    string,
    { remaining: number; issue: string; available: boolean; departed: string }
  >;
  fingerprint: string;
  proofs: Map<string, string>;
};
type View = ReturnType<typeof shipmentView>;

// A missing document must not prevent observing the truck, but the observation
// alone must never become stock. Freeze that distinction on each event.
function quantityIssue(l: Line) {
  const b = l.batch;
  if (b.unresolved || (!b.invoice && !b.independentWaybill))
    return "待匹配原单";
  if (l.receiptIssue) return l.explanation || l.receiptIssue;
  if (b.review && !b.missingEtaOnly) return "批次待复核";
  if (
    !b.issueDay ||
    !b.issue ||
    b.outbound !== "shipped" ||
    b.outQuantity !== b.qty
  )
    return "出库数量待核";
  if (
    l.item.excluded ||
    !l.compatibleUnit ||
    !l.item.unit ||
    !b.shipmentUnit ||
    l.item.unit !== b.shipmentUnit
  )
    return "物料或单位待核";
  return "";
}

// Calculate from the *whole* effective ticket, never the filtered order.
// Only prepare hashes for the overview, a requested ticket or stored events.
export function freightScopes(
  view: View,
  linked: Linked,
  editor?: string,
  request?: ReadonlySet<string>,
) {
  const s = view.snapshot;
  const index: FreightIndex = {};
  const scopes = new Map<string, FreightScope>();
  const changes = new Map<string, GpsBatch>();
  if (!s.direct || !s.tracking) return { index, scopes, changes };
  const byGroup = new Map<string, FreightEvent[]>();
  const groupsByLine = new Map<string, string>();
  for (const e of view.freight) {
    const group = byGroup.get(e.group_key) ?? [];
    group.push(e);
    byGroup.set(e.group_key, group);
    for (const m of e.members) groupsByLine.set(m.line, e.group_key);
  }
  const old = new Set(view.receipts.map((r) => r.group_key));
  const day = today();
  for (const [key, lines] of batches(
    s,
    linked,
    (k) => !request || request.has(k) || view.freightGroups.has(k),
  )) {
    const has = byGroup.get(key) ?? [];
    const port = has.find((e) => e.kind === "port");
    const delivered = has.filter((e) => e.kind === "factory");
    const first = lines[0].batch;
    const sourceSigned = lines.some(
      (l) =>
        l.batch.undated || (l.batch.arrived && l.batch.arrivalSource !== "eta"),
    );
    const signed =
      old.has(key) || lines.some((l) => view.signedLines.has(l.batch.id));
    if (
      !has.length &&
      !view.freightGroups.has(key) &&
      (old.has(key) || sourceSigned)
    )
      continue;
    const earliest =
      lines
        .filter(
          (l) =>
            l.batch.outbound !== "waiting" &&
            l.batch.issueDay &&
            l.batch.issueDay <= day &&
            l.batch.issueDay <= s.day,
        )
        .map((l) => l.batch.issueDay || "")
        .sort()
        .at(-1) || "";
    const historical =
      first.arrivalSource === "eta" ||
      (!!first.eta && first.eta < historicalEtaCutoff && first.eta <= s.day) ||
      (!!earliest &&
        earliest < s.start &&
        lines.every(
          (l) =>
            (l.batch.shipDay || "") < s.start &&
            (l.batch.priorEta || "") < s.start &&
            (l.batch.eta
              ? l.batch.eta < s.start
              : Date.parse(earliest) < Date.parse(s.start) - 14 * 86400000),
        ));
    const unavailable =
      s.incompleteBatches?.has(key) ||
      lines.some(
        (l) => !l.owner || l.track.failed || !l.track.active || l.item.stale,
      );
    if (unavailable || !lines.some((l) => l.owner)) continue;
    // An unchanged membership can outlive a missing warehouse document.
    // A change to the evidence for one allocation must not certify it or
    // invalidate other allocations. Only the scope controls the ticket lock.
    const { members } = evidence(lines);
    const proofs = new Map(members.map((m) => [m.line, digest(m)]));
    const fingerprint = digest([
      first.independentWaybill,
      members.map((m) => ({
        ...m,
        // The allocation and owner are fixed. A pending sibling may acquire
        // a warehouse number and day later. Revalidate evidence per receipt.
        issue: undefined,
        day: undefined,
        identity: {
          ...m.identity,
          warehouse: undefined,
          shipmentUnit: undefined,
        },
      })),
    ]);
    const moved =
      has.some((e) => e.fingerprint !== fingerprint) ||
      lines.some((l) => {
        const original = groupsByLine.get(l.batch.id);
        return original && original !== key;
      });
    const conflict =
      moved ||
      sourceSigned ||
      (!!port && earliest > port.happened) ||
      lines.some((l) => l.batch.priorReceiptConflict) ||
      signed ||
      lines.some((l) => l.batch.expressConflict || l.batch.mergeConflict);
    const matches = new Map<string, FreightPart[]>();
    if (!conflict)
      for (const e of delivered)
        for (const m of e.members) {
          const parts = matches.get(m.line) ?? [];
          parts.push({
            day: e.happened,
            amount: m.amount,
            verified: m.verified && m.proof === proofs.get(m.line),
          });
          matches.set(m.line, parts);
        }
    const state: FreightScope["lines"] = new Map();
    let complete = 0,
      pending = 0,
      held = 0,
      available = 0;
    let last: string | undefined;
    for (const line of lines) {
      const b = line.batch;
      const parts = matches.get(b.id) ?? [];
      const issue =
        quantityIssue(line) ||
        (parts.some((p) => !p.verified) ? "原登记缺少有效凭据" : "");
      const received = round(parts.reduce((n, p) => n + p.amount, 0));
      const remaining = round(b.qty - received);
      const valid =
        !conflict &&
        !!b.issueDay &&
        b.issueDay <= day &&
        b.issueDay <= s.day &&
        b.outbound !== "waiting" &&
        b.qty > 0 &&
        Number.isFinite(b.qty) &&
        remaining > 0;
      if (received > 0 && remaining === 0) complete++;
      if (valid) available++;
      if (issue && valid) pending++;
      state.set(b.id, {
        remaining,
        issue,
        available: valid,
        departed: b.issueDay ?? "",
      });
      if (parts.length) {
        const dates = parts.map((p) => p.day).sort();
        const at = dates[dates.length - 1];
        if (!last || last < at) last = at;
        const unverified =
          !!issue || parts.some((p) => !p.verified) || remaining < 0;
        if (unverified) held++;
        changes.set(b.id, {
          ...b,
          freightParts: parts,
          freightHeld: unverified,
          arrived: !unverified && remaining === 0 ? at : null,
          arrivalSource: !unverified && remaining === 0 ? "manual" : undefined,
          review: unverified,
        });
      } else if (conflict && view.freightGroups.has(key)) {
        changes.set(b.id, { ...b, review: true, freightHeld: true });
      }
    }
    const reason = conflict
      ? "原登记或归属已变更，请复核"
      : !freshCapture(s)
        ? "快照已过期，刷新后再登记"
        : !earliest || earliest > day || earliest > s.day || !available
          ? complete === lines.length
            ? undefined
            : "等待实际出库"
          : !editor
            ? "仅可查看，无登记权限"
            : undefined;
    const version = digest([
      s.capturedAt,
      fingerprint,
      [...proofs],
      has.map((e) => e.id),
      first.check?.revision,
      historical,
      day,
      [...state].sort(([a], [b]) => a.localeCompare(b)),
      conflict,
    ]);
    const signature =
      editor && !reason && available
        ? digest(["freight", editor, key, version])
        : undefined;
    const canPort =
      !!signature &&
      !port &&
      !delivered.length &&
      lines.every(
        (l) =>
          l.batch.issueMode === "Sea" &&
          l.batch.outbound !== "waiting" &&
          l.batch.issueDay &&
          l.batch.issueDay <= s.day &&
          l.batch.issueDay <= day,
      );
    const option: FreightOption = {
      version,
      signature,
      today: day,
      earliest,
      historical,
      reason,
      canPort,
      batchPort: canPort && !!first.invoice && !first.unresolved,
      port: port?.happened,
      voyage: port?.operation_id,
      last,
      complete,
      pending,
      held,
      available,
    };
    index[key] = option;
    scopes.set(key, { option, lines: state, fingerprint, proofs });
  }
  return { index, scopes, changes };
}

// Apply after legacy whole receipts. Keep immutable source tracks and their
// allocation IDs intact for all other readers and for a subsequent sync.
export function projectFreightEvents(
  linked: Linked,
  changes: Map<string, GpsBatch>,
  projected?: Map<GpsTrack, GpsTrack>,
) {
  if (!changes.size) return;
  const originals = new Map(
    Array.from(projected ?? [], ([source, copy]) => [copy, source]),
  );
  for (const o of linked)
    o.tracks = o.tracks.map((track) => {
      if (!track.items.some((i) => i.batches.some((b) => changes.has(b.id))))
        return track;
      const copy = {
        ...track,
        items: track.items.map((item) => ({
          ...item,
          batches: item.batches.map((b) => changes.get(b.id) ?? b),
        })),
      };
      const ms = materialsByTrack.get(track);
      if (ms)
        materialsByTrack.set(
          copy,
          ms.map((m) => ({
            ...m,
            b: m.b.map((b) => {
              const next = changes.get(b[allocationId] ?? "");
              if (!next) return b;
              return {
                ...b,
                arr: next.arrived ?? "",
                src: next.arrivalSource ?? "",
                review: next.review,
                freightParts: next.freightHeld ? undefined : next.freightParts,
                freightHeld: next.freightHeld,
              };
            }),
          })),
        );
      projected?.set(originals.get(track) ?? track, copy);
      return copy;
    });
}
