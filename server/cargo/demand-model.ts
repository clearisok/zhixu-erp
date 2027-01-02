import type {
  DecisionRecord,
  DemandChoice,
  DemandRow,
  DemandSelection,
  DemandState,
  SavedDemand,
  UnitRule,
} from "./demand-contract.js";
import { usesSpoolSpec } from "./demand-contract.js";
import type { GpsTrack } from "./gps-source.js";
import { approvedPurchase, digest } from "./demand-exceptions.js";
import { colorKey, materialsByTrack } from "./tracking-index.js";
import { garmentDetails, type readMaterialColors } from "./material-colors.js";
import {
  round,
  spoolBasis,
  spec,
  sum,
  type Material,
  type Demand,
} from "./tracking-values.js";
import { HttpError } from "../http/errors.js";

const norm = (s: string) =>
  s.normalize("NFKC").replace(/\s+/gu, "").toUpperCase();
const unitKey = (kind: string, name: string, from: string, to: string) =>
  JSON.stringify([kind, name, from, to]);
export const ruleKey = (u: Pick<UnitRule, "kind" | "name" | "from" | "to">) =>
  unitKey(u.kind, u.name, u.from, u.to);
type Rates = Map<string, UnitRule>;

function identity(track: GpsTrack, r: Material) {
  const d = r.d[0],
    customer = d.way === "客供";
  // Some customer labels use a sub-order number in the specification field.
  // Present all candidate totals for review without changing any event.
  const child =
    customer &&
    !!d.code &&
    r.color === "通用" &&
    /^\d+-N$/iu.test(r.spec) &&
    norm(r.style)
      .split(/[^A-Z0-9-]+/u)
      .includes(norm(r.spec));
  const group = customer
    ? "客供"
    : r.kind === "辅料" && d.way === "厂供"
      ? "海外采购"
      : d.way === "厂供" && d.part === "捆条"
        ? "独立条料"
        : d.way === "自购" || d.way === "厂供"
          ? "国内"
          : d.way;
  return digest([
    track.sourceId,
    r.contract,
    r.style,
    r.brand,
    r.kind,
    r.name,
    d.code,
    child ? "子单" : norm(r.spec),
    d.g,
    d.w,
    colorKey(r.color),
    r.applicable,
    group,
    customer ? [d.styleColor, d.sizes] : null,
    !d.code ||
    group === "海外采购" ||
    (customer &&
      !child &&
      !(
        r.color === "通用" &&
        r.spec === d.code &&
        /\d+-N.*\d+-N/iu.test(r.style)
      ))
      ? d.id
      : "",
  ]);
}

function join(sources: Material[]): Material {
  if (sources.length === 1) return sources[0];
  const a = sources[0];
  const r = {
    ...a,
    d: sources.flatMap((t) => t.d),
    review: [...new Set(sources.flatMap((t) => t.review))],
    incomplete: sources.some((t) => t.incomplete),
    unverified: sources.some((t) => t.unverified),
    receiptVoids: sources.flatMap((t) => t.receiptVoids ?? []),
    unitStatus: sources.find((t) => t.unitStatus)?.unitStatus,
    unitMixed: sources.some((t) => t.unitMixed),
    supplier: [...new Set(sources.map((t) => t.supplier).filter(Boolean))].join(
      " / ",
    ),
    spec: [...new Set(sources.map((t) => t.spec).filter(Boolean))].join(" / "),
  };
  const units = new Set(sources.map((t) => t.unit));
  if (units.size > 1) {
    r.incomplete = true;
    r.unitMixed = true;
    r.unitStatus = "conflict";
    r.unit = "";
  }
  for (const prop of ["ps", "i", "o", "b"] as const) {
    const seen = new Set<string>();
    r[prop] = [];
    for (const t of sources)
      for (const event of t[prop]) {
        if (seen.has(event.id)) {
          r.incomplete = true;
          continue;
        }
        seen.add(event.id);
        (r[prop] as (typeof event)[]).push(event);
      }
  }
  return r;
}

