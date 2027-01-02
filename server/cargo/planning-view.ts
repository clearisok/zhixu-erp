import { freightQuantities } from "./tracking-values.js";
import type { GpsBatch } from "./gps-source.js";
import type { PoolClient } from "pg";
import {
  catalogRecord,
  prepare,
  type Colour,
  type Portfolio,
} from "../../planning/local-catalog.ts";
import { validDay } from "../../planning/model.ts";
import { HttpError } from "../http/errors.js";
import {
  effectiveOrderJoins,
  sourceOwnerSql,
} from "../sales-orders/effective-order-sql.js";
import type { OwnedContract } from "./contract-scope.js";
import { digest } from "./demand-exceptions.js";
import type { readDemandView } from "./demand-routes.js";
import type { GpsSnapshot, GpsTrack, GpsItem } from "./gps-source.js";
import type { Linked } from "./shipment-scope.js";
import { allocationId, shipped, sum, type Material } from "./tracking-values.js";

export async function readPlanningScope(c: PoolClient) {
  const { rows: calendars } = await c.query<{ id: string; week: number[] }>(
    "SELECT id, working_weekdays AS week FROM production_calendars WHERE enabled",
  );
  if (calendars.length !== 1 || !calendars[0].week.length)
    throw new HttpError(409, "planning_calendar", "需要唯一启用的工作日历");
  const { rows: days } = await c.query<{ day: string; work: boolean }>(
    "SELECT exception_date::text AS day, exception_type='working' AS work FROM production_calendar_exceptions WHERE calendar_id=$1 ORDER BY exception_date",
    [calendars[0].id],
  );
  const { rows } = await c.query<
    Colour & { id: string; source: string; contract: string }
  >(`
    SELECT so.id::text id, m.source_id AS source, m.sales_contract_no AS contract, trim(d.color_name) AS name,
      d.quantity::float8 qty, coalesce(d.delivery_date,m.contract_delivery_date)::text due
    FROM sales_orders so ${effectiveOrderJoins(true)}
    JOIN ainuoke_sales_order_contract_mirrors m ON m.sales_order_id=${sourceOwnerSql(true)}
    JOIN ainuoke_sales_order_color_mirrors d ON d.sales_order_id=m.sales_order_id
    WHERE attribution.effective_order_id=so.id AND d.quantity>0
    AND EXISTS(SELECT 1 FROM ainuoke_catalog_entries e WHERE e.source_id=m.source_id AND e.sales_contract_no=m.sales_contract_no AND e.visible AND e.source_lifecycle_state='present')
    ORDER BY so.id,d.delivery_date,d.color_name`);
  const colors = new Map<string, Colour[]>();
  for (const r of rows) {
    const k = digest([r.id, r.source, r.contract]);
    const a = colors.get(k) ?? [];
    a.push({ name: r.name, qty: r.qty, due: r.due });
    colors.set(k, a);
  }
  return {
    colors,
    week: calendars[0].week.map(Number),
    on: days.filter((d) => d.work).map((d) => d.day),
    off: days.filter((d) => !d.work).map((d) => d.day),
  };
}

