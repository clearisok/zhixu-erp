import { createHash } from "node:crypto";
import type {
  GpsItem,
  GpsTrack,
  GpsSnapshot,
} from "../server/cargo/gps-source.ts";
import { matchContracts } from "../server/cargo/gps-view.ts";
import { lead } from "../server/cargo/tracking-values.ts";
import type { DataRows } from "./local-tables.ts";
import { by, calculate } from "./engine.ts";
import {
  type Input,
  type Material,
  type Order,
  plus,
  validDay,
  round,
} from "./model.ts";
import { defaults } from "./shipping.ts";
import { schedule } from "./schedule.ts";

export type Colour = { name: string; qty: number; due: string };
export type Candidate = {
  key: string;
  contract: string;
  style: string;
  brand: string;
  due: string;
  qty: number;
  colors: Colour[];
  lines: number;
  pending: number;
  available: number;
  issue: string;
  checkedAt: string | null;
};
export type RecordRow = { card: Candidate; track?: GpsTrack; internal: string };
export type Portfolio = {
  input: Input;
  catalog: Candidate[];
  selected: string[];
  split: boolean;
  orderAt: string;
  cargoAt: string;
};
const codes: Record<string, string> = {
  Sea: "海运",
  Land: "陆运",
  "Land quickly": "快陆",
  Express: "快递",
  Air: "空运",
};
const piece = new Set([
  "个",
  "条",
  "副",
  "对",
  "根",
  "套",
  "只",
  "张",
  "粒",
  "盒",
  "卷",
  "箱",
  "件",
  "枚",
  "包",
  "支",
]);
function problem(item: GpsItem) {
  if (
    item.stale ||
    item.blocked ||
    item.excluded ||
    item.mergeMember ||
    item.review ||
    item.batches.some((b) => b.review)
  )
    return "来源存在复核、例外或合并标记";
  if (item.need == null || item.need <= 0) return "缺少明确需求";
  if (!item.unit || item.unitConflict) return "单位缺失或冲突";
  if (!["自购", "客供", "海外代购", "厂供"].includes(item.supply))
    return "供料责任待核";
  if (
    item.outbound == null ||
    item.inbound == null ||
    item.outbound + 1e-6 < item.shipment
  )
    return "出入库或批次数量待核";
  if (item.batches.some((b) => !b.day)) return "出运日待核";
  return "";
}
function actionable(i: GpsItem) {
  return (
    !problem(i) &&
    i.supply === "自购" &&
    i.need! > i.shipment &&
    i.inbound! > Math.max(i.shipment, i.outbound!)
  );
}
function index(rows: DataRows, gps: GpsSnapshot) {
  const orders = new Map(rows.sales_orders.map((o) => [o.id, o]));
  const directory = new Map(
    rows.ainuoke_catalog_entries.map((c) => [c.source_id, c]),
  );
  const links = by(
    rows.sales_order_source_links.filter(
      (l) =>
        l.source_entity_type === "sales_contract" &&
        l.source_system === "ainuoke",
    ),
    (l) => l.sales_order_id!,
  );
  const colors = by(
    rows.ainuoke_sales_order_color_mirrors,
    (c) => c.sales_order_id!,
  );
  const heads = new Map(
    rows.ainuoke_material_order_heads.map((h) => [h.sales_order_id, h]),
  );
  const eligible = rows.ainuoke_sales_order_contract_mirrors
    .filter((m) => {
      const o = orders.get(m.sales_order_id),
        dir = directory.get(m.source_id),
        l = links.get(m.sales_order_id!);
      return (
        o?.creation_source === "ainuoke" &&
        ["draft", "active", "confirmed"].includes(o.lifecycle_state!) &&
        dir?.visible === "t" &&
        dir.source_lifecycle_state === "present" &&
        dir.sales_contract_no === m.sales_contract_no &&
        l?.length === 1 &&
        l[0].external_id === m.source_id &&
        l[0].sales_contract_no === m.sales_contract_no &&
        m.sales_contract_no &&
        m.source_id &&
        m.style_no &&
        validDay(m.contract_delivery_date ?? "") &&
        m.contract_delivery_date! >= gps.day
      );
    })
    .sort(
      (a, b) =>
        a.contract_delivery_date!.localeCompare(b.contract_delivery_date!) ||
        a.sales_contract_no!.localeCompare(b.sales_contract_no!),
    );
  const contracts = matchContracts(
    gps,
    eligible.map((m) => ({
      id: m.sales_order_id!,
      contract: m.sales_contract_no!,
      sourceId: m.source_id!,
    })),
  );
  const tracks = new Map(contracts.map((o) => [o.id, o.tracks]));
  return eligible.map((m, k): RecordRow => {
    const id = m.sales_order_id!,
      material = heads.get(id);
    const due = m.contract_delivery_date!,
      qty = Number(m.quantity);
    const lines = (colors.get(id) ?? [])
      .filter((c) => c.quantity !== null && +c.quantity > 0)
      .map((c) => ({
        name: c.color_name?.trim() ?? "",
        qty: Number(c.quantity),
        due: c.delivery_date || due,
      }));
    return catalogRecord(
      "C" + String(k + 1).padStart(3, "0"),
      m.sales_contract_no!,
      m.style_no!,
      m.inside_order_no ?? "",
      m.brand_name_snapshot ?? "",
      due,
      qty,
      lines,
      tracks.get(id),
      !!material?.run_id && !material.last_error_code,
    );
  });
}
export function catalogRecord(
  key: string,
  contract: string,
  style: string,
  internal: string,
  brand: string,
  due: string,
  qty: number,
  lines: Colour[],
  found?: GpsTrack[],
  current = true,
): RecordRow {
  const track = found?.length === 1 ? found[0] : undefined;
  const items = track?.items ?? [];
  const grouped = by(lines, (l) => JSON.stringify([l.name, l.due]));
  const palette = [...grouped.values()]
    .map((a) => ({ ...a[0], qty: a.reduce((n, c) => n + c.qty, 0) }))
    .sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name));
  const issue = !found
    ? "合同与来源未唯一匹配"
    : !track
      ? "多条追踪需核对归属"
      : !track.active || track.failed || !track.checkedAt || !current
        ? "来源更新待核"
        : track.style !== style
          ? "工厂款号不一致"
          : !items.length
            ? "无物料记录"
            : !Number.isSafeInteger(qty) ||
                qty <= 0 ||
                !palette.length ||
                palette.some(
                  (c) =>
                    !c.name || !Number.isSafeInteger(c.qty) || !validDay(c.due),
                ) ||
                palette.reduce((n, c) => n + c.qty, 0) !== qty
              ? "合同与颜色数量待核"
              : "";
  return {
    card: {
      key,
      contract,
      style,
      brand,
      due,
      qty,
      colors: palette,
      lines: items.length,
      pending: items.filter((i) => problem(i)).length,
      available: items.filter(actionable).length,
      issue,
      checkedAt: track?.checkedAt ?? null,
    },
    internal,
    track,
  };
}