function yardsPerSpool(r: Material) {
  if (r.name !== "涤纶线") return;
  const needs = r.d.some(d => usesSpoolSpec(r.name, d.requestUnit || d.purchaseUnit || "", r.unit));
  if (!needs) return;
  const yards = r.d[0][spoolBasis];
  return yards && r.d.every(d => d[spoolBasis] === yards) ? yards : null;
}

function conversion(r: Material, from: string, rates: Rates, yards: number | null | undefined) {
  if (from === r.unit) return 1;
  if (usesSpoolSpec(r.name, from, r.unit))
    return yards && (from === "码" ? 1 / yards : yards);
  return rates.get(unitKey(r.kind, r.name, from, r.unit))?.factor;
}
function choice(r: Material, d: Demand, rates: Rates, yards: number | null | undefined): DemandChoice {
  const from = d.requestUnit || d.purchaseUnit || r.unit;
  const factor = conversion(r, from, rates, yards);
  const amount =
    from && r.unit && factor && !r.unitMixed ? round(d.n * factor) : null;
  const date = d.createdAt || d.date;
  // Only a unique matching version can be suggested across colours. Never
  // propagate the amount, a position in the list or merely the same date.
  const link =
    d.code &&
    d.way === "厂供" &&
    d.part &&
    d.createdAt &&
    date.length > 10 &&
    amount !== null &&
    r.color !== "通用"
      ? digest([
          r.contract,
          r.style,
          r.brand,
          r.kind,
          r.name,
          norm(r.spec),
          d.code,
          d.g,
          d.w,
          d.part,
          d.way,
          from,
          r.unit,
          date,
          norm(d.info),
          d.sizes,
          d.styleColor && colorKey(d.styleColor) === colorKey(r.color)
            ? ["本色"]
            : d.styleColor,
        ])
      : "";
  return {
    id: d.id,
    way: d.way,
    part: d.part,
    info: d.info,
    n: d.n,
    unit: from,
    amount,
    date,
    link,
  };
}
const byVersion = (a: DemandChoice, b: DemandChoice) =>
  a.date.localeCompare(b.date) ||
  a.id.localeCompare(b.id, "en", { numeric: true });