// V5 groups can contain several source demands. Carry one balance per effective
// material, and join its shipment events by allocation, never by invoice.
function projectedTrack(t: GpsTrack, materials: Material[]): GpsTrack {
  const lots = new Map(
    t.items.flatMap((m) => m.batches.map((b) => [b.id, b] as const)),
  );
  const used = new Set<string>();
  const items = materials.map((m): GpsItem => {
    const ways = [
      ...new Set(m.d.map((d) => d.way).filter((w) => w !== "厂供")),
    ];
    const batches = m.b.flatMap((b) => {
      const key = b[allocationId],
        lot = key && lots.get(key);
      if (!lot || !key || used.has(key)) return [];
      used.add(key);
      return [
        {
          ...lot,
          review:
            lot.review ||
            b.review ||
            !shipped(b) ||
            m.unit !== b.unit ||
            !b.count ||
            b.n !== lot.qty,
        },
      ];
    });
    const review = !!(
      m.incomplete ||
      m.demand?.issue ||
      !m.demand ||
      m.b.length !== batches.length ||
      ways.length > 1
    );
    return {
      id: m.id,
      name: m.name,
      kind: m.kind,
      color: m.color,
      spec: m.spec,
      supplier: m.supplier,
      supply: ways[0] ?? "厂供",
      unit: m.unit,
      need: m.demand?.quantity ?? null,
      purchase: sum(m.ps),
      inbound: sum(m.i),
      extra: null,
      outbound: sum(m.o),
      shipment: sum(m.b),
      excluded: false,
      blocked: review,
      stale: false,
      unitConflict: !!(m.unitMixed || m.unitStatus),
      review,
      accepted: null,
      mergeMember: false,
      batches: batches.flatMap((b):GpsBatch[]=>{
        if (b.freightParts?.length && !b.freightHeld)
          return freightQuantities(b.qty,b.freightParts).map(p=>({...b,day:b.issueDay||b.day,qty:p.n,arrived:p.day||null,arrivalSource:p.day?"manual":undefined}));
        return [b.arrivalSource==="eta"?{...b,arrived:null}:b];
      }),
    };
  });
  return { ...t, items, failed: t.failed || used.size !== lots.size };
}
export function planningView(
  s: GpsSnapshot,
  rows: OwnedContract[],
  linked: Linked,
  scope: Awaited<ReturnType<typeof readPlanningScope>>,
  demand: Awaited<ReturnType<typeof readDemandView>>,
  query: URLSearchParams,
): Portfolio {
  const byId = new Map(linked.map((o) => [o.id, o.tracks]));
  const records = rows
    .flatMap((o) => {
      const hash = digest([o.id, o.sourceId, o.contract]);
      const colors = scope.colors.get(hash);
      if (
        !colors ||
        !o.style ||
        !o.due ||
        !validDay(o.due) ||
        o.due < s.day ||
        !["草稿", "执行中", "已确认"].includes(o.status)
      )
        return [];
      const tracks = byId
        .get(o.id)
        ?.map((t) => projectedTrack(t, demand.project(t, o.id) ?? []));
      return [
        catalogRecord(
          "C" + hash.slice(0, 16),
          o.contract,
          o.style,
          o.factoryStyle,
          o.brand,
          o.due,
          o.quantity ?? 0,
          colors,
          tracks,
        ),
      ];
    })
    .sort(
      (a, b) =>
        a.card.due.localeCompare(b.card.due) ||
        a.card.contract.localeCompare(b.card.contract),
    );
  const usable = records.filter((r) => !r.card.issue && r.card.lines <= 500);
  const first = usable.find((r) => !r.card.pending) ?? usable[0];
  if (!first)
    throw new HttpError(
      409,
      "planning_scope",
      "当前没有符合试排条件的在执行合同，请核对颜色数量和物料来源",
    );
  const selected = query.get("set")?.split(",") ?? [first.card.key];
  const split = query.get("split") === "1";
  const list = usable.filter((r) => selected.includes(r.card.key));
  if (
    !list.length ||
    list.length !== selected.length ||
    selected.length > 12 ||
    new Set(selected).size !== selected.length
  )
    throw new HttpError(400, "planning_selection", "选单已失效，请重新选单");
  if (
    list.reduce((n, r) => n + r.card.lines, 0) > 500 ||
    (split &&
      (list.reduce((n, r) => n + r.card.colors.length, 0) > 100 ||
        list.reduce((n, r) => n + r.card.colors.length * r.card.lines, 0) >
          1000))
  )
    throw new HttpError(400, "planning_limit", "请减少试排合同或颜色数量");
  const version =
    "NEXT-" +
    s.day +
    "-" +
    digest([s.capturedAt, list, split, scope.week, scope.off, scope.on]).slice(
      0,
      16,
    );
  const input = prepare(version, list, s, scope.week, split, scope);
  const sourceIds = new Map(rows.map((o) => [o.contract, o.id]));
  for (const o of input.orders) o.sourceOrderId = sourceIds.get(o.contract);
  return {
    input,
    selected,
    split,
    catalog: records.map((r) => r.card),
    cargoAt: s.capturedAt,
    orderAt: new Date().toISOString(),
  };
}
