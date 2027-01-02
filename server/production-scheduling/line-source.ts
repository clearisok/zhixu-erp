import { withdrawnByNext } from "../ainuoke-source/cancellation-policy.js";
import type { PoolClient } from "pg";
import type { Group, Line, Plan, Seed } from "../../features/production-scheduling/line-types.js";
import { factoryDate } from "../../features/production-scheduling/line-board-display.js";
import { readMaterialColors } from "../cargo/material-colors.js";
import { boardFinishJoin, listPlanGroups, listPlanOrders, type PlanOrderSummary, readPlanOrderSummaries } from "./read-model.js";
import { planFail, planHash } from "./repository.js";

export type Binding = { aid: string; version: number; execution: number };
export type Bindings = Record<number, Binding>;
export type Native = {
  aid: string;
  oid: string;
  gid: string;
  seq: number;
  q: string;
  daily: string;
  start: string;
  end: string;
  status: string | null;
  completed: string | null;
  finished: boolean;
  actualStart: string | null;
  actualEnd: string | null;
  version: number;
  execution: number;
};
const integer = (s: string | null) => s !== null && /^\d+(?:\.0+)?$/.test(s) && Number.isSafeInteger(Number(s));
// Numeric handles exist only in the board. Never treat a client-supplied handle as a UUID.
const handle = (uuid: string) => 1 + Number.parseInt(planHash(uuid).slice(0, 11), 16);
const initialNext = 2 ** 45;
function rateKeys(o: PlanOrderSummary) {
  const customer = o.customerName || o.brandName;
  if (!customer) return [];
  return [o.factoryStyleNo, o.styleNo].flatMap((style, i) =>
    style ? [JSON.stringify([customer, o.brandName, i, style])] : [],
  );
}
const rate = (n: number) => (Number.isFinite(n) && n > 0 && n <= 100000 ? Math.ceil(n) : 0);

