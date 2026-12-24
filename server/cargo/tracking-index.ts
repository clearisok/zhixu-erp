import type { Dataset, Freight } from "../local-edition/direct-sync.js";
import type { GpsItem, GpsTrack } from "./gps-source.js";
import { round, sum, type Material } from "./tracking-values.js";

type Raw = Record<string, unknown>;
type Origin = { track: GpsTrack; item: GpsItem; entries: Raw[] };
export const materialsByTrack = new WeakMap<GpsTrack, Material[]>();
const str = (s: unknown) => String(s ?? "").trim();
const qty = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12 ? v : null;
const key = (...v: unknown[]) => JSON.stringify(v.map(str));
const date = (v: unknown) =>
  /^\d{4}-\d{2}-\d{2}/.test(str(v)) ? str(v).slice(0, 10) : "";
const norm = (v: unknown) =>
  str(v).normalize("NFKC").replace(/\s+/gu, "").toUpperCase();
export const colorKey = (v: unknown) =>
  norm(v).replace(/^(\d{3})[.、:：_\-]+(?=[^\d])/u, "$1");
function bucket<T>(map: Map<string, T[]>, k: string, r: T) {
  const group = map.get(k) ?? [];
  group.push(r);
  map.set(k, group);
}
function lookup(source: Dataset | undefined, by: (r: Raw) => string) {
  const table = new Map<string, Raw[]>();
  if (source)
    for (const row of source.rows) {
      const r = Object.fromEntries(source.fields.map((k, i) => [k, row[i]]));
      bucket(table, by(r), r);
    }
  return (k: string) => {
    const all = table.get(k);
    return all?.length === 1 ? all[0] : undefined;
  };
}
const partKey = (
  c: unknown,
  n: unknown,
  color: unknown,
  way: unknown,
  q: unknown,
) => key(c, n, colorKey(color), way, q);
function role(name: string, note: string) {
  if (/^(捆条|滚条|领条|后包领条|横条)/u.test(name)) return "捆条";
  if (/^(大身|主布)/u.test(name)) return "大身";
  if (!name && /^(大身|主布)/u.test(note)) return "大身";
  if (!name && /^(捆条|滚条|领条|后包领条|横条)/u.test(note)) return "捆条";
  return name;
}
const modes: Record<string, string> = {
  Sea: "海运",
  Land: "陆运",
  "Land quickly": "快陆",
  Air: "空运",
  Express: "快递",
};
function eventList(r: Material, entries: Raw[], id: string, keys: string[]) {
  const seen = new Map<string, Raw>();
  for (const raw of entries) {
    const k = str(raw[id]);
    if (!k) continue;
    const old = seen.get(k);
    if (old && keys.some((f) => old[f] !== raw[f])) {
      r.incomplete = true;
      r.review.push("同一单据明细的数量或单号不一致");
    }
    seen.set(k, raw);
  }
  return [...seen.values()];
}
function merge(r: Material, t: Material) {
  r.d.push(...t.d);
  r.incomplete ||= t.incomplete;
  r.unverified ||= t.unverified;
  r.review.push(...t.review);
  for (const prop of ["ps", "i", "o", "b"] as const) {
    for (const e of t[prop]) {
      const same = r[prop].find((v) => v.id === e.id);
      if (!same) (r[prop] as (typeof e)[]).push(e);
      else if (JSON.stringify(same) !== JSON.stringify(e)) {
        r.incomplete = true;
        r.review.push("重复单据明细内容冲突");
      }
    }
  }
}
function combine(rows: Material[]) {
  const grouped = new Map<string, Material>(),
    strips: Material[] = [];
  const family = (m: Material) =>
    key(m.style, m.brand, m.kind, m.name, colorKey(m.color), m.unit);
  for (const line of rows) {
    const d = line.d[0],
      factory = d.way === "厂供";
    if (factory && d.part === "捆条") {
      strips.push(line);
      continue;
    }
    const isolate =
      line.incomplete ||
      line.unverified ||
      d.way === "客供" ||
      !d.code ||
      !line.unit;
    const k = key(
      family(line),
      norm(line.spec),
      d.code,
      d.w,
      d.g,
      line.applicable,
      factory && d.part === "大身" ? "自购" : d.way,
      isolate ? line.id : "",
    );
    const r = grouped.get(k);
    if (!r) grouped.set(k, line);
    else merge(r, line);
  }
  const all = [...grouped.values()];
  for (const line of strips) {
    const options = all.filter(
      (m) =>
        family(m) === family(line) &&
        m.d.some((d) => d.way === "自购" || d.part === "大身"),
    );
    if (options.length === 1) merge(options[0], line);
    else {
      line.unverified = true;
      line.review.push("条料缺少唯一对应大身");
      all.push(line);
    }
  }
  const used = new Map<string, Material>();
  for (const r of all) {
    r.d.sort(
      (a, b) =>
        Number(a.way === "厂供") - Number(b.way === "厂供") ||
        Number(a.part === "捆条") - Number(b.part === "捆条") ||
        a.date.localeCompare(b.date) ||
        a.id.localeCompare(b.id),
    );
    if (r.d.filter((d) => d.way === "厂供" && d.part === "大身").length > 1) {
      r.unverified = true;
      r.review.push("多条厂供大身，需核对用量版本");
    }
    if (r.d[0].way === "厂供" && !r.d.some((d) => d.part === "大身"))
      r.unverified = true;
    for (const k of ["ps", "i", "o", "b"] as const) {
      r[k].sort(
        (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
      );
      for (const t of r[k]) {
        const name = key(r.kind, k, t.id),
          prev = used.get(name);
        if (prev && prev !== r)
          for (const m of [r, prev]) {
            m.incomplete = true;
            m.review.push("同一明细关联多个物料，数量待核");
          }
        used.set(name, r);
      }
    }
    r.supplier =
      [...new Set(r.ps.map((t) => t.supplier).filter(Boolean))].join(" / ") ||
      r.supplier;
  }
  for (const r of all) r.review = [...new Set(r.review)];
  return all;
}

// Keep the new ledgers out of the legacy serialized GPS detail and shipment APIs.
export function bindTracking(f: Freight, origins: Origin[]) {
  const l = f.ledgers;
  const byId = (r: Raw) => key(r.ExpContractNo, r.id);
  const fabric = lookup(l?.["6086257"], byId),
    trim = lookup(l?.["6086259"], byId);
  const part = lookup(l?.["6087047"], (r) =>
    partKey(r.xshth, r.CnName, r.cncolor, r.SupplyType, r.TotalNum),
  );
  const receipt = (r: Raw) => key(r.InsideOrderNo, r.id);
  const fabricIn = lookup(l?.["6086875"], receipt),
    trimIn = lookup(l?.["6086354"], receipt);
  const shipment = lookup(l?.["6086930"], byId);
  const groups = new Map<GpsTrack, Material[]>();
  for (const { item: m, entries, track } of origins) {
    const t = entries[0],
      cloth = m.kind === "面料",
      contract = track.contract;
    const id = str(
      !cloth && Number(t.id) > 9000000000 ? Number(t.id) - 9000000000 : t.id,
    );
    const origin = (cloth ? fabric : trim)(key(contract, id));
    const paired =
      origin &&
      str(origin.CnName) === m.name &&
      colorKey(origin.CnColor) === colorKey(m.color) &&
      str(origin.SupplyType) === m.supply &&
      qty(origin.TotalNum) === m.need
        ? origin
        : undefined;
    const unit = m.unit || str(paired?.QtyUnit),
      info = str(paired?.remark);
    const purpose = part(partKey(contract, m.name, m.color, m.supply, m.need));
    const factory = m.supply === "厂供",
      position = role(str(purpose?.PartName), info);
    let spec = m.spec,
      color = m.color;
    const size = str(paired?.StyleSizeRule);
    const applies = str(paired?.StyleColor) || str(t.StyleColor);
    const single = applies && !/[,，;；]/.test(applies) ? applies : "";
    if (!cloth && single && /拷贝纸|洗标/.test(m.name)) {
      if (color && color !== single)
        spec += (spec ? " · " : "") + color.replace("*", "×");
      color = single;
    }
    if (size && !/[,，]/.test(size)) spec += " · " + size;
    const incomplete =
      m.need === null ||
      !unit ||
      m.unitConflict ||
      m.inbound === null ||
      m.outbound === null ||
      m.purchase === null ||
      !!(paired && str(paired.QtyUnit) && unit !== str(paired.QtyUnit)) ||
      entries.some(
        (v) =>
          str(v.insideorderno) !== str(t.insideorderno) ||
          str(v.SupplyType) !== m.supply ||
          str(v.GoodsNo) !== str(t.GoodsNo),
      );
    const unverified =
      !m.supply || (factory && !["大身", "捆条"].includes(position));
    const r: Material = {
      id: m.id,
      contract,
      order: "",
      style: str(t.insideorderno) || track.style,
      brand: str(t.Brand),
      kind: m.kind,
      name: m.name,
      color: color || "通用",
      unit,
      spec,
      supplier: m.supplier,
      d: [
        {
          id,
          date: date(paired?.createTime || purpose?.createTime),
          way: m.supply,
          part: position,
          n: m.need ?? 0,
          info,
          w: str(t.MenFu),
          g: str(t.KeZhong),
          code: str(t.GoodsNo),
          follow: str(purpose?.id),
        },
      ],
      ps: [],
      i: [],
      o: [],
      b: [],
      review: [],
      incomplete,
      unverified,
      applicable: cloth ? "" : single,
    };
    if (incomplete) r.review.push("需求、单位或单据数量不完整");
    if (unverified) r.review.push(factory ? "厂供用途待核" : "采购方式待核");
    if (!paired) r.review.push("申购明细未唯一核实");
    if (!cloth && !paired) r.unverified = true;
    if (m.supply === "客供" && !color)
      r.review.push("客供未标色，按申购单分别核对");
    for (const a of eventList(r, entries, "cgmxid", [
      "cgnum",
      "cgdh",
      "InStorageNum",
    ])) {
      r.ps.push({
        id: str(a.cgmxid),
        no: str(a.cgdh),
        date: date(a.cgrq),
        n: qty(a.cgnum) ?? 0,
        cap: qty(a.InStorageNum),
        due: date(a.cgjq),
        supplier: str(a.SupplierName),
      });
    }
    for (const a of eventList(r, entries, "rkmxid", [
      "rknum",
      "rkdh",
      "cgdh",
    ])) {
      const v = (cloth ? fabricIn : trimIn)(key(t.insideorderno, a.rkmxid));
      const verified =
        v &&
        str(v.FInStoreNo || v.BillNo) === str(a.rkdh) &&
        str(v.PurContractNo) === str(a.cgdh) &&
        str(v.QtyUnit) === unit &&
        v.Num === a.rknum &&
        qty(v.TotalNum) !== null;
      if (!verified) r.review.push("入库多余仓数量待核");
      r.i.push({
        id: str(a.rkmxid),
        no: str(a.rkdh),
        date: date(a.rkrq),
        n: qty(a.rknum) ?? 0,
        e: verified ? round(Number(v.TotalNum) - Number(v.Num)) : null,
        lot: verified ? str(v.CylinderNo) : "",
        buy: str(a.cgdh),
      });
    }
    for (const a of eventList(r, entries, "ckmxid", [
      "OutStoreNum",
      "ckhdyc",
      "ckdh",
      "rkmxid",
      "cymxid",
    ])) {
      const n = qty(a.OutStoreNum) ?? 0;
      r.o.push({
        id: str(a.ckmxid),
        no: str(a.ckdh),
        date: date(a.ckrq),
        n,
        e: qty(a.ckhdyc) === null ? null : round(Number(a.ckhdyc) - n),
        rid: str(a.rkmxid),
        sid: str(a.cymxid),
      });
    }
    const docs = eventList(r, entries, "cymxid", ["CYNum", "cydh", "ckdh"]);
    m.batches.forEach((b, index) => {
      const a = docs[index],
        id = str(a.cymxid),
        out = r.o.filter((v) => v.sid === id),
        matched = sum(out) === round(b.qty);
      const evidence = shipment(key(contract, id));
      const status =
        evidence &&
        evidence.lx === m.kind &&
        evidence.BillNo === b.dispatch &&
        evidence.Num === b.qty &&
        evidence.qtyunit === unit
          ? str(evidence.status)
          : "";
      if (!matched || !b.day) {
        r.review.push("出运数量或日期待核");
        r.incomplete = true;
      }
      if (status && status !== "生效") r.review.push("出运单状态为" + status);
      if (!status) r.review.push("出运单状态待核");
      r.b.push({
        id,
        no: b.dispatch,
        out: b.issue,
        date: b.shipDay || "",
        day: b.day || "",
        mode: modes[b.issueMode || b.mode] ?? b.mode,
        n: b.qty,
        e:
          !matched || out.some((x) => x.e === null)
            ? null
            : sum(out, (v) => v.e!),
        inv: b.invoice,
        eta: b.eta || "",
        arr: b.arrived || "",
        src: b.arrivalSource || "",
        orig: b.originals ?? [],
        group: b.group,
        status,
        count: out.length,
        review: b.review,
      });
    });
    if (r.o.some((o) => !o.sid))
      r.review.push("已出库未关联出运，排除出运建议");
    const list = groups.get(track) ?? [];
    list.push(r);
    groups.set(track, list);
  }
  for (const [track, lines] of groups)
    materialsByTrack.set(track, combine(lines));
}
