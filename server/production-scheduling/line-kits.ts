import type { PoolClient } from "pg";
import { attachKits } from "../../features/production-scheduling/line-projection.js";
import type { KitContract, KitData, KitMaterial } from "../../features/production-scheduling/line-kits.js";
import type { Seed } from "../../features/production-scheduling/line-types.js";
import type { LocalEdition } from "../cargo/gps-routes.js";
import type { GpsTrack } from "../cargo/gps-source.js";
import { matchContracts } from "../cargo/gps-view.js";
import { applyArrivals, readArrivals } from "../cargo/batch-arrivals.js";
import { ownedContracts } from "../cargo/contract-scope.js";
import { readDemandView } from "../cargo/demand-routes.js";
import { readMerges } from "../cargo/shipment-merges.js";
import { readShipmentActions } from "../cargo/shipment-actions.js";
import { shipmentView } from "../cargo/shipment-review.js";
import { readDecisions } from "../cargo/express-batches.js";
import { freightScopes, readFreight, projectFreightEvents } from "../cargo/freight-events.js";
import { arrivalSlices, allocationId, domesticIssue, garmentBasis, shipped, type Material } from "../cargo/tracking-values.js";

// Use the same reviewed demand, colour attribution, shipment allocations and arrival
// evidence as tracking-v4. Never count a historical ETA fill as a warehouse receipt.
export function projectKit(row: Seed, tracks: GpsTrack[], project: (t: GpsTrack) => Material[]): KitContract {
  const colors = row.colorPlan?.parts ?? [],
    contract = row.contract ?? "";
  const result: KitContract = { contract, qty: row.q, colors, materials: [], issue: "" };
  const t = tracks[0];
  if (tracks.length !== 1 || !t.active || t.failed || !t.checkedAt || !t.items.length)
    return { ...result, issue: "物料追踪不完整" };
  if (!colors.length || colors.reduce((n, x) => n + x.qty, 0) !== row.q) return { ...result, issue: "分色与合同量不符" };
  const all = t.items.flatMap((m) => m.batches);
  const batches = new Map(all.map((l) => [l.id, l])),
    used = new Set<string>();
  for (const m of project(t)) {
    const ways = [...new Set(m.d.map((d) => d.way).filter((w) => w !== "厂供"))];
    const garment = m.garment ?? [];
    const rates = new Set(garment.map((g) => g.usage));
    const need = m.demand?.quantity ?? null;
    const basis = m.d.length === 1 ? m.d[0][garmentBasis] : undefined;
    const gross = rates.size === 1 ? garment[0].usage : null;
    const loss = gross && basis?.loss != null ? basis.loss : null;
    const net = gross && loss != null ? gross / (1 + loss / 100) : null;
    const material: KitMaterial = {
      name: m.name,
      kind: m.kind,
      spec: m.spec,
      color: m.color,
      unit: m.unit,
      way: ways[0] || "厂供",
      need,
      demandState: m.demand?.status ?? "",
      sizes: [...new Set(m.d.map((d) => d.sizes).filter(Boolean))].join(","),
      outbound: m.incomplete ? null : m.o.filter((o) => !domesticIssue(o)).reduce((n, o) => n + o.n, 0),
      issue:
        m.demand?.status === "overseas"
          ? "厂供辅料待核"
          : m.demand?.issue ||
            (!m.unit || m.unitMixed || m.unitStatus
              ? "单位待核"
              : m.incomplete || ways.length > 1
                ? "物料归属待核"
                : !need
                  ? "需求量待核"
                  : ""),
      bom: {
        garment: garment.map((g) => g.color).join(",") || [...new Set(m.d.map((d) => d.styleColor).filter(Boolean))].join(","),
        applicable:
          basis?.pieces ??
          (garment.length && garment.every((g) => g.pieces != null) ? garment.reduce((n, g) => n + g.pieces!, 0) : null),
        gross,
        net,
        loss,
      },
      lots: [],
    };
    for (const b of m.b) {
      const id = b[allocationId],
        l = id && batches.get(id);
      if (!id || !l || used.has(id)) {
        material.issue = "批次归属待核";
        continue;
      }
      used.add(id);
      const waiting = b.outbound === "waiting";
      for (const part of arrivalSlices(b)) material.lots.push({
        qty: part.n,
        extra: part.e,
        date: b.freightParts ? b.day : l.day || "",
        eta: l.eta || "",
        origin: b.freightParts ? part.src : l.arrivalSource || "",
        arrived: b.freightParts ? part.arr : l.arrived && (l.arrivalSource === "manual" || l.arrivalSource === "recorded") ? l.arrived : "",
        undated: false,
        waiting,
        mode: l.mode,
        invoice: l.invoice || "",
        review: !!(
          l.review ||
          b.review ||
          (!waiting && !shipped(b)) ||
          m.unit !== b.unit ||
          !b.count ||
          b.n !== l.qty ||
          !b.n ||
          !l.day ||
          l.ledgerIssue
        ),
      });
    }
    result.materials.push(material);
  }
  if (used.size !== all.length) result.issue = "出运分配待核";
  else if (!result.materials.length) result.issue = "物料追踪不可用";
  return result;
}

export async function boardKits(c: PoolClient, rows: Seed[], edition?: LocalEdition) {
  const matched = new Map<string, KitContract>();
  const gps = edition?.gps;
  const enabled = gps?.direct && gps.tracking && edition?.materialSync;
  const asOf = enabled ? gps.day : "";
  if (enabled && rows.length) {
    const owners = await ownedContracts(c);
    const view = shipmentView(gps, owners, await readArrivals(c,true), await readMerges(c), await readShipmentActions(c), await readDecisions(c,true), await readFreight(c));
    const linked = matchContracts(view.snapshot, owners);
    const {changes} = freightScopes(view, linked, undefined, new Set());
    applyArrivals(view.snapshot, linked, view.receipts);
    projectFreightEvents(linked, changes);
    const tracks = new Map(linked.map((o) => [o.id, o.tracks]));
    const orders = new Map(owners.map((o) => [o.id, o]));
    const demand = await readDemandView(
      c,
      rows.map((r) => r.oid),
      true,
    );
    const seen = new Set<string>();
    for (const r of rows) {
      const o = orders.get(r.oid);
      if (!o || o.contract !== r.refs?.[0]?.con || o.quantity !== r.q || !["草稿", "已确认", "执行中"].includes(o.status))
        continue;
      if (seen.has(o.contract)) {
        matched.delete(o.contract);
        continue;
      }
      seen.add(o.contract);
      matched.set(
        o.contract,
        projectKit(r, tracks.get(o.id) ?? [], (t) => demand.project(t, o.id) ?? []),
      );
    }
  }
  function detail(r: Seed): KitData {
    const name = r.refs?.[0]?.con,
      contract = name && matched.get(name);
    return {
      asOf,
      contracts: contract ? [contract] : [],
      missing: name && !contract ? [name] : [],
      shared: [],
      captured: gps?.capturedAt,
    };
  }
  return { rows: attachKits(rows, matched, asOf), detail };
}
