import { materialProgress } from "./material-progress.js";
import type { GpsBatch, GpsItem, GpsSnapshot, GpsTrack } from "./gps-source.js";
import { sentShipment } from "./tracking-values.js";
import { scheduleFor } from "./gps-schedule.js";
import type { TransitCalendar } from "./transit-times.js";

export type ContractLink = { id: string; contract: string; sourceId: string };
type Linked = {
  id: string;
  contract: string;
  tracks: GpsTrack[];
  orderTerms?: string;
  styleNumbers?: string[];
};
type Entry = { order: Linked; track: GpsTrack; item: GpsItem; batch: GpsBatch };

export function matchContracts(
  snapshot: GpsSnapshot,
  rows: ContractLink[],
): Linked[] {
  // Only the complete pair can identify current ownership. Multiple tracker
  // records may legitimately share the pair, even for the same style.
  const owners = new Map<string, GpsTrack[]>();
  const seen = new Set<string>(),
    conflicts = new Set<string>();
  for (const row of rows) {
    for (const key of [
      "owner:" + row.id,
      "contract:" + row.contract,
      "id:" + row.sourceId,
    ]) {
      if (seen.has(key)) conflicts.add(key);
      seen.add(key);
    }
  }
  for (const o of snapshot.orders) {
    const tracks = owners.get(o.contract) ?? [];
    tracks.push(o);
    owners.set(o.contract, tracks);
  }
  const linked: Linked[] = [];
  for (const r of rows) {
    const tracks = owners.get(r.contract);
    if (
      !tracks?.length ||
      tracks.some((o) => o.sourceId !== r.sourceId) ||
      conflicts.has("owner:" + r.id) ||
      conflicts.has("contract:" + r.contract) ||
      conflicts.has("id:" + r.sourceId)
    )
      continue;
    linked.push({ id: r.id, contract: r.contract, tracks });
  }
  return linked;
}

export const confirmed = (b: GpsBatch) =>
  !b.review && Boolean(b.arrived || b.undated);
function min(values: string[]) {
  return values.length ? values.reduce((a, b) => (a < b ? a : b)) : null;
}

// Matches Cargo-GPS 2.3 insights.phase. Evaluate on the snapshot business day.
// A subset of a shared shipment has its own totals, invoices and phase.
export function batchPhase(lines: GpsBatch[], start: string, date: string) {
  if (!lines.length) throw Error("empty_shipment");
  if (lines.some(b => b.mergeConflict || b.expressConflict)) return "待复核";
  if (lines[0].check?.phase) return lines[0].check.phase;
  if (lines[0].unresolved === "undeclared-express") return "未报关快递";
  if (lines[0].unresolved === "pending") return "暂未报关";
  if (lines.some((b) => b.review)) return "待复核";
  const pending = lines.filter((b) => !confirmed(b));
  if (!pending.length) return "全部到厂";
  const day = lines[0].day;
  if (!day) return "待复核";
  if (day > date) return "预约出运";
  if (pending.length < lines.length) return "部分到厂";
  const dates = pending.flatMap((b) => (b.eta ? [b.eta] : []));
  const active = pending.some(
    (b) => (b.shipDay || "") >= start || (b.priorEta || "") >= start,
  );
  if (dates.length !== pending.length) {
    const old = Date.parse(day) < Date.parse(start) - 14 * 86_400_000;
    return !active && old && !dates.length ? "历史未核实" : "待补时效";
  }
  if (!active && day < start && dates.every((d) => d < start))
    return "历史未核实";
  const first = min(dates)!;
  if (first < date) return "逾期待核实";
  return first === date ? "今日预计" : "在途";
}
function allocationTotals(lines: GpsBatch[]) {
  return {
    lines: lines.length,
    ...(lines.some((b) => b.freightParts)
      ? {
          factoryLines: lines.filter(
            (b) =>
              b.freightParts?.length &&
              b.freightParts.reduce((sum, p) => sum + p.amount, 0).toFixed(8) === b.qty.toFixed(8),
          ).length,
        }
      : {}),
    confirmed: lines.filter(confirmed).length,
    undated: lines.filter((l) => l.undated && !l.review).length,
    reviewLines: lines.filter((l) => l.review).length,
  };
}
const distinct = (values: string[]) =>
  [...new Set(values.filter(Boolean))].sort();
