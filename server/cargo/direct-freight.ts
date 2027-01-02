import { createHash } from "node:crypto";
import { validDateOnly } from "../ainuoke-source/sync-schedule.js";
import {
  validateDataset,
  declaredNumbers,
  type Freight,
  type Dataset,
} from "../local-edition/direct-sync.js";
import type { GpsSnapshot, GpsItem, GpsBatch, GpsTrack } from "./gps-source.js";
import { bindTracking } from "./tracking-index.js";
import { batchPhase } from "./gps-view.js";

export const historicalEtaCutoff = "2026-12-17";
export const transitDays: ReadonlyMap<string, number> = new Map([
  ["Sea", 18],
  ["Land", 10],
  ["Land quickly", 8],
  ["Express", 4],
  ["Air", 6],
]);
type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v).trim());
const id = (...parts: unknown[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
const distinct = (items: string[]) =>
  [...new Set(items.filter(Boolean))].sort();
const last = (items: string[]) => distinct(items).at(-1) ?? null;
function date(v: unknown) {
  const d = str(v).slice(0, 10);
  return validDateOnly(d) ? d : null;
}
function transportMode(value: unknown) {
  const mode = str(value);
  if (/^express$/i.test(mode)) return "Express";
  return /^air$/i.test(mode) ? "Air" : mode;
}
export function estimate(day: string | null, mode: string) {
  const n = transitDays.get(mode);
  return day && n
    ? new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
    : null;
}
function rows(d: Dataset, report: string, required: string) {
  validateDataset(d, report);
  if (required.split(" ").some((k) => !d.fields.includes(k)))
    throw Error("direct_fields");
  return d.rows.map(
    (values) =>
      Object.fromEntries(d.fields.map((k, i) => [k, values[i]])) as Row,
  );
}
export function invoiceNumber(value: string) {
  const n = value.trim();
  const end = n.indexOf("-CX");
  return end > 0 ? n.slice(0, end + 3) : n.replace(/-[AB]$/u, "").trim();
}

function allocate(bases: string[], mode: string, day: string | null) {
  if (bases.length === 1) return { invoice: bases[0] };
  if (!bases.length) {
    return {
      invoice: "",
      unresolved:
        mode === "Express"
          ? ("undeclared-express" as const)
          : ("pending" as const),
    };
  }
  if (mode === "Express") {
    if (day) return { invoice: "快递" + day, expressByDay: true };
  } else {
    const cx = bases.filter((n) => n.endsWith("-CX"));
    if (cx.length === 1) return { invoice: cx[0] };
  }
  return { invoice: "", unresolved: "ambiguous" as const };
}
function declaredGroup(allocation: ReturnType<typeof allocate>, day: string | null) {
  // A generated label must never join a real invoice with the same spelling.
  return allocation.expressByDay
    ? id("express-day", day)
    : allocation.invoice ? id("invoice", allocation.invoice) : null;
}
function pendingGroup(issue: string, dispatch: string, kind: string, mode: string) {
  return id("unresolved", issue, dispatch, kind, [], mode, null);
}
export const shipmentId = (kind: unknown, line: string) => id("shipment", kind, line);
function byId(entries: Row[], key: string) {
  const map = new Map<string, Row[]>();
  for (const r of entries) {
    if (r[key] == null) continue;
    const k = str(r[key]);
    if (!/^[1-9][0-9]*$/.test(k)) throw Error("direct_bad_id");
    const g = map.get(k) ?? [];
    g.push(r);
    map.set(k, g);
  }
  return map;
}
function quantity(v: unknown) {
  return typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12
    ? v
    : null;
}
// A report line joins several ledgers. Sum each ledger by its own source id.
function sum(entries: Row[], key: string, value: string) {
  let total = 0;
  for (const group of byId(entries, key).values()) {
    const n = quantity(group[0][value]);
    if (n === null || group.some((r) => r[value] !== n)) return null;
    total += n;
  }
  return Number(total.toFixed(8));
}
function match(r: Row) {
  return JSON.stringify([str(r.ckdh), str(r.cydh), str(r.lx)]);
}
function item(
  entries: Row[],
  track: GpsTrack,
  invoices: Map<string, Set<string>>,
  groups: Map<string, GpsBatch[]>,
  owners: Map<string, string>,
  snapshotDay: string,
  issueOwners: Map<string, GpsBatch>,
) {
  const r = entries[0],
    key = id("demand", track.sourceId, r.lx, r.id);
  const units = distinct(entries.map((v) => str(v.QtyUnit)));
  const batches: GpsBatch[] = [];
  const purchase = sum(entries, "cgmxid", "cgnum"),
    inbound = sum(entries, "rkmxid", "rknum"),
    outbound = sum(entries, "ckmxid", "OutStoreNum");
  let review = [purchase, inbound, outbound].some((v) => v === null || v < 0);
  if (
    entries.some(
      (v) =>
        v.TotalNum !== r.TotalNum ||
        v.CnName !== r.CnName ||
        v.CnColor !== r.CnColor,
    )
  )
    throw Error("direct_demand_identity");
  for (const [line, parts] of byId(entries, "cymxid")) {
    const first = parts[0],
      qty = quantity(first.CYNum);
    const lineId = shipmentId(r.lx, line);
    if (
      qty === null ||
      qty < 0 ||
      owners.has(lineId) ||
      parts.some(
        (p) =>
          p.CYNum !== qty ||
          match(p) !== match(first) ||
          transportMode(p.TransType) !== transportMode(first.TransType) ||
          date(p.ckrq) !== date(first.ckrq),
      )
    )
      throw Error("direct_shipment_identity");
    owners.set(lineId, key);
    const allocated = sum(parts, "ckmxid", "OutStoreNum");
    const issues = [...byId(parts, "ckmxid")].map(([key, rows]) =>
      [key, rows[0].OutStoreNum] as const).sort(([a], [b]) => a.localeCompare(b));
    const clean = parts.every(p => p.ckmxid == null
      ? p.OutStoreNum == null || p.OutStoreNum === 0
      : (quantity(p.OutStoreNum) ?? -1) >= 0);
    const exact = allocated !== null && qty > 0 && allocated === qty;
    const issued = date(first.ckrq);
    const waiting = clean && qty > 0 && (
      (allocated === 0 && !issued && parts.every(p => !str(p.ckrq))) ||
      (exact && issued && issued > snapshotDay)
    );
    const shipped = clean && exact && issued && issued <= snapshotDay && str(first.ckdh);
    if (!waiting && !shipped) review = true;
    const originals = distinct([...(invoices.get(match(first)) ?? [])]);
    const bases = distinct(originals.map(invoiceNumber));
    const issue = str(first.ckdh),
      dispatch = str(first.cydh);
    const day = date(first.ckrq),
      mode = transportMode(first.TransType);
    const allocation = allocate(bases, mode, day);
    const group = declaredGroup(allocation, day) ??
      id("unresolved", issue, dispatch, r.lx, bases, mode, !issue || !dispatch ? lineId : null);
    const b: GpsBatch = {
      id: lineId,
      outbound: waiting ? "waiting" : shipped ? "shipped" : "conflict",
      outQuantity: waiting ? 0 : clean ? allocated : null,
      issueProof: id("issues", issues),
      group,
      day,
      mode,
      issueDay: day,
      issueMode: mode,
      ...allocation,
      originals,
      issue,
      dispatch,
      shipDay: date(first.cyrq),
      qty,
      eta: estimate(day, mode),
      priorEta: null,
      arrived: null,
      undated: false,
      review: !allocation.invoice,
    };
    for (const [detail] of issues) {
      const ref = id("warehouse", r.lx, detail);
      const original = issueOwners.get(ref);
      if (original && original.id !== b.id) {
        original.outbound = b.outbound = "conflict";
        original.ledgerIssue = b.ledgerIssue = "出库明细重复关联多个出运分配";
      } else issueOwners.set(ref, b);
    }
    const all = groups.get(group) ?? [];
    all.push(b);
    groups.set(group, all);
    batches.push(b);
  }
  const demand = quantity(r.TotalNum);
  const result: GpsItem = {
    id: key,
    name: str(r.CnName),
    kind: str(r.lx),
    color: str(r.CnColor),
    spec: str(r.CnComposition) || str(r.ProductSpec) || str(r.GoodsNo),
    supplier: distinct(entries.map((v) => str(v.SupplierName))).join(" / "),
    supply: str(r.SupplyType),
    unit: units.length === 1 ? units[0] : "",
    need: demand !== null && demand >= 0 ? demand : null,
    purchase,
    inbound,
    extra: null,
    outbound,
    shipment: Number(batches.reduce((a, b) => a + b.qty, 0).toFixed(8)),
    excluded: false,
    blocked: review,
    stale: false,
    unitConflict: units.length > 1,
    review,
    accepted: null,
    mergeMember: false,
    batches,
  };
  return result;
}

// Only dated observations with an exact invoice and contract/document match
// can carry forward. A historical undated flag cannot sign for an entire invoice.
function previousRecords(archive: GpsSnapshot) {
  const records = new Map<string, string[]>();
  for (const track of archive.orders)
    for (const d of track.items)
      for (const b of d.batches) {
        if (!b.arrived || b.review) continue;
        const bases = distinct(b.invoice.split(" / ").map(invoiceNumber));
        if (bases.length !== 1) continue;
        const k = id(
          track.sourceId,
          track.contract,
          b.issue,
          b.dispatch,
          bases[0],
        );
        const values = records.get(k) ?? [];
        values.push(b.arrived);
        records.set(k, values);
      }
  return records;
}
export function projectFreight(f: Freight, archive: GpsSnapshot, observe?: Parameters<typeof bindTracking>[2]): GpsSnapshot {
  if (
    !Number.isFinite(Date.parse(f.at)) ||
    !Array.isArray(f.contracts) ||
    !f.contracts.length
  )
    throw Error("direct_empty");
  const day = new Date(Date.parse(f.at) + 8 * 3600_000)
    .toISOString()
    .slice(0, 10);
  const master = declaredNumbers(f.declarations);
  const invoices = new Map<string, Set<string>>();
  for (const r of rows(
    f.invoices,
    "6087119",
    "ckbillno cybillno invoiceno lx",
  )) {
    // Check the full number first. A valid sibling suffix cannot certify a typo.
    if (
      !str(r.ckbillno) ||
      !str(r.cybillno) ||
      !str(r.lx) ||
      !master.has(str(r.invoiceno)) ||
      !invoiceNumber(str(r.invoiceno))
    )
      continue;
    const k = match({ ckdh: r.ckbillno, cydh: r.cybillno, lx: r.lx });
    const list = invoices.get(k) ?? new Set<string>();
    list.add(str(r.invoiceno));
    invoices.set(k, list);
  }
  const isolated = new Set(f.isolated), unseen = new Set(isolated);
  const tracks = new Map<string, GpsTrack>(),
    sourceIds = new Set<string>();
  for (const [sourceId, contract, style] of f.contracts) {
    if (
      !contract ||
      !sourceId ||
      sourceIds.has(sourceId) ||
      tracks.has(contract)
    )
      throw Error("direct_contract_identity");
    sourceIds.add(sourceId);
    tracks.set(contract, {
      contract,
      sourceId,
      track: id("contract", sourceId, contract),
      style,
      checkedAt: isolated.has(contract) ? null : f.at,
      failed: isolated.has(contract),
      active: true,
      items: [],
      plans: archive.orders
        .filter((t) => t.sourceId === sourceId && t.contract === contract)
        .flatMap((t) => t.plans),
    });
  }
  if ([...isolated].some((bill) => !tracks.has(bill)))
    throw Error("direct_contract_identity");
  const demands = new Map<string, Row[]>();
  const covered = new Set<string>();
  const incompleteBatches = new Set<string>();
  for (const r of rows(
    f.materials,
    "6087051",
    "ExpContractNo id lx CnName QtyUnit TotalNum cgmxid cgnum rkmxid rknum ckmxid ckdh ckrq OutStoreNum cymxid cydh cyrq CYNum TransType",
  )) {
    const contract = str(r.ExpContractNo);
    unseen.delete(contract);
    if (!tracks.has(contract) || isolated.has(contract)) {
      // Out-of-catalog rows stay private but cannot silently shrink a receipt.
      if (r.cymxid != null) {
        const bases = distinct([...(invoices.get(match(r)) ?? [])].map(invoiceNumber));
        const day = date(r.ckrq);
        const group = declaredGroup(allocate(bases, transportMode(r.TransType), day), day);
        if (group) incompleteBatches.add(group);
        // Even without an invoice, a document can span catalog boundaries.
        if (str(r.ckdh) && str(r.cydh))
          incompleteBatches.add(pendingGroup(str(r.ckdh), str(r.cydh), str(r.lx), transportMode(r.TransType)));
      }
      continue;
    }
    if (isolated.size && r.cymxid != null) covered.add(match(r));
    if (!r.id || !str(r.lx)) throw Error("direct_demand_key");
    const k = id(contract, r.lx, r.id);
    const lines = demands.get(k) ?? [];
    lines.push(r);
    demands.set(k, lines);
  }
  if (!demands.size) throw Error("direct_scope_missing");
  // Unqueryable contracts have no 7051 rows. A declaration can still link
  // them to an otherwise visible invoice. Never acknowledge a partial batch.
  if (unseen.size)
    for (const [key, numbers] of invoices) {
      if (covered.has(key)) continue;
      for (const n of numbers) incompleteBatches.add(id("invoice", invoiceNumber(n)));
    }
  const groups = new Map<string, GpsBatch[]>(),
    owners = new Map<string, string>(),
    issueOwners = new Map<string, GpsBatch>(),
    prior = previousRecords(archive),
    recorded = new Map<string, string[]>();
  const origins:Parameters<typeof bindTracking>[1]=[];
  for (const entries of demands.values()) {
    const track = tracks.get(str(entries[0].ExpContractNo))!;
    const d = item(entries, track, invoices, groups, owners, day, issueOwners);
    track.items.push(d);
    origins.push({track,item:d,entries});
    for (const b of d.batches) {
      if (b.expressByDay || !b.invoice) continue;
      const evidence = prior.get(
        id(track.sourceId, track.contract, b.issue, b.dispatch, b.invoice),
      );
      if (evidence)
        recorded.set(b.group, [...(recorded.get(b.group) ?? []), ...evidence]);
    }
  }
  const phaseCounts: Record<string, number> = {};
  for (const [group, lines] of groups) {
    const issue = last(lines.map((b) => b.day ?? ""));
    const modes = distinct(lines.map((b) => b.mode));
    const eta = lines.every((b) => b.eta)
      ? last(lines.map((b) => b.eta!))
      : null;
    const departed = lines.every(b => b.outbound === "shipped");
    const auto = departed && !!eta && eta < historicalEtaCutoff && eta <= day;
    const manual = distinct(recorded.get(group) ?? []);
    const actual =
      departed && manual.length === 1 && manual[0] <= day && (!issue || manual[0] >= issue)
        ? manual[0]
        : null;
    for (const b of lines) {
      b.day = issue;
      b.mode = modes.length === 1 ? modes[0] : "多种运输方式";
      b.eta = eta;
      if (!b.invoice) continue;
      if ((isolated.size && incompleteBatches.has(group)) || (unseen.size && b.expressByDay)) {
        incompleteBatches.add(group);
        b.review = true;
        continue;
      }
      if (manual.length && (auto || !actual)) b.priorReceiptConflict = true;
      if (auto) {
        b.arrived = eta;
        b.arrivalSource = "eta";
      } else if (actual) {
        b.arrived = actual;
        b.arrivalSource = "recorded";
      } else if (!eta || manual.length) {
        // Preserve the reason before the public phase collapses all review cases.
        if (!eta && !manual.length && !b.review) b.missingEtaOnly = true;
        b.review = true;
      }
    }
    const phase = batchPhase(lines, archive.start, day);
    phaseCounts[phase] = (phaseCounts[phase] ?? 0) + 1;
  }
  if (f.materials.fields.includes('InStorageNum')) bindTracking(f,origins,observe);
  return {
    direct: true,
    ...(incompleteBatches.size ? { incompleteBatches } : {}),
    ...(f.materials.fields.includes("InStorageNum") ? {tracking:true} : {}),
    capturedAt: f.at,
    day,
    start: archive.start,
    rules: archive.rules,
    orders: [...tracks.values()],
    phaseCounts,
  };
}