const select = (lines: DemandChoice[]): DemandSelection => ({
  kind: "lines",
  ids: lines.map((t) => t.id),
});
type Proposal = {
  status: DemandState["status"];
  reason: string;
  recommended: DemandSelection | null;
};
// Matching totals assigned to disjoint sizes or colour codes are distinct needs.
function separate(a: Demand, b: Demand) {
  const codes = (s: string | undefined) =>
    norm(s || "")
      .split(/[,，、;；]/u)
      .map((v) => /^(\d{3})(?!\d)/u.exec(v)?.[1]);
  const sizes = (s: string | undefined) =>
    norm(s || "")
      .split(/[,，、;；]/u)
      .map((v) =>
        v.replace(
          /^([2-9])X([SL])$/u,
          (_, n, base) => "X".repeat(Number(n)) + base,
        ),
      )
      .map((v) => (/^(?:X{0,9}[SL]|M|\d+)$/u.test(v) ? v : undefined));
  const apart = (x: (string | undefined)[], y: (string | undefined)[]) =>
    x.every(Boolean) && y.every(Boolean) && !x.some((k) => y.includes(k));
  return (
    apart(codes(a.styleColor), codes(b.styleColor)) ||
    apart(sizes(a.sizes), sizes(b.sizes))
  );
}
function suggest(r: Material, choices: DemandChoice[]): Proposal {
  const own = choices.filter((d) => d.way !== "厂供"),
    factory = choices.filter((d) => d.way === "厂供" && d.part !== "捆条");
  const body = factory.filter((d) => d.part === "大身");
  const review = (reason: string, lines: DemandChoice[]): Proposal => ({
    status: "review",
    reason,
    recommended: lines.length ? select(lines) : null,
  });
  if (r.kind === "辅料" && r.d[0].way === "厂供")
    return {
      status: "overseas",
      reason: "厂供辅料由工厂准备",
      recommended: select(choices),
    };
  if (factory.length) {
    if (factory.length === 1 && body.length === 1)
      return {
        status: "auto",
        reason: "厂供大身已含条料",
        recommended: select(body),
      };
    return review(
      body.length > 1
        ? "多条厂供大身，请核对版本及用量"
        : "厂供用途待核，请查看部位及备注",
      body.length ? body.slice(-1) : own.length ? own : factory.slice(-1),
    );
  }
  if (!own.length) return review("条料缺少唯一对应大身", []);
  if (own.length > 1) {
    const byId = new Map(r.d.map((d) => [d.id, d]));
    const selected: DemandChoice[] = [];
    let revision = false;
    for (const line of own) {
      const record = byId.get(line.id)!;
      const additional = /(追加|补单|增订|补料|加单|另加)/u.test(line.info);
      const prior = selected.findIndex((d) => {
        const first = byId.get(d.id)!;
        if (additional || separate(first, record)) return false;
        if (d.amount === line.amount) return true;
        if (!line.date || line.date === d.date) return false;
        return (
          /核料|改版|样板|调[整减]|变更|修[改订]|更正|用料省/u.test(
            line.info,
          ) ||
          (!!first.purchaseIds?.length && !record.purchaseIds?.length)
        );
      });
      if (prior >= 0) {
        revision = true;
        selected[prior] = line;
      } else selected.push(line);
    }
    if (revision)
      return review("疑似重复申购或用量修订，请核对选中的申购记录", selected);
  }
  if (r.unverified && !r.unitStatus) return review("申购明细待核", own);
  return {
    status: "auto",
    reason:
      own[0].way === "客供"
        ? "客供需求"
        : own.length === choices.length
          ? "自购合计"
          : "厂供仅列条料，采用自购合计",
    recommended: select(own),
  };
}