function materialPreview(entries: Entry[]) {
  // Summarize only these matched allocations. Fetch quantities on demand.
  const names = distinct(entries.map(({ item }) => item.name.trim()));
  return { names: names.slice(0, 2), count: names.length };
}
function summary(entries: Entry[], s: GpsSnapshot) {
  const b = entries.map((e) => e.batch);
  const check = b.find(l => l.check)?.check;
  const partial = b.filter(
    (l) =>
      l.freightParts?.length &&
      l.freightParts.reduce((n, p) => n + p.amount, 0).toFixed(8) !== l.qty.toFixed(8),
  );
  const unit = b[0].shipmentUnit;
  const factoryProgress = partial.length
    ? {
        partial: partial.length,
        ...(unit && b.every((l) => l.shipmentUnit === unit && !l.unitWarning && !l.freightHeld)
          ? {
              unit,
              received: b.reduce(
                (n, l) => n + (l.freightParts?.reduce((total, p) => total + p.amount, 0) ?? 0),
                0,
              ),
              total: b.reduce((n, l) => n + l.qty, 0),
            }
          : {}),
      }
    : undefined;
  const dates = distinct(b.flatMap((x) => (x.eta ? [x.eta] : [])));
  const arrivals = distinct(
    b.flatMap((x) => (x.arrived && !x.review ? [x.arrived] : [])),
  );
  return {
    id: b[0].group,
    factoryProgress,
    day: b[0].day,
    mode: b[0].mode,
    orderIds: distinct(entries.map((e) => e.order.id)),
    invoices: distinct(b.flatMap((x) => x.invoice.split(" / "))),
    ...(s.direct
      ? {
          materialPreview: materialPreview(entries),
          checkCount: check?.checkCount ?? 0,
          removedCount: check?.removedCount ?? 0,
          hasActions: check?.hasActions ?? false,
          unitWarnings: b.filter(l => l.unitWarning).length,
          mergedIssues: distinct(b.filter(x=>x.mergedFrom).map(x=>x.issue)),
          mergeConflict: b.some(x=>x.mergeConflict),
          originals: distinct(b.flatMap((x) => x.originals ?? [])),
          arrivalSource: b[0].arrivalSource,
          unresolved: b[0].unresolved,
          expressByDay: b[0].expressByDay,
          independentWaybill: b[0].independentWaybill,
          expressConflict: b.some(x => x.expressConflict),
          unassignedIssue: b[0].unresolved || (b[0].mergeConflict && !b[0].invoice) ? b[0].issue : undefined,
        }
      : {}),
    unmatched: b.filter((x) => !x.invoice && !x.independentWaybill).length,
    ...allocationTotals(b),
    phase: batchPhase(b, s.start, s.day),
    eta: dates,
    arrivals,
  };
}
export type GpsShipmentSummary = ReturnType<typeof summary>;
function grouped(orders: Linked[], s: GpsSnapshot) {
  const groups = new Map<string, Entry[]>();
  for (const order of orders)
    for (const track of order.tracks)
      for (const item of track.items)
        for (const batch of item.batches) {
          const g = groups.get(batch.group) ?? [];
          g.push({ order, track, item, batch });
          groups.set(batch.group, g);
        }
  const shipments = [...groups.values()]
    .map((values) => summary(values, s))
    .sort(
      (a, b) =>
        (b.day ?? "").localeCompare(a.day ?? "") || a.id.localeCompare(b.id),
    );
  return { shipments };
}

