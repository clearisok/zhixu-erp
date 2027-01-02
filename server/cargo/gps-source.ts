import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";

// Allowlist the fields at the file boundary. In particular, the source's login
// data, comments, prices, audit identities and private group memberships are
// neither imported nor accepted as lookups.
type Raw = Record<string, unknown>;
function check(test: unknown): asserts test {
  if (!test) throw Error("invalid_cargo_snapshot");
}
function record(v: unknown): Raw {
  check(v && typeof v === "object" && !Array.isArray(v));
  return v as Raw;
}
function array(v: unknown): unknown[] {
  check(Array.isArray(v));
  return v;
}
function text(v: unknown, required = false) {
  check(
    typeof v === "string" &&
      v.length <= 4096 &&
      (!required || v.trim().length > 0),
  );
  return v;
}
function flag(v: unknown) {
  check(typeof v === "boolean");
  return v;
}
function qty(v: unknown) {
  check(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e12);
  return v;
}
function optionalQty(v: unknown) {
  return v === null ? null : qty(v);
}
function day(v: unknown) {
  const d = text(v);
  check(
    /^\d{4}-\d{2}-\d{2}$/u.test(d) &&
      Number.isFinite(Date.parse(d)) &&
      new Date(d).toISOString().startsWith(d + "T"),
  );
  return d;
}
function when(v: unknown) {
  const value = text(v, true);
  day(value.slice(0, 10));
  check(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(
      value,
    ) && Number.isFinite(Date.parse(value)),
  );
  return value;
}
function optionalDay(v: unknown) {
  return v === null ? null : day(v);
}
function key(v: unknown) {
  const s = text(v);
  check(/^[0-9a-f]{32}$/u.test(s));
  return s;
}
function unique() {
  const ids = new Set<string>();
  return (v: unknown) => {
    const id = key(v);
    check(!ids.has(id));
    ids.add(id);
    return id;
  };
}
type InvoiceEvidence = {
  // Derived only for direct allocations. No approval field is a dispatch event.
  outbound?: "shipped" | "waiting" | "conflict";
  outQuantity?: number | null;
  issueProof?: string;
  ledgerIssue?: string;
  ledgerQty?: number;
  shipmentUnit?: string;
  unitWarning?: string;
  check?: {
    phase?: "待核对" | "待出库";
    checkCount: number;
    removedCount: number;
    hasActions: boolean;
    revision?: string;
  };
  missingEtaOnly?: boolean;
  originals?: string[];
  arrivalSource?: "eta" | "recorded" | "manual";
  issueDay?: string | null;
  issueMode?: string;
  unresolved?: "undeclared-express" | "pending" | "ambiguous";
  expressByDay?: boolean;
  independentWaybill?: string;
  freightParts?: import("./freight-events.js").FreightPart[];
  freightHeld?: boolean;
  priorReceiptConflict?: boolean;
  expressConflict?: boolean;
  mergedFrom?: string;
  mergeConflict?: boolean;
};
export function decodeGps(input: unknown) {
  const src = record(input);
  check(src.format === "weaveops-cargo-v1" && src.version === "2.3.0");
  const trackKey = unique(),
    itemKey = unique(),
    batchKey = unique(),
    planKey = unique();
  const date = day(src.day),
    start = day(src.start),
    capturedAt = when(src.capturedAt);
  const settings = record(src.rules);
  const rules = {
    default: qty(settings.default),
    面料: qty(settings.面料),
    里料: qty(settings.里料),
    拉链: qty(settings.拉链),
    纽扣: qty(settings.纽扣),
    唛标: qty(settings.唛标),
    包装: qty(settings.包装),
  };
  check(Object.values(rules).every((n) => Number.isInteger(n) && n <= 365));
  const stamps = new Map<string, string>();
  function batch(raw: unknown) {
    const b = record(raw);
    const d = optionalDay(b.day),
      mode = text(b.mode),
      group = key(b.group),
      arrived = optionalDay(b.arrived);
    const review = flag(b.review),
      undated = flag(b.undated);
    const stamp = JSON.stringify([d, mode]);
    check(!stamps.has(group) || stamps.get(group) === stamp);
    stamps.set(group, stamp);
    check(Number(review) + Number(undated) + Number(Boolean(arrived)) <= 1);
    check(!arrived || (arrived <= date && (!d || d <= arrived)));
    return {
      ...({} as InvoiceEvidence),
      id: batchKey(b.id),
      group,
      day: d,
      mode,
      invoice: text(b.invoice),
      dispatch: text(b.dispatch),
      issue: text(b.issue),
      shipDay: optionalDay(b.shipDay),
      qty: qty(b.qty),
      eta: optionalDay(b.eta),
      priorEta: optionalDay(b.priorEta),
      arrived,
      undated,
      review,
    };
  }
  function item(raw: unknown) {
    const d = record(raw);
    const batches = array(d.batches).map(batch);
    const shipment = qty(d.shipment);
    check(
      Math.abs(batches.reduce((total, b) => total + b.qty, 0) - shipment) <=
        0.000001,
    );
    const review = flag(d.review),
      accepted = optionalQty(d.accepted);
    check(review || accepted === null);
    return {
      id: itemKey(d.id),
      name: text(d.name),
      kind: text(d.kind),
      color: text(d.color),
      spec: text(d.spec),
      supplier: text(d.supplier),
      supply: text(d.supply),
      unit: text(d.unit),
      need: optionalQty(d.need),
      purchase: optionalQty(d.purchase),
      inbound: optionalQty(d.inbound),
      extra: optionalQty(d.extra),
      outbound: optionalQty(d.outbound),
      shipment,
      excluded: flag(d.excluded),
      blocked: flag(d.blocked),
      stale: flag(d.stale),
      unitConflict: flag(d.unitConflict),
      review,
      accepted,
      mergeMember: flag(d.mergeMember),
      batches,
    };
  }
  const byContract = new Map<string, string>(),
    bySource = new Map<string, string>();
  const orders = array(src.orders).map((value) => {
    const o = record(value);
    const contract = text(o.contract, true),
      sourceId = text(o.sourceId, true);
    check(!byContract.has(contract) || byContract.get(contract) === sourceId);
    check(!bySource.has(sourceId) || bySource.get(sourceId) === contract);
    byContract.set(contract, sourceId);
    bySource.set(sourceId, contract);
    const items = array(o.items).map(item);
    const plans = array(o.plans).map((value) => {
      const p = record(value);
      const exceptions = array(p.exceptions).map(key);
      const first = day(p.start),
        last = optionalDay(p.end);
      check(!last || first <= last);
      check(new Set(exceptions).size === exceptions.length);
      check(exceptions.every((id) => items.some((d) => d.id === id)));
      return {
        id: planKey(p.id),
        start: first,
        end: last,
        pack: optionalDay(p.pack),
        factory: text(p.factory),
        line: text(p.line),
        qty: optionalQty(p.qty),
        exceptions,
      };
    });
    return {
      contract,
      sourceId,
      track: trackKey(o.track),
      style: text(o.style),
      checkedAt: o.checkedAt === null ? null : when(o.checkedAt),
      failed: flag(o.failed),
      active: flag(o.active),
      items,
      plans,
    };
  });
  const phaseCounts = record(src.phaseCounts);
  check(
    orders.length > 0 &&
      Object.values(phaseCounts).reduce<number>((n, v) => n + qty(v), 0) ===
        stamps.size,
  );
  return { capturedAt, day: date, start, rules, orders, phaseCounts };
}
export type GpsSnapshot = ReturnType<typeof decodeGps> & { direct?: boolean; tracking?: boolean; incompleteBatches?: Set<string>; arrivalProofs?: ReadonlyMap<string, string> };
export type GpsTrack = GpsSnapshot["orders"][number];
export type GpsItem = GpsTrack["items"][number];
export type GpsBatch = GpsItem["batches"][number];

export async function loadGpsSnapshot(root: string, expected: string) {
  const file = join(root, "cargo.json");
  const info = await lstat(file);
  check(
    info.isFile() &&
      (info.mode & 0o077) === 0 &&
      info.uid === process.getuid?.() &&
      info.size <= 128 * 1024 * 1024,
  );
  const data = await readFile(file);
  check(createHash("sha256").update(data).digest("hex") === expected);
  return decodeGps(JSON.parse(data.toString("utf8")));
}