function material(
  p: Input,
  item: GpsItem,
  id: string,
  parts: Order[],
  qty: number,
  groups: Map<string, string>,
) {
  const way = item.supply === "海外代购" ? "海外采购" : item.supply;
  const unit = item.unit,
    review = problem(item);
  const discrete =
    piece.has(unit) &&
    [
      item.need,
      item.inbound,
      item.outbound,
      item.extra,
      ...item.batches.map((b) => b.qty),
    ].every((n) => n == null || Number.isInteger(n));
  const m: Material = {
    id,
    name: item.name,
    kind: item.kind,
    supplier: item.supplier,
    unit,
    contracts: [parts[0].contract],
    color: item.color,
    spec: item.spec,
    way: ["厂供", "客供", "海外采购", "自购"].includes(way)
      ? (way as Material["way"])
      : undefined,
    review: review || undefined,
    purchase: item.purchase ?? undefined,
    quantum: discrete ? 1 : undefined,
  };
  p.materials.push(m);
  // This is a scenario for the entire initial order. It starts with no
  // additional stock, and no unobserved issues or consumption. Receipts
  // before the capture remain separate from the assumed opening balance.
  const first = item.batches.reduce(
    (a, b) => (b.day && b.day < a ? b.day : a),
    p.today,
  );
  const lot = { unit, material: id };
  p.events.push({
    ...lot,
    kind: "opening",
    qty: 0,
    id: id + "-O",
    date: first,
    evidence: "assumed",
  });
  for (const [kind, value] of [
    ["domestic", item.inbound],
    ["extra", item.extra],
  ] as const) {
    if (kind === "extra" && !value) continue;
    p.events.push({
      ...lot,
      kind,
      qty: value,
      date: p.today,
      id: id + "-" + kind,
      evidence: "aggregate",
    });
  }
  // GPS total outbound is inclusive of shipment allocations. Only the
  // unmatched remainder may reduce domestic free stock a second time.
  const unmatched = round((item.outbound ?? 0) - item.shipment);
  if (unmatched > 0)
    p.events.push({
      ...lot,
      kind: "dispatch",
      qty: unmatched,
      date: p.today,
      id: id + "-D",
      evidence: "aggregate",
    });
  for (const [j, b] of item.batches.entries()) {
    if (!b.day || !b.qty) continue;
    if (!groups.has(b.group)) groups.set(b.group, "G" + (groups.size + 1));
    const key = id + "-B" + (j + 1),
      future = b.day > p.today;
    p.events.push({
      ...lot,
      kind: future ? "reserve" : "ship",
      date: b.day,
      qty: b.qty,
      mode: codes[b.mode] || b.mode,
      eta: b.eta ?? undefined,
      id: key,
      invoice: b.invoice || undefined,
      cargoGroup: groups.get(b.group),
      abnormal: b.review,
      evidence: "cargo",
    });
    if (!future && !b.review && (b.arrived || b.undated))
      p.events.push({
        ...lot,
        kind: "receive",
        qty: b.qty,
        ref: key,
        id: key + "-R",
        date: b.arrived ?? p.today,
        evidence: b.undated ? "undated" : "cargo",
      });
  }
  const prep = lead(item.name);
  const stage = prep === 0 ? "包装" : item.kind === "面料" ? "裁剪" : "上线";
  // No material-to-garment colour join exists in this archive. Optional
  // pro-rata trials distribute cumulative demand, conserving even whole pieces.
  let done = 0,
    used = 0;
  for (const o of parts) {
    done += o.qty;
    const cumulative =
      done === qty
        ? (item.need ?? 0)
        : (discrete ? Math.round : round)(((item.need ?? 0) * done) / qty);
    const amount = round(cumulative - used);
    used = cumulative;
    if (!amount && item.need && parts.length > 1) continue;
    p.usage.push({
      material: id,
      order: o.id,
      stage,
      prep,
      applicable: o.qty,
      confirmed: item.need === null ? undefined : amount,
      original: item.need === null ? undefined : amount,
      source: id + "-" + o.id,
      process:
        parts.length > 1 ? "合同需求按色量比例试分" : "合同需求按订单量反推",
    });
  }
}
const capacity = 1000;
export function prepare(
  key: string,
  list: RecordRow[],
  gps: GpsSnapshot,
  week: number[],
  split: boolean,
  calendar?: { off: string[]; on: string[] },
): Input {
  const groups = Array.from({ length: 3 }, (_, i) => ({
    id: "试排" + (i + 1) + "组",
    priority: i + 1,
    capacity,
    week,
    off: [...(calendar?.off ?? [])],
    on: [...(calendar?.on ?? [])],
    site: calendar ? "Next 试排" : "本机副本",
  }));
  const p: Input = {
    version: key,
    updated: gps.capturedAt,
    today: gps.day,
    policy: "交期优先",
    basis: "expected",
    orders: [],
    groups,
    segments: [],
    usage: [],
    events: [],
    materials: [],
    shipping: defaults(),
  };
  const jobList = [];
  const cargoGroups = new Map<string, string>();
  for (const { card: c, internal, track } of list) {
    const palette = split
      ? c.colors
      : [
          {
            name:
              c.colors.length > 1
                ? c.colors.length + " 色合单"
                : c.colors[0].name,
            qty: c.qty,
            due: c.due,
          },
        ];
    const parts = palette.map(
      (v, j): Order => ({
        id: c.key + "-" + String(j + 1).padStart(2, "0"),
        contract: c.contract,
        style: c.style,
        brand: c.brand,
        internal: internal || c.contract,
        color: v.name,
        due: v.due,
        qty: v.qty,
        total: c.qty,
        done: 0,
        priority: p.orders.length + j + 1,
      }),
    );
    p.orders.push(...parts);
    track!.items.forEach((m, i) =>
      material(
        p,
        m,
        c.key + "-M" + String(i + 1).padStart(2, "0"),
        parts,
        c.qty,
        cargoGroups,
      ),
    );
    // Plan backwards from the contract, leaving two calendar days for handoff.
    // The scheduler still enforces actual weekday exceptions and queue capacity.
    const days = parts.reduce((n, o) => n + Math.ceil(o.qty / capacity), 0);
    let target = plus(parts[0].due, -2),
      remaining = days;
    while (target > gps.day && remaining > 0) {
      if (
        calendar?.on.includes(target) ||
        (week.includes(new Date(target).getUTCDay()) &&
          !calendar?.off.includes(target))
      )
        remaining--;
      if (remaining) target = plus(target, -1);
    }
    jobList.push({ parts, target: target < gps.day ? gps.day : target });
  }
  const next = groups.map(() => gps.day);
  for (const { parts, target } of jobList.sort(
    (a, b) =>
      a.target.localeCompare(b.target) ||
      a.parts[0].due.localeCompare(b.parts[0].due),
  )) {
    const idx = next.indexOf([...next].sort()[0]);
    for (const o of parts)
      p.segments.push({
        id: "S-" + o.id,
        mode: "capacity",
        group: groups[idx].id,
        order: o.id,
        qty: o.qty,
        start: target,
      });
    const slots = schedule(p).slots.filter((s) => s.group === groups[idx].id);
    next[idx] = plus(slots.at(-1)!.date, 1);
  }
  return p;
}
function examples(usable: RecordRow[], gps: GpsSnapshot, week: number[]) {
  const selected = new Set<RecordRow>();
  const add = (r?: RecordRow) => {
    if (r) selected.add(r);
  };
  const clean = usable.filter((r) => !r.card.pending);
  const candidates = clean.filter((r) => r.card.available);
  const covered = clean.filter((r) =>
    r.track!.items.every((i) => i.shipment >= i.need!),
  );
  add(clean[0]);
  covered.slice(0, 2).forEach(add);
  const partial = clean
    .filter((r) => r.track!.items.every((i) => i.shipment > 0))
    .filter((r) => {
      const planned = prepare("trial", [r], gps, week, false);
      const { executed, plan } = calculate(planned).summary[0];
      return executed !== null && executed > 0 && executed < plan;
    });
  partial.slice(0, 2).forEach(add);
  candidates
    .sort((a, b) => b.card.available - a.card.available)
    .slice(0, 3)
    .forEach(add);
  add(usable.find((r) => r.card.available && r.card.pending));
  add(usable.find((r) => r.card.available && r.card.qty >= 10000));
  for (const r of clean) if (selected.size < 10) add(r);
  for (const r of usable) if (selected.size < 10) add(r);
  return [...selected].slice(0, 10).map((r) => r.card.key);
}
export function buildCatalog(
  rows: DataRows,
  gps: GpsSnapshot,
  orderAt: string,
  identity: string,
) {
  const enabled = rows.production_calendars.filter((c) => c.enabled === "t");
  if (
    enabled.length !== 1 ||
    !/^\{[0-6](,[0-6])*\}$/.test(enabled[0].working_weekdays ?? "")
  )
    throw Error("工作日历待核");
  const week = enabled[0].working_weekdays!.slice(1, -1).split(",").map(Number);
  const records = index(rows, gps),
    usable = records.filter((r) => !r.card.issue);
  const defaults = examples(usable, gps, week);
  const catalog = records.map((r) => r.card);
  function select(keys = defaults, split = false): Portfolio {
    const ids = new Set(keys);
    const list = usable.filter((r) => ids.has(r.card.key));
    if (
      !keys.length ||
      keys.length > 12 ||
      ids.size !== keys.length ||
      list.length !== keys.length
    )
      throw Error("选单无效");
    const hash = createHash("sha256")
      .update(JSON.stringify([identity, list.map((r) => r.card.key), split]))
      .digest("hex")
      .slice(0, 16);
    const input = prepare(
      "LOCAL-" + gps.day + "-" + hash,
      list,
      gps,
      week,
      split,
    );
    return {
      catalog,
      input,
      orderAt,
      cargoAt: gps.capturedAt,
      selected: list.map((r) => r.card.key),
      split,
    };
  }
  return { select };
}
export type Catalog = ReturnType<typeof buildCatalog>;
