import { issueKey, verifiedIssues } from "../local-edition/issue-evidence.js";
import type { Dataset, Freight } from "../local-edition/direct-sync.js";
import type { GpsItem, GpsTrack } from "./gps-source.js";
import { isVoidedReceipt } from "./demand-exceptions.js";
import { splitGarmentColors } from "../../features/style-progress/parser/material-normalization-pipeline.js";
import { usesSpoolSpec } from "./demand-contract.js";
import { allocationId, garmentBasis, spoolBasis, missing, round, sum, type Material } from "./tracking-values.js";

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

// A demand repeats on each joined purchase/receipt. Never add those copies
// or take a loss rate from a different line. A missing rate is not zero.
function usageNumber(value: unknown) {
  const n = typeof value === "string" && /^\d+(?:\.\d+)?$/u.test(value.trim())
    ? qty(Number(value)) : qty(value);
  return n !== null && n >= 0 ? n : null;
}

function garmentEvidence(entries: Raw[], paired: Raw | undefined, applies: string) {
  const first = entries[0];
  const consistent = entries.every((row) =>
    row.StyleColor === first.StyleColor && row.StyleColorcy === first.StyleColorcy);
  const colors = consistent
    ? [...new Set([...splitGarmentColors(applies), ...splitGarmentColors(first.StyleColorcy)])]
    : [];
  // Some reports omit both fields. Use a whole verified pair, never splice
  // a net amount and a percentage across reports or ignore a disagreement.
  const sources = entries.every((row) => !str(row.Num) && !str(row.Lost)) ? [] : entries.slice();
  if (paired && (str(paired.Num) || str(paired.Lost))) sources.push(paired);
  const net = usageNumber(sources[0]?.Num), loss = usageNumber(sources[0]?.Lost);
  const gross = consistent && net !== null && loss !== null &&
    sources.every((row) => usageNumber(row.Num) === net && usageNumber(row.Lost) === loss)
    ? net * (1 + loss / 100) : null;
  // Keep verified unit evidence on the internal symbol only. Never expose source rows.
  const counts = [...entries, ...(paired ? [paired] : [])].map(r => usageNumber(r.StyleNum)).filter(n => n !== null);
  const pieces = consistent && counts.length && counts.every(n => n === counts[0]) ? counts[0] : null;
  return { colors, gross, loss: gross === null ? null : loss, pieces };
}
function lookup(source: Dataset | undefined, by: (r: Raw) => string) {
  // A duplicate key cannot prove a match, but still prevents treating a
  // restored receipt as a previously confirmed void.
  const table = new Map<string, Raw | undefined>();
  if (source)
    for (const row of source.rows) {
      const r = Object.fromEntries(source.fields.map((k, i) => [k, row[i]]));
      const k = by(r);
      table.set(k, table.has(k) ? undefined : r);
    }
  return table;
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
export const supplierConflict = "同一采购明细的供应商不一致";
function eventList(r: Material, entries: Raw[], id: string, keys: string[]) {
  const seen = new Map<string, Raw>();
  for (const raw of entries) {
    const k = str(raw[id]);
    if (!k) continue;
    const old = seen.get(k);
    // An inconsistent supplier blocks contacting either party. Keep the V5
    // amount intact when the purchase number and quantity themselves agree.
    if (
      old &&
      id === "cgmxid" &&
      str(old.SupplierName) !== str(raw.SupplierName)
    )
      r.review.push(supplierConflict);
    if (old && keys.some((f) => old[f] !== raw[f])) {
      r.incomplete = true;
      r.review.push("同一单据明细的数量或单号不一致");
    }
    seen.set(k, raw);
  }
  return [...seen.values()];
}
// 6087051 repeats a request across purchase, receipt and shipment joins.
// Read only the two original specification fields, never the display fallback
// (GoodsNo), style sizes, order quantity or the count of matching events.
function spoolYards(entries: Raw[]): number | null {
  let yards: number | undefined;
  for (const entry of entries) {
    let found = false;
    for (const value of [entry.CnComposition, entry.ProductSpec]) {
      const text = str(value).normalize("NFKC");
      if (!text.includes("码")) continue;
      // Require a per-piece denominator. Reject ranges, packs, decimal
      // fragments, bare yard counts and multiple figures in one description.
      const match = /^(?:[^码]*[\s(,;:·])?(?:([1-9]\d*)\s*码\s*\/\s*[筒个]|(?:每[筒个]|1\s*[筒个]\s*=)\s*([1-9]\d*)\s*码)\)?$/u.exec(text);
      if (!match || /\d\s*[-~至/、,×*]\s*\d+\s*码/u.test(text)) return null;
      const n = Number(match[1] ?? match[2]);
      if (!Number.isSafeInteger(n) || (yards !== undefined && n !== yards)) return null;
      found = true;
      yards = n;
    }
    if (!found) return null;
  }
  return yards ?? null;
}

// Resolve each demand before grouping. A verified receipt can supersede a
// differing purchase report unit without changing the source quantities.
function resolveUnits(r: Material, purchaseConflict: boolean) {
  const d = r.d[0];
  const units = new Set<string>();
  for (const i of r.i) if (i.unit) units.add(i.unit);
  const receiptUnit = units.size === 1 ? [...units][0] : "";
  d.receiptUnit = receiptUnit;
  r.unit = receiptUnit || d.purchaseUnit || d.requestUnit || "";
  if (
    units.size > 1 ||
    (receiptUnit && r.i.some((i) => !i.unit) && d.purchaseUnit !== receiptUnit)
  ) {
    // Some receipts cannot safely be summed in the same unit.
    r.unit = "";
    r.unitStatus = "conflict";
    r.unitMixed = true;
    r.incomplete = true;
    r.review.push("入库单单位不统一");
  } else if (purchaseConflict || (d.requestUnit && d.requestUnit !== r.unit)) {
    r.unitStatus = "conflict";
    if (purchaseConflict) r.unitMixed = true;
    r.review.push("申购、采购或入库单位不统一");
  } else if (!r.unit) {
    r.unitStatus = "missing";
    r.review.push("缺少单位");
  }
  if (r.unitStatus) r.unverified = true;
}
function merge(r: Material, t: Material) {
  r.d.push(...t.d);
  if (t.receiptVoids) (r.receiptVoids ??= []).push(...t.receiptVoids);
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
    if (factory && line.kind === "面料" && d.part === "捆条") {
      strips.push(line);
      continue;
    }
    const isolate =
      line.incomplete ||
      line.unverified ||
      (factory && line.kind === "辅料") ||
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
    if (options.length === 1 && !line.unitStatus && !options[0].unitStatus)
      merge(options[0], line);
    else {
      line.unverified = true;
      if (options.length !== 1) line.review.push("条料缺少唯一对应大身");
      else line.review.push("条料或大身单位待核");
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
    if (
      r.d.length > 1 &&
      r.ps.length > 1 &&
      new Set(r.ps.map((p) => p.unit).filter(Boolean)).size > 1
    ) {
      r.unitMixed = true;
      r.unverified = true;
      r.unitStatus = "conflict";
      r.review.push("采购单单位不统一");
    }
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
export function bindTracking(f: Freight, origins: Origin[], observe?: (track: GpsTrack, material: Material, entries: Raw[]) => void) {
  const l = f.ledgers;
  const issues = verifiedIssues(f);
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
    const origin = (cloth ? fabric : trim).get(key(contract, id));
    const paired =
      origin &&
      str(origin.CnName) === m.name &&
      colorKey(origin.CnColor) === colorKey(m.color) &&
      str(origin.SupplyType) === m.supply &&
      qty(origin.TotalNum) === m.need
        ? origin
        : undefined;
    const purpose = part.get(
      partKey(contract, m.name, m.color, m.supply, m.need),
    );
    const requestUnit = str(paired?.QtyUnit),
      createdAt = str(paired?.createTime || purpose?.createTime),
      info = str(paired?.remark);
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
      m.outbound === null ||
      m.purchase === null ||
      entries.some(
        (v) =>
          str(v.insideorderno) !== str(t.insideorderno) ||
          str(v.SupplyType) !== m.supply ||
          str(v.GoodsNo) !== str(t.GoodsNo),
      );
    const unverified = factory && cloth && !["大身", "捆条"].includes(position);
    const r: Material = {
      id: m.id,
      contract,
      order: "",
      style: str(t.insideorderno) || track.style,
      brand: str(t.Brand),
      kind: m.kind,
      name: m.name,
      color: color || "通用",
      unit: m.unit || requestUnit,
      spec,
      supplier: m.supplier,
      d: [
        {
          id,
          date: date(createdAt),
          createdAt,
          rawWay: m.supply,
          way: m.supply || "自购",
          requestUnit,
          purchaseUnit: m.unit,
          sourceColor: m.color,
          styleColor: applies,
          [garmentBasis]: garmentEvidence(entries, paired, applies),
          sizes: size,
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
    if (unverified) r.review.push("厂供用途待核");
    if (!paired) r.review.push("申购明细未唯一核实");
    if (!cloth && !paired) r.unverified = true;
    if (m.supply === "客供" && !color)
      r.review.push("客供未标色，按申购单分别核对");
    // Keep the report's original reference unit on each purchase, even
    // when verified receipt units take precedence for the displayed row.
    const purchaseUnits = new Map<string, string>();
    for (const row of entries) {
      const k = str(row.cgmxid),
        unit = str(row.QtyUnit);
      if (!k || !unit) continue;
      const prev = purchaseUnits.get(k);
      purchaseUnits.set(k, prev === undefined || prev === unit ? unit : "");
    }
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
        unit: purchaseUnits.get(str(a.cgmxid)) || "",
        cap: qty(a.InStorageNum),
        due: date(a.cgjq),
        supplier: str(a.SupplierName),
      });
    }
    const demand = r.d[0];
    demand.purchaseIds = r.ps.map((p) => p.id).sort();
    const incoming = cloth ? fabricIn : trimIn;
    for (const a of eventList(r, entries, "rkmxid", [
      "rknum",
      "rkdh",
      "cgdh",
    ])) {
      const receiptKey = key(t.insideorderno, a.rkmxid);
      // Exclude only the confirmed, still empty placeholder from this view.
      // Keep its purchase, source identity, and the unmodified original feed.
      if (
        a.rknum == null &&
        !str(a.rkdh) &&
        !str(a.ckmxid) &&
        !str(a.cymxid) &&
        l?.[cloth ? "6086875" : "6086354"] &&
        !incoming.has(receiptKey) &&
        isVoidedReceipt(contract, r.style, m.kind, id, str(a.rkmxid)) &&
        entries.every(
          (v) =>
            str(v.rkmxid) !== str(a.rkmxid) ||
            (v.rknum == null &&
              !str(v.rkdh) &&
              !str(v.ckmxid) &&
              !str(v.cymxid)),
        )
      ) {
        (r.receiptVoids ??= []).push(str(a.rkmxid));
        continue;
      }
      if (qty(a.rknum) === null) r.incomplete = true;
      const v = incoming.get(receiptKey);
      const receiptUnit =
        v &&
        str(a.rkdh) &&
        str(a.cgdh) &&
        str(v.FInStoreNo || v.BillNo) === str(a.rkdh) &&
        str(v.PurContractNo) === str(a.cgdh) &&
        qty(v.Num) !== null &&
        v.Num === a.rknum
          ? str(v.QtyUnit)
          : "";
      const verified = v && receiptUnit && qty(v.TotalNum) !== null;
      if (!verified) r.review.push("入库多余仓数量待核");
      r.i.push({
        id: str(a.rkmxid),
        no: str(a.rkdh),
        date: date(a.rkrq),
        n: qty(a.rknum) ?? 0,
        unit: receiptUnit,
        e: verified ? round(Number(v.TotalNum) - Number(v.Num)) : null,
        lot: verified ? str(v.CylinderNo) : "",
        buy: str(a.cgdh),
      });
    }
    if (m.inbound === null && !r.receiptVoids) r.incomplete = true;
    resolveUnits(r, m.unitConflict);
    if (usesSpoolSpec(r.name, requestUnit || m.unit, r.unit))
      demand[spoolBasis] = spoolYards(entries);
    if (r.incomplete) r.review.push("需求或单据数量不完整");
    for (const a of eventList(r, entries, "ckmxid", [
      "OutStoreNum",
      "ckhdyc",
      "ckdh",
      "rkmxid",
      "cymxid",
    ])) {
      const n = qty(a.OutStoreNum) ?? 0;
      const proof = issues.get(issueKey(r.kind, a.ckmxid));
      const receipt = proof && r.i.find(i => i.id === str(a.rkmxid));
      const domestic = proof && receipt && !r.unitMixed && r.unit &&
        receipt.unit === r.unit && r.unit === str(a.QtyUnit) &&
        receipt.no === str(a.rkdh) && receipt.buy === str(a.cgdh) &&
        (cloth
          ? !proof.lot || !receipt.lot || proof.lot === receipt.lot
          : (!proof.spec || !str(a.ProductSpec) || proof.spec === str(a.ProductSpec)) &&
            (!proof.size || !size || proof.size === size));
      r.o.push({
        ...(domestic ? { domestic: true as const } : {}),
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
      const evidence = shipment.get(key(contract, id));
      const verified =
        evidence &&
        evidence.lx === m.kind &&
        evidence.BillNo === b.dispatch &&
        evidence.Num === b.qty;
      if (evidence && evidence.lx === m.kind && evidence.BillNo === b.dispatch)
        b.ledgerQty = qty(evidence.Num) ?? undefined;
      if (!verified) {
        b.ledgerIssue = !evidence ? "缺少唯一出运依据" :
          evidence.lx !== m.kind || evidence.BillNo !== b.dispatch ?
          "出运依据与分配关联不一致" : "出运单数量与分配不一致";
      }
      const shipmentUnit = verified ? str(evidence.qtyunit) : "";
      const status = verified ? str(evidence.status) : "";
      b.shipmentUnit = shipmentUnit;
      if (shipmentUnit && r.unit && m.unit &&
          (shipmentUnit !== r.unit || m.unit !== r.unit || r.unitStatus === "conflict")) {
        const labels = [
          requestUnit && "申购 " + requestUnit,
          "采购 " + m.unit,
          r.d[0].receiptUnit && "入库 " + r.d[0].receiptUnit,
          "出运 " + shipmentUnit,
        ];
        b.unitWarning = labels.filter(Boolean).join(" · ");
      }
      if (
        b.outbound !== "waiting" &&
        !matched &&
        out.length &&
        shipmentUnit &&
        r.unit &&
        shipmentUnit !== r.unit
      ) {
        r.unitStatus ??= "shipment";
        r.unverified = true;
        r.review.push("出库与出运单位不统一");
      } else if (b.outbound !== 'waiting' && (!matched || !b.day)) {
        r.review.push("出运数量或日期待核");
        r.incomplete = true;
      } else if (shipmentUnit && r.unit && shipmentUnit !== r.unit) {
        r.review.push("出运单位待核");
      }
      if (!verified) r.review.push("出运依据待核");
      r.b.push({
        [allocationId]: b.id,
        outbound: verified && !b.ledgerIssue ? b.outbound : "conflict",
        id,
        no: b.dispatch,
        out: b.issue,
        date: b.shipDay || "",
        day: (b.outbound ? b.issueDay : b.day) || "",
        mode: modes[b.issueMode || b.mode] ?? b.mode,
        n: b.qty,
        unit: shipmentUnit,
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
    if (missing(r).some(o => !o.sid))
      r.review.push("已出库未关联出运，排除出运建议");
    observe?.(track, r, entries);
    const list = groups.get(track) ?? [];
    list.push(r);
    groups.set(track, list);
  }
  for (const [track, lines] of groups)
    materialsByTrack.set(track, combine(lines));
}