function amount(
  choices: DemandChoice[],
  selection: DemandSelection | null,
  purchase: number | null,
) {
  if (!selection || selection.kind === "undo") return null;
  if (selection.kind === "purchase") return purchase;
  const selected = choices.filter((t) => selection.ids.includes(t.id));
  if (
    !selected.length ||
    selected.length !== selection.ids.length ||
    selected.some((t) => t.amount === null)
  )
    return null;
  return sum(selected, (t) => t.amount!);
}
type Basis = { material: Material; row: DemandRow; sourceFingerprint: string };
type Projection = Basis & { variants?: Basis[] };
function basis(orderId: string, key: string, r: Material, rates: Rates): Basis {
  const yards = yardsPerSpool(r);
  const choices = r.d.map((d) => choice(r, d, rates, yards)).sort(byVersion);
  const proposal = suggest(r, choices);
  const purchase =
    r.incomplete ||
    !r.ps.length ||
    r.unitMixed ||
    r.ps.some((p) => p.unit && p.unit !== r.unit)
      ? null
      : sum(r.ps);
  const ids = new Set(choices.map((d) => d.id));
  const invalidUnit =
    r.unitMixed ||
    r.unitStatus === "shipment" ||
    r.review.includes("出库与出运单位不统一") ||
    choices.some((d) => d.amount === null);
  const unitIssue = yards === null && !r.unitMixed ? "每筒码数待核" : "单位不统一";
  const issue =
    !r.unit && !r.unitMixed
      ? "缺少单位"
      : invalidUnit
        ? unitIssue
        : r.incomplete || ids.size !== choices.length || ids.has("")
          ? "单据待核"
          : undefined;
  const sourceFingerprint = digest([
    key,
    r.unit,
    ...(yards === undefined ? [] : [yards]),
    choices.map((d) => [
      d.id,
      d.date,
      d.way,
      d.part,
      d.info,
      d.n,
      d.unit,
      d.amount,
      d.link,
    ]),
    r.d.map((d) => JSON.stringify([d.id, d.sizes, d.styleColor])).sort(),
  ]);
  const fingerprint = digest([
    sourceFingerprint,
    purchase,
    r.ps.map((p) => JSON.stringify([p.id, p.no, p.n, p.unit])).sort(),
  ]);
  const overseas = proposal.status === "overseas";
  const row: DemandRow = {
    ...proposal,
    orderId,
    key,
    style: r.style,
    name: r.name,
    color: r.color,
    contract: r.contract,
    spec: spec(r),
    unit: r.unit,
    version: 0,
    fingerprint,
    choices,
    ...(yards ? { yardsPerSpool: yards } : {}),
    received: r.incomplete ? null : sum(r.i),
    purchase,
    purchaseNos: [...new Set(r.ps.map((p) => p.no).filter(Boolean))],
    saved: null,
    quantity:
      issue && issue !== "单位不统一"
        ? null
        : amount(choices, proposal.recommended, purchase),
    status: overseas ? "overseas" : issue ? "blocked" : proposal.status,
    issue: issue ?? (proposal.status === "review" ? "待确认" : undefined),
  };
  if (issue) row.reason = issue + " · " + proposal.reason;
  return { material: r, row, sourceFingerprint };
}
function snapshot(
  row: DemandRow,
  selection: DemandSelection,
  quantity: number,
  fingerprint: string,
): SavedDemand {
  const label =
    selection.kind === "purchase"
      ? "按采购数量"
      : selection.kind === "lines"
        ? row.choices
            .filter((d) => selection.ids.includes(d.id))
            .map((d) => d.way + (d.part || "") + " #" + d.id)
            .join(" + ")
        : "";
  return {
    fingerprint,
    quantity,
    unit: row.unit,
    label,
    style: row.style,
    name: row.name,
    color: row.color,
    sourceIds: row.choices.map((d) => d.id),
    selection,
    reason: row.reason,
  };
}
export function decision(b: Basis, selection: DemandSelection) {
  const { row } = b;
  if (selection.kind === "undo" && row.saved) return null;
  const quantity = amount(row.choices, selection, row.purchase);
  if (
    quantity === null ||
    quantity < 0 ||
    !Number.isFinite(quantity) ||
    row.status === "overseas" ||
    (row.issue && row.issue !== "待确认")
  )
    throw new HttpError(
      400,
      "invalid_demand_selection",
      "请选择可核实、单位一致的需求记录",
    );
  return snapshot(
    row,
    selection,
    quantity,
    selection.kind === "purchase" ? row.fingerprint : b.sourceFingerprint,
  );
}
function apply(b: Basis, record: DecisionRecord | undefined) {
  const row = b.row;
  const approved = approvedPurchase(row.key);
  const saved = record
    ? record.value
    : approved
      ? {
          ...snapshot(row, { kind: "purchase" }, approved[0], approved[1]),
          unit: "千克",
          reason: "按已批准的历史采购量确认",
          sourceIds: row.choices
            .filter((d) => approved[2].includes(digest(d.id)))
            .map((d) => d.id),
        }
      : null;
  if (!saved && !record) return b;
  const revised = { ...row, saved, version: record?.version ?? 0 };
  if (saved) {
    const changed =
      saved.fingerprint !==
      (saved.selection.kind === "purchase"
        ? row.fingerprint
        : b.sourceFingerprint);
    revised.status = changed ? "changed" : "confirmed";
    revised.reason = changed
      ? "存在新需求或依据变更，保留上次确认值"
      : saved.label;
    revised.issue =
      row.status === "blocked"
        ? row.issue
        : changed || saved.unit !== row.unit
          ? "待确认"
          : undefined;
    revised.quantity = saved.unit === row.unit ? saved.quantity : null;
  }
  return { ...b, row: revised };
}