export async function nativeRows(c: PoolClient, groups: string[]) {
  return (
    await c.query<Native>(
      `SELECT a.id aid,a.sales_order_id oid,a.production_group_id gid,
    a.queue_sequence::float8 seq,a.planned_quantity::text q,a.daily_output_snapshot::text daily,
    a.planned_start_date::text start,a.planned_end_date::text "end", a.version,
    finish.revision IS NOT NULL AS finished,e.status,e.completed_quantity::text completed,e.actual_start_date::text "actualStart",
    e.actual_completed_date::text "actualEnd",coalesce(e.version,0) execution
    FROM production_schedule_assignments a LEFT JOIN production_schedule_executions e ON e.assignment_id=a.id
    ${boardFinishJoin}
    WHERE a.production_group_id=ANY($1::uuid[]) AND a.status='planned'
      AND NOT EXISTS(SELECT 1 FROM sales_orders so WHERE so.id=a.sales_order_id AND ${withdrawnByNext("so")})
      -- A legacy zero placeholder stays in the native ledger, not the capacity queue.
      AND (a.planned_quantity>0 OR e.completed_quantity>0)
    ORDER BY a.production_group_id,a.queue_sequence,a.created_at,a.id`,
      [groups],
    )
  ).rows;
}
export async function boardSource(c: PoolClient, old?: { live: Plan; bindings: Bindings }) {
  const common = { search: "", limit: 2147483647, offset: 0 };
  const directory = (await listPlanGroups(c, { ...common, kind: "groups", status: "relevant" })).items;
  const used = new Set<number>();
  const groups: Group[] = [];
  // Preserve queue identities across sort/name changes and include empty enabled groups.
  for (const g of [...directory].sort(
    (a, b) => Number(!!old?.live.groups.some((t) => t.home === b.id)) - Number(!!old?.live.groups.some((t) => t.home === a.id)),
  )) {
    if (!g.resourcesEnabled && !g.assignmentCount) continue;
    const prior = old?.live.groups.find((t) => t.home === g.id);
    let groupNo = prior?.groupNo || Number(g.name.match(/^\s*(\d+)\s*组?\s*$/)?.[1]) || 1;
    if (!Number.isSafeInteger(groupNo)) groupNo = 1;
    while (used.has(groupNo)) groupNo++;
    used.add(groupNo);
    groups.push({ groupNo, home: g.id, name: g.name, disabled: !g.resourcesEnabled });
  }
  groups.sort((a, b) => a.groupNo - b.groupNo);
  const orders = (await listPlanOrders(c, { ...common, kind: "orders", allocation: "all" })).items;
  const native = await nativeRows(
    c,
    groups.map((g) => g.home),
  );
  const active = new Set(native.map((r) => r.oid));
  // An old order can become ineligible while its queue history still exists.
  const known = new Set(orders.map((o) => o.id));
  const historical = await readPlanOrderSummaries(
    c,
    [...active].filter((id) => !known.has(id)),
  );
  orders.push(...Object.values(historical));
  const eligible = orders.filter((o) => active.has(o.id) || Number(o.remainingQuantity) > 0);
  const ids = eligible.map((o) => o.id);
  const colors = await readMaterialColors(c, ids);
  const deliveries = new Map<string, { date: string; qty: number }[]>();
  for (const { oid, date, qty } of (
    await c.query<{ oid: string; date: string; qty: number }>(
      `
    SELECT sales_order_id oid, delivery_date::text date, quantity::float8 qty
    FROM sales_order_delivery_plans WHERE sales_order_id=ANY($1::uuid[]) AND voided_at IS NULL
    AND delivery_date IS NOT NULL AND quantity>0 ORDER BY delivery_date,id`,
      [ids],
    )
  ).rows) {
    const list = deliveries.get(oid) ?? [];
    list.push({ date, qty });
    deliveries.set(oid, list);
  }
  const byGroup = new Map(groups.map((g) => [g.home, g]));
  const byOrder = new Map(orders.map((o) => [o.id, o]));
  const previous = new Map(old?.live.slots.map((l) => [l.id, l]));
  const links = new Map(Object.entries(old?.bindings ?? {}).map(([k, b]) => [b.aid, Number(k)]));
  const bindings: Bindings = {},
    lines: Line[] = [];
  const histories = new Map<string, number[]>(),
    assigned = new Map<string, number>();
  const first = new Map<string, Native>();
  for (const a of native) {
    const o = byOrder.get(a.oid);
    if (!o || !integer(a.q) || (a.completed !== null && !integer(a.completed)))
      return planFail(409, "board_native_inconsistent");
    const id = links.get(a.aid) ?? handle(a.aid),
      prior = previous.get(id);
    if (bindings[id]) return planFail(409, "board_identity_conflict");
    const link = { aid: a.aid, version: a.version, execution: a.execution };
    bindings[id] = link;
    const done = a.status === "completed",
      completed = Number(a.completed);
    const q = done ? completed : Math.max(completed, Number(a.q));
    const daily = rate(Number(a.daily));
    if (daily)
      for (const style of rateKeys(o)) {
        const list = histories.get(style) ?? [];
        list.push(daily);
        histories.set(style, list);
      }
    const gap = done && a.finished ? Math.max(0, Number(a.q) - completed) : 0;
    assigned.set(a.oid, (assigned.get(a.oid) ?? 0) + q + gap);
    first.set(a.oid, a);
    if (prior && old?.bindings[id]?.version === a.version && old.bindings[id].execution === a.execution) {
      lines.push(prior);
      continue;
    }
    const start = a.actualStart || a.start,
      end = a.actualEnd || a.end;
    lines.push({
      id,
      order: handle(a.oid),
      group: byGroup.get(a.gid)!.groupNo,
      q,
      completed,
      daily,
      start,
      end: end < start ? start : end,
      ...(gap ? { original: Number(a.q), endDifference: gap } : {}),
      state: done ? (q || a.finished ? "done" : "paused") : a.status ? "online" : "planned",
      ...(a.status ? { actualStart: start } : {}),
      ...(done ? { actualEnd: end } : {}),
      ...(a.status && completed ? { reportedThrough: a.actualEnd || start } : {}),
      ...(Number(a.daily) !== daily ? { estimated: true } : {}),
    });
  }
  const rows: Seed[] = [];
  for (const o of eligible) {
    const a = first.get(o.id);
    if (!integer(o.quantity) || !integer(o.accountedQuantity) || !Number(o.quantity)) {
      if (a) return planFail(409, "board_native_inconsistent");
      continue;
    }
    const parts = (colors.get(o.id) ?? []).map(({ name, pieces }) => ({ name, qty: pieces }));
    const history = (
      rateKeys(o)
        .map((key) => histories.get(key))
        .find((list) => list?.length) ?? []
    ).sort((x, y) => x - y);
    const daily = rate(Number(a?.daily)) || history[Math.floor(history.length / 2)] || 0;
    const home = byGroup.get(a?.gid || "") ?? groups.find((g) => !g.disabled);
    const q = Number(o.quantity),
      reserved = Number(o.accountedQuantity) - (assigned.get(o.id) ?? 0);
    rows.push({
      j: handle(o.id),
      oid: o.id,
      aid: a?.aid ?? null,
      version: o.planVersion,
      home: home?.home ?? "",
      groupNo: home?.groupNo ?? 0,
      gid: a?.gid ?? "",
      seq: a?.seq ?? 0,
      locked: !!a?.status,
      explicitState: true,
      start: a?.start || "",
      end: a?.end || "",
      days: 0,
      daily: daily || null,
      p: daily,
      estimated: !a,
      q,
      reserved,
      frozen: !o.eligible,
      d: o.factoryStyleNo || o.styleNo || o.orderNo,
      c: o.brandName || o.customerName || "",
      contract: o.contractNo || o.orderNo,
      refs: o.contractNo ? [{ con: o.contractNo, so: o.orderNo }] : [],
      color: parts.map((x) => x.name).join("、"),
      colorPlan: { qty: q, shared: false, parts },
      n: o.deliveryDate || "",
      batches: deliveries.get(o.id) ?? [],
      stock: { qty: "", next: "" },
    });
  }
  if (new Set(rows.map((r) => r.j)).size !== rows.length) return planFail(409, "board_identity_conflict");
  const live: Plan = {
    groups,
    slots: lines,
    next: old?.live.next ?? initialNext,
    stocks: old?.live.stocks ?? {},
    urgent: old?.live.urgent ?? [],
    supply: old?.live.supply ?? {},
    cleared: old?.live.cleared ?? {},
  };
  // Preserve inter-group insertion order. Native queues only order their own lines.
  if (old && planHash(bindings) === planHash(old.bindings)) live.slots = old.live.slots;
  const source = planHash({ day: factoryDate(), rows, native, directory });
  return { rows, live, bindings, source, native };
}