export function verifyGpsPhases(s: GpsSnapshot) {
  const counts = new Map<string, number>();
  const source = s.orders.map((t) => ({
    id: t.track,
    contract: t.contract,
    tracks: [t],
  }));
  for (const { phase } of grouped(source, s).shipments)
    counts.set(phase, (counts.get(phase) ?? 0) + 1);
  if (
    Object.keys(s.phaseCounts).length !== counts.size ||
    [...counts].some(([name, count]) => s.phaseCounts[name] !== count)
  )
    throw Error("cargo_phase_mismatch");
  return s;
}
function sourceIssue(t: GpsTrack, d: GpsItem) {
  return (
    t.failed ||
    !t.active ||
    d.blocked ||
    d.stale ||
    d.unitConflict ||
    !d.unit ||
    d.need === null ||
    (d.review && d.accepted === null) ||
    d.batches.some((b) => b.review)
  );
}
// Demand and purchase are different denominators. The legacy 99% self-buy
// indicator is not a shortage against demand. Only return it as a follow-up
// when valid demand has not already been met by either receipts or dispatch.
function progress(d: GpsItem, day: string) {
  const valid =
    !!d.unit &&
    !d.blocked &&
    !d.unitConflict &&
    !d.stale &&
    !d.excluded &&
    d.need !== null &&
    d.need > 0;
  const sent = d.batches.reduce(
    (n, b) => n + (sentShipment(b, day) && !b.unitWarning ? b.qty : 0),
    0,
  );
  return materialProgress({
    valid,
    sent,
    need: d.need,
    supply: d.supply,
    purchase: d.purchase,
    inbound: d.inbound,
  });
}
function orderSummary(
  o: Linked,
  s: GpsSnapshot,
  shipments: GpsShipmentSummary[],
) {
  const all = o.tracks.flatMap((t) => t.items);
  const active = all.filter((d) => !d.excluded);
  const stamped = o.tracks.map((t) => t.checkedAt);
  return {
    id: o.id,
    contract: o.contract,
    styles: distinct(o.tracks.map((t) => t.style)),
    tracks: o.tracks.length,
    checkedAt: stamped.some((v) => v === null)
      ? null
      : min(stamped as string[]),
    failed: o.tracks.some((t) => t.failed || !t.active),
    items: all.length,
    excluded: all.length - active.length,
    self: active.filter((d) => d.supply === "自购").length,
    chase: o.tracks.reduce(
      (n, t) =>
        n +
        t.items.filter((d) => !sourceIssue(t, d) && progress(d, s.day).chase)
          .length,
      0,
    ),
    needsCheck: o.tracks.reduce(
      (n, t) =>
        n + t.items.filter((d) => !d.excluded && sourceIssue(t, d)).length,
      0,
    ),
    shipped: active.filter((d) =>
      d.batches.some((b) => sentShipment(b, s.day) && b.qty > 0),
    ).length,
    batches: shipments.length,
    late: shipments.filter((g) => g.phase === "逾期待核实").length,
    ...allocationTotals(all.flatMap((d) => d.batches)),
  };
}
function metadata(s: GpsSnapshot) {
  return {
    capturedAt: s.capturedAt,
    day: s.day,
    ...(s.direct
      ? {
          direct: true,
          delayed: Date.now() - Date.parse(s.capturedAt) > 3600000,
        }
      : {}),
  };
}
export function gpsOverview(s: GpsSnapshot, orders: Linked[], arrivals?: import("./batch-arrivals.js").ArrivalOptions, calendar?: TransitCalendar, decisions?: import("./shipment-decisions.js").DecisionIndex, freight?: import("./freight-events.js").FreightIndex) {
  return {
    ...metadata(s),
    ...(freight ? { freight } : {}),
    ...(arrivals ? { arrivals } : {}),
    ...(decisions ? { decisions } : {}),
    ...(calendar ? { calendar } : {}),
    orders: orders.map((o) => orderSummary(o, s, grouped([o], s).shipments)),
    shipments: grouped(orders, s).shipments,
  };
}
export type GpsOverview = ReturnType<typeof gpsOverview>;
export type GpsOrderSummary = GpsOverview["orders"][number];