// The legacy display spec prefers composition, which can hide different
// ProductSpec values on independent requests. Never split a single request
// with inconsistent joins, or apply a historical group decision to each part.
function projectBasis(orderId: string, key: string, lines: Material[], rates: Rates): Projection {
  const merged = join(lines);
  if (merged.name !== "涤纶线" || merged.unitMixed ||
      !lines.every(line => line.d[0][spoolBasis] !== undefined))
    return basis(orderId, key, merged, rates);
  const sizes = new Map<number | null, Material[]>();
  for (const line of lines) {
    const size = yardsPerSpool(line) ?? null;
    const bucket = sizes.get(size) ?? [];
    bucket.push(line);
    sizes.set(size, bucket);
  }
  const showSize = (raw: Material, size: number | null | undefined) =>
    size && !raw.spec.includes("码")
      ? { ...raw, spec: [raw.spec, size + "码/个"].filter(Boolean).join(" · ") }
      : raw;
  const base = basis(orderId, key, showSize(merged, yardsPerSpool(merged)), rates);
  const variants = [...sizes].map(([size, rows]) =>
    basis(orderId, digest([key, "spool", size]), showSize(join(rows), size), rates));
  return { ...base, variants };
}

// Cache only the immutable, unconfirmed projection for one feed and rule set.
// Never cache an actor, order ownership or a team's saved decisions.
const cache = new WeakMap<GpsTrack, { signature: string; data: Projection[] }>();
export function demandView(
  records: DecisionRecord[],
  units: UnitRule[],
  colors?: Awaited<ReturnType<typeof readMaterialColors>>,
) {
  const rates = new Map(units.map((u) => [ruleKey(u), u]));
  const latest = new Map(records.map((t) => [t.orderId + ":" + t.key, t]));
  const version = digest(units.map((u) => [ruleKey(u), u.factor]));
  function entries(track: GpsTrack, orderId: string) {
    const signature = orderId + ":" + version;
    const hit = cache.get(track);
    if (hit?.signature === signature) return hit.data;
    const raw = materialsByTrack.get(track);
    if (!raw) return undefined;
    const groups = new Map<string, Material[]>();
    for (const r of raw) {
      const k = identity(track, r);
      const list = groups.get(k) ?? [];
      list.push(r);
      groups.set(k, list);
    }
    const data = [...groups].map(([key, list]) =>
      projectBasis(orderId, key, list, rates),
    );
    cache.set(track, { signature, data });
    return data;
  }
  function items(track: GpsTrack, orderId: string) {
    return entries(track, orderId)?.flatMap((b) => {
      const record = latest.get(orderId + ":" + b.row.key);
      // Preserve existing confirmations. Only use per-size identities when
      // the old key collides, or a formerly separate size has its own history.
      if (!b.variants || record?.value ||
          (b.variants.length === 1 && !latest.has(orderId + ":" + b.variants[0].row.key)))
        return apply(b, record);
      return b.variants.map(part => apply(part, latest.get(orderId + ":" + part.row.key)));
    });
  }
  function project(track: GpsTrack, orderId: string) {
    return items(track, orderId)?.map(({ material, row }) => {
      const { key, status, quantity, reason, issue } = row;
      const result = { ...material, demand: { key, status, quantity, reason, issue } };
      if (colors) {
        result.garment = garmentDetails(material, row, colors.get(orderId) ?? [],
          (from) => conversion(material, from, rates, row.yardsPerSpool));
      }
      return result;
    });
  }
  return { items, project };
}
export function unitSuggestions(tracks: GpsTrack[], rules: UnitRule[]) {
  const map = new Map(rules.map((u) => [ruleKey(u), u]));
  for (const t of tracks)
    for (const r of materialsByTrack.get(t) ?? []) {
      if (r.unitMixed || !r.unit) continue;
      for (const d of r.d) {
        const from = d.requestUnit || d.purchaseUnit;
        if (!from || from === r.unit) continue;
        const candidate = {
          kind: r.kind,
          name: r.name,
          from,
          to: r.unit,
          factor: null,
          version: 0,
          by: "",
          at: "",
        };
        if (!map.has(ruleKey(candidate)))
          map.set(ruleKey(candidate), candidate);
      }
    }
  return [...map.values()];
}
