import type { GpsSnapshot, GpsTrack } from "./gps-source.js";
import type { Material } from "./tracking-values.js";
import { demandView } from "./demand-model.js";
import { digest } from "./demand-exceptions.js";
import { supplierConflict } from "./tracking-index.js";
import { matchContracts } from "./gps-view.js";
import type { OwnedContract } from "./contract-scope.js";
import type {
  ChangeEvent,
  ChangeTarget,
  Field,
  Proof,
  Evidence,
} from "./change-contract.js";

export const anchorFor = (source: string, r: Material) =>
  digest([source, r.contract, r.kind, r.d.map((d) => d.id).sort()]);
export function uniqueSupplier(r: Material) {
  const suppliers = new Set(r.ps.map((p) => p.supplier));
  return suppliers.size === 1 && !r.review.includes(supplierConflict)
    ? r.ps[0].supplier || "待核"
    : "待核";
}
type Cell = {
  field: Field;
  proof: Proof;
  n: number | null;
  segment: string;
  anchor: string;
};
type ContractFrame = Omit<ChangeTarget, "anchor"> & {
  cells: Record<string, Cell>;
};
export type Baseline = Record<string, ContractFrame>;
type Raw = Record<string, unknown>;
const str = (s: unknown) => String(s ?? "").trim();
function number(rows: Raw[], field: string) {
  const v = rows[0]?.[field];
  return typeof v === "number" &&
    v >= 0 &&
    v <= 1e12 &&
    rows.every((r) => r[field] === v)
    ? v
    : null;
}
// Observe before combine() mutates rows and before display zeroes can be mistaken for facts.
export function collectFacts(publication: string) {
  const byTrack = new Map<GpsTrack, Map<string, Cell>>();
  function observe(t: GpsTrack, r: Material, raw: Raw[]) {
    const cells = byTrack.get(t) ?? new Map<string, Cell>();
    byTrack.set(t, cells);
    const d = r.d[0];
    const indexes = new Map<string, Map<string, Raw[]>>();
    function parts(k: string, id: string) {
      let map = indexes.get(k);
      if (!map) {
        map = new Map();
        indexes.set(k, map);
        for (const row of raw) {
          const key = str(row[k]);
          let list = map.get(key);
          if (!list) map.set(key, (list = []));
          list.push(row);
        }
      }
      return map.get(id) ?? [];
    }
    const receipts = new Map(r.i.map((i) => [i.id, i.unit]));
    function add(
      field: Field,
      line: string,
      rows: Raw[],
      quantity: string,
      unit: string | undefined,
      doc: string,
      date: string,
      refs: string[],
    ) {
      const key = digest([r.kind, field, line]);
      const names = new Set(rows.map((x) => str(x.SupplierName)));
      const buys = new Set(rows.map((x) => str(x.cgdh)));
      const supplier =
        (!r.review.includes(supplierConflict) &&
          names.size === 1 &&
          [...names][0]) ||
        "待核";
      const buy = buys.size === 1 ? [...buys][0] : "";
      const proof: Proof = {
        style: r.style,
        kind: r.kind,
        color: r.color,
        spec: r.spec,
        name: r.name,
        supplier,
        unit: unit ?? "",
        doc: doc || field + "明细 " + line,
        date,
        buy,
        line,
        parent: d.id,
      };
      const conflict =
        cells.has(key) ||
        !unit ||
        refs.some((k) => rows.some((row) => str(row[k]) !== str(rows[0][k]))) ||
        !/^\d+$/.test(line);
      cells.set(key, {
        field,
        proof,
        n: conflict ? null : number(rows, quantity),
        segment: publication,
        anchor: "",
      });
    }
    add(
      "申购",
      d.id,
      raw,
      "TotalNum",
      d.requestUnit || (!r.unitMixed ? d.purchaseUnit : ""),
      "",
      d.date,
      ["id", "lx"],
    );
    for (const p of r.ps)
      add("采购", p.id, parts("cgmxid", p.id), "cgnum", p.unit, p.no, p.date, [
        "cgdh",
        "QtyUnit",
      ]);
    for (const i of r.i)
      add("入库", i.id, parts("rkmxid", i.id), "rknum", i.unit, i.no, i.date, [
        "rkdh",
        "cgdh",
      ]);
    // A verified void may be hidden from A while its source ID is still present.
    // Keep a non-comparable cell so it never turns into a source deletion.
    for (const id of r.receiptVoids ?? [])
      add("入库", id, parts("rkmxid", id), "rknum", undefined, "", "", []);
    for (const o of r.o)
      add(
        "出库",
        o.id,
        parts("ckmxid", o.id),
        "OutStoreNum",
        receipts.get(o.rid),
        o.no,
        o.date,
        ["ckdh", "rkmxid"],
      );
    for (const b of r.b)
      add("出运", b.id, parts("cymxid", b.id), "CYNum", b.unit, b.no, b.date, [
        "cydh",
      ]);
  }
  function finish(snapshot: GpsSnapshot, owners: OwnedContract[]) {
    const result: Baseline = {};
    const view = demandView([], []);
    for (const { tracks, id: order, contract } of matchContracts(
      snapshot,
      owners,
    )) {
      if (tracks.length !== 1) continue;
      const t = tracks[0],
        cells = byTrack.get(t);
      if (!cells?.size) continue;
      const anchors = new Map<string, string>();
      for (const { material } of view.items(t, order) ?? []) {
        const a = anchorFor(t.sourceId, material);
        for (const d of material.d) {
          const k = material.kind + ":" + d.id;
          anchors.set(k, anchors.has(k) ? "" : a);
        }
      }
      for (const cell of cells.values()) {
        cell.anchor =
          anchors.get(cell.proof.kind + ":" + cell.proof.parent) ?? "";
        if (!cell.anchor) cell.n = null;
      }
      result[digest([t.sourceId, contract, order])] = {
        sourceId: t.sourceId,
        order,
        contract,
        cells: Object.fromEntries(cells),
      };
    }
    return result;
  }
  return { observe, finish };
}

// Carry a continuous segment only while the line, unit, parent and values are comparable.
export function compareFacts(
  previous: Baseline,
  next: Baseline,
  key: string,
  at: string,
  previousAt?: string,
) {
  const events: ChangeEvent[] = [];
  for (const [scope, { cells, ...target }] of Object.entries(next)) {
    const last = previous[scope]?.cells;
    if (!last) continue;
    for (const k of new Set([...Object.keys(last), ...Object.keys(cells)])) {
      const a = last[k],
        b = cells[k],
        v = b ?? a;
      if (!v.anchor || a?.n === null || b?.n === null) continue;
      if (
        a &&
        b &&
        (a.proof.unit !== b.proof.unit || a.proof.parent !== b.proof.parent)
      )
        continue;
      if (a && b) b.segment = a.segment;
      if (a?.n === b?.n) continue;
      const flag: Evidence["flag"] = !b
        ? "缺行"
        : !a
          ? "新增"
          : (v.field === "入库" || v.field === "出运") && b.n! < a.n!
            ? "回退"
            : "";
      events.push({
        ...target,
        anchor: v.anchor,
        id: digest([scope, k, key]),
        at,
        evidence: {
          ...v.proof,
          field: v.field,
          segment: !b ? key : v.segment,
          flag,
          old: a?.n ?? null,
          after: b?.n ?? null,
          ...(a ? { before: a.proof, previousAt } : {}),
        },
      });
    }
  }
  return events;
}