function material(order: Linked, t: GpsTrack, d: GpsItem, day: string) {
  const { batches, ...fields } = d;
  const status = progress(d, day);
  const needsCheck = sourceIssue(t, d);
  return {
    ...fields,
    ...status,
    chase: !needsCheck && status.chase,
    orderId: order.id,
    contract: order.contract,
    style: t.style,
    track: t.track,
    checkedAt: t.checkedAt,
    failed: t.failed || !t.active,
    needsCheck,
    ...allocationTotals(batches),
  };
}
export type GpsMaterial = ReturnType<typeof material>;
function line({ order, track, item, batch }: Entry) {
  return {
    orderId: order.id,
    contract: order.contract,
    style: track.style,
    name: item.name,
    color: item.color,
    spec: item.spec,
    unit: item.unit,
    supplier: item.supplier,
    materialId: item.id,
    failed: track.failed || !track.active || item.stale,
    batch,
  };
}
export function gpsShipment(s: GpsSnapshot, orders: Linked[], id: string, scope?: import("./freight-events.js").FreightScope) {
  const entries = groupedEntries(orders, id);
  return entries.length
    ? {
        ...metadata(s),
        shipment: summary(entries, s),
        freightVersion: scope?.option.version,
        lines: entries.map(e => ({...line(e),receiving:scope?.lines.get(e.batch.id)})),
      }
    : null;
}
function groupedEntries(orders: Linked[], id: string) {
  const entries: Entry[] = [];
  for (const order of orders)
    for (const track of order.tracks)
      for (const item of track.items)
        for (const batch of item.batches)
          if (batch.group === id) entries.push({ order, track, item, batch });
  return entries;
}
export type GpsShipment = NonNullable<ReturnType<typeof gpsShipment>>;
export function gpsDetail(s: GpsSnapshot, order: Linked, canSchedule: boolean) {
  const { shipments } = grouped([order], s);
  return {
    ...metadata(s),
    order: orderSummary(order, s, shipments),
    shipments,
    items: order.tracks.flatMap((t) =>
      t.items.map((d) => ({
        ...material(order, t, d, s.day),
        batches: d.batches,
      })),
    ),
    schedule: canSchedule
      ? {
          rules: s.rules,
          plans: scheduleFor(s, order.tracks),
        }
      : null,
  };
}
export type GpsDetail = ReturnType<typeof gpsDetail>;
export function gpsSchedule(s: GpsSnapshot, orders: Linked[]) {
  const plans = orders
    .flatMap((o) =>
      scheduleFor(s, o.tracks).map((plan) => ({
        orderId: o.id,
        contract: o.contract,
        style: plan.style,
        id: plan.id,
        factory: plan.factory,
        line: plan.line,
        qty: plan.qty,
        start: plan.start,
        end: plan.end,
        pack: plan.pack,
        split: plan.split,
        risk: plan.risk,
        rank: plan.rank,
        issues: plan.issues,
        total: plan.total,
        deadline: plan.deadline,
        estimate: plan.estimate,
      })),
    )
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  return { ...metadata(s), plans };
}
export type GpsSchedule = ReturnType<typeof gpsSchedule>;
export const gpsFilters = [
  "all",
  "self",
  "chase",
  "follow",
  "check",
  "transit",
  "undated",
  "not-shipped",
  "missing-unit",
  "excluded",
] as const;
export type GpsFilter = (typeof gpsFilters)[number];
type DocumentHit = {
  allocationId: string;
  kind: "invoice" | "dispatch" | "issue";
  value: string;
};

// Annotate the authorised page only. A document is not a material row and
// must not change the existing material counts, offsets or contract index.
function documentHits(d: GpsItem, parts: string[]) {
  const hits: DocumentHit[] = [];
  for (const batch of d.batches) {
    for (const kind of ["invoice", "dispatch", "issue"] as const) {
      for (const value of new Set([
        ...(batch[kind] || "").split(" / "),
        ...(kind === "invoice" ? (batch.originals ?? []) : []),
      ])) {
        const field = value.normalize("NFKC").toLowerCase();
        if (parts.some((term) => field.includes(term)))
          hits.push({ allocationId: batch.id, kind, value });
      }
    }
  }
  return hits;
}

export function gpsMaterials(
  s: GpsSnapshot,
  orders: Linked[],
  filter: GpsFilter,
  q: string,
  offset: number,
  limit: number,
  tracking = false,
) {
  const parts = q
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  const counts = { all: 0, chase: 0, follow: 0, transit: 0, check: 0 };
  const rows: (GpsMaterial & { matches?: DocumentHit[] })[] = [];
  const orderIds = new Set<string>();
  const candidates: {
    order: Linked;
    track: GpsTrack;
    item: GpsItem;
    rank: number;
  }[] = [];
  const groupRank = new Map<string, number>();
  for (const o of orders)
    for (const t of o.tracks)
      for (const d of t.items) {
        if (parts.length) {
          const fields = [
            o.contract,
            t.style,
            d.name,
            d.spec,
            d.supplier,
            d.supply,
            d.color,
            d.unit,
            ...d.batches.map((b) =>
              [b.invoice, ...(b.originals ?? []), b.dispatch, b.issue].join(
                " ",
              ),
            ),
          ]
            .join(" ")
            .normalize("NFKC")
            .toLowerCase();
          if (!parts.every((p) => fields.includes(p))) continue;
        }
        const value = progress(d, s.day);
        const check = !d.excluded && sourceIssue(t, d);
        const chase = !check && value.chase;
        const follow =
          !check &&
          !chase &&
          d.supply === "自购" &&
          !value.stocked &&
          !value.dispatched &&
          value.demandGap !== null &&
          value.demandGap > 0;
        const transit = d.batches.some(
          (b) =>
            !confirmed(b) && !b.review && b.qty > 0 && sentShipment(b, s.day),
        );
        counts.all++;
        if (check) counts.check++;
        if (chase) counts.chase++;
        if (follow) counts.follow++;
        if (transit) counts.transit++;
        if (filter === "self" && (d.supply !== "自购" || d.excluded)) continue;
        if (filter === "chase" && !chase) continue;
        if (filter === "follow" && !follow) continue;
        if (filter === "check" && !check) continue;
        if (filter === "transit" && !transit) continue;
        if (filter === "missing-unit" && d.unit && !d.unitConflict) continue;
        if (filter === "excluded" && !d.excluded) continue;
        if (
          filter === "undated" &&
          !d.batches.some((b) => b.undated && !b.review)
        )
          continue;
        if (
          filter === "not-shipped" &&
          (d.excluded ||
            d.batches.some((b) => sentShipment(b, s.day) && b.qty > 0))
        )
          continue;
        // Search needs the full set of matching contracts, including later pages.
        if (parts.length) orderIds.add(o.id);
        const rank = chase ? 0 : follow ? 1 : check ? 2 : transit ? 3 : 4;
        groupRank.set(o.id, Math.min(groupRank.get(o.id) ?? 4, rank));
        candidates.push({ order: o, track: t, item: d, rank });
      }
  if (tracking)
    candidates.sort(
      (a, b) =>
        groupRank.get(a.order.id)! - groupRank.get(b.order.id)! ||
        a.order.contract.localeCompare(b.order.contract) ||
        a.track.style.localeCompare(b.track.style) ||
        a.rank - b.rank,
    );
  for (const { order, track, item } of candidates.slice(
    offset,
    offset + limit,
  )) {
    const row = material(order, track, item, s.day);
    const matches = parts.length ? documentHits(item, parts) : [];
    rows.push(matches.length ? { ...row, matches } : row);
  }
  return {
    ...metadata(s),
    rows,
    total: candidates.length,
    offset,
    limit,
    orderIds: [...orderIds],
    ...(tracking ? { counts } : {}),
  };
}
export type GpsMaterials = ReturnType<typeof gpsMaterials>;
