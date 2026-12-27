import type {
  Assignment,
  OrderTrackingRead,
  PlanGroupRow,
  PlanOrderRead,
  PlanOrderSummary,
  PlanResources,
  productionPlanClient,
} from "../features/production-scheduling/server/production-plan-client.ts";
import { demoOrders } from "./demo-orders.ts";
import { by, type Result } from "./engine.ts";
import type { Input } from "./model.ts";

type Reads = Pick<
  typeof productionPlanClient,
  | "groups"
  | "orders"
  | "queue"
  | "order"
  | "history"
  | "executionHistory"
  | "orderTracking"
  | "orderTrackingHistory"
>;

function lookup<T>(map: Map<string, T>, id: string) {
  const row = map.get(id);
  if (!row) throw new Error("本地试算中找不到记录 " + id);
  return row;
}

function read<T>(current: (() => boolean) | undefined, value: T) {
  if (current && !current()) throw new Error("试算页面已切换");
  return structuredClone(value);
}

function page<T>(
  rows: T[],
  { offset, limit }: { offset: number; limit: number },
) {
  const items = rows.slice(offset, offset + limit);
  return {
    items,
    offset,
    limit,
    total: rows.length,
    hasMore: offset + items.length < rows.length,
  };
}

function matches(search: string, fields: (string | null | undefined)[]) {
  const text = fields.join(" ").toLowerCase();
  return search
    .toLowerCase()
    .trim()
    .split(/\s+/u)
    .every((token) => text.includes(token));
}

const quantity = (rows: Assignment[]) =>
  rows.reduce((sum, a) => sum + Number(a.plannedQuantity), 0);
const resource = (id: string, name = id) => ({ id, name, version: 1 });

// One local snapshot, with the same contract IDs as the order and cargo views.
// Keep the production client type-only: there is no network or command fallback.
export function demoQueue(p: Input, r: Result): Reads {
  const contracts = demoOrders(p);
  const byContract = new Map(contracts.map((o) => [o.salesContractNo, o.id]));
  const lines = by(p.orders, (o) => o.contract);
  const byLine = new Map(p.orders.map((o) => [o.id, o]));
  const workshops = new Map(p.groups.map((g) => [g.id, g.workshop]));
  const risks = new Map(r.summary.map((s) => [s.order, s.risk]));
  const windows = by(r.rows, (row) => row.segment);
  const assignments = new Map<string, Assignment>();
  const queues = new Map<string, Assignment[]>();
  const resources: PlanResources = {};
  const groups: PlanGroupRow[] = [];
  const time = r.time;
  const inGroup = by(p.segments, (s) => s.group);

  for (const group of p.groups) {
    const { id } = group,
      external = group.type === "外发";
    const key = "demo:" + id,
      site = group.site || "未指定厂区";
    const calendar = id + "工作日历";
    resources[key] = external
      ? { executionType: "outsource", factory: resource(id) }
      : {
          executionType: "internal",
          group: resource(id),
          site: resource(site),
          calendar: resource(calendar),
        };
    const queue: Assignment[] = [];
    for (const segment of inGroup.get(id) ?? []) {
      const days = windows.get(segment.id);
      if (!days?.length) continue; // Invalid/unscheduled input has no production window.
      const line = lookup(byLine, segment.order);
      const orderId = byContract.get(line.contract);
      if (!orderId) continue;
      days.sort((a, b) => a.date.localeCompare(b.date));
      const qty = days.reduce((sum, d) => sum + d.qty, 0);
      const start = days[0].date;
      const item: Assignment = {
        id: segment.id,
        orderId,
        version: 1,
        executionType: external ? "outsource" : "internal",
        productionGroupId: external ? null : id,
        outsourceFactoryId: external ? id : null,
        colorId: line.id,
        colorNameSnapshot: line.color,
        plannedQuantity: String(qty),
        durationMode: "workdays",
        dailyOutputSnapshot: String(Math.ceil(qty / days.length)),
        requiredWorkdays: days.length,
        dateMode: external || segment.locked ? "manual_fixed" : "auto_queue",
        plannedStartDate: start,
        firstProductionDate: start,
        plannedEndDate: days[days.length - 1].date,
        nonWorkingDayCount: null,
        queueSequence: null,
        resourceSnapshotHash: key,
        status: "planned",
        remark: [line.po, line.color, line.size, line.body, risks.get(line.id)]
          .filter(Boolean)
          .join(" · "),
        createdBy: "demo",
        updatedBy: "demo",
        createdAt: time,
        updatedAt: time,
      };
      assignments.set(item.id, item);
      queue.push(item);
    }
    queue.sort((a, b) => a.plannedStartDate.localeCompare(b.plannedStartDate));
    if (!external)
      queue.forEach((a, i) => {
        a.queueSequence = i + 1;
      });
    queues.set(id, queue);
    const plan = String(quantity(queue));
    groups.push({
      ...resource(id),
      shortName: id,
      enabled: true,
      queueVersion: 1,
      assignmentCount: queue.length,
      pendingAssignmentCount: queue.length,
      plannedQuantity: plan,
      completedQuantity: "0",
      outstandingPlannedQuantity: plan,
      headAssignmentId: queue[0]?.id ?? null,
      headOrderId: queue[0]?.orderId ?? null,
      plannedThroughDate:
        queue
          .map((a) => a.plannedEndDate)
          .sort()
          .pop() ?? null,
      siteName: site,
      calendarName: calendar,
      resourcesEnabled: true,
      canCreate: false,
    });
  }
  const byOrder = by([...assignments.values()], (a) => a.orderId);
  const getResources = (rows: Assignment[]): PlanResources =>
    Object.fromEntries(
      rows.map((a) => [
        a.resourceSnapshotHash,
        resources[a.resourceSnapshotHash],
      ]),
    );
  const details = new Map<string, PlanOrderRead>();
  const tracking = new Map<string, OrderTrackingRead>();
  const orders: PlanOrderSummary[] = [];
  for (const contract of contracts) {
    const { id, orderNo, quantity: total, lifecycleState } = contract;
    const parts = lookup(lines, contract.salesContractNo!);
    const rows = byOrder.get(id) ?? [];
    // The solver plans the outstanding work. Previously completed quantities
    // are order facts, never new group executions or forecast output.
    const plan = quantity(rows);
    const done = parts.reduce((sum, o) => sum + o.done, 0);
    const accounted = plan + done;
    const known =
      total !== null &&
      parts.every((o) => Number.isSafeInteger(o.done) && o.done >= 0);
    const summary: PlanOrderSummary = {
      id,
      orderNo,
      lifecycleState,
      effectiveOrderId: id,
      businessType: "unclassified",
      planVersion: 1,
      assignmentCount: rows.length,
      eligible: false,
      quantity: total === null ? null : String(total),
      plannedQuantity: String(plan),
      completedQuantity: String(done),
      outstandingPlannedQuantity: String(plan),
      accountedQuantity: String(accounted),
      remainingQuantity: known ? String(Math.max(total - accounted, 0)) : null,
      overassignedQuantity: known
        ? String(Math.max(accounted - total, 0))
        : null,
      allocationState: !known
        ? "unknown"
        : accounted > total
          ? "overassigned"
          : accounted === total
            ? "allocated"
            : accounted === 0
              ? "unassigned"
              : "partial",
      styleNo: contract.styleNo,
      factoryStyleNo: contract.styleNo,
      customerName: parts[0].customer ?? null,
      brandName: contract.brandName || null,
      contractNo: contract.salesContractNo,
      deliveryDate: contract.contractDeliveryDate,
      customerReference:
        parts
          .map((o) => o.po)
          .filter(Boolean)
          .join(" / ") || null,
    };
    orders.push(summary);
    details.set(id, {
      summary,
      assignments: rows,
      resources: getResources(rows),
      order: {
        id,
        orderNo,
        planVersion: 1,
        deliveryPlans: [],
        colors: parts.map((o) => ({
          id: o.id,
          colorName: o.color,
          quantity: String(o.qty),
          ambiguous: false,
        })),
      },
      executions: {},
      deliveryCoverage: null,
      canCreate: false,
      canEdit: false,
      canComplete: false,
    });
    const notes = parts.map((o) =>
      [o.color, o.size, risks.get(o.id)].filter(Boolean).join(" · "),
    );
    tracking.set(id, {
      order: {
        id,
        orderNo,
        version: 1,
        lifecycleState,
        identity: {
          originalOrderId: id,
          effectiveOrderId: id,
          attributionChangeId: null,
          attributionVersion: 0,
          historicalDuplicate: false,
        },
      },
      canEdit: false,
      currentHub: null,
      tracking: {
        id: "demo:" + id,
        orderId: id,
        version: 1,
        supplyHubId: null,
        hubSnapshot: null,
        createdAt: time,
        updatedAt: time,
        remark: "本地试算 · " + notes.join("；"),
      },
    });
  }
  orders.sort(
    (a, b) =>
      (a.deliveryDate ?? "~").localeCompare(b.deliveryDate ?? "~") ||
      a.orderNo.localeCompare(b.orderNo),
  );
  const summaries = (ids: string[]) =>
    Object.fromEntries(ids.map((id) => [id, lookup(details, id).summary]));
  const snapshot = (id: string) => ({
    version: 1,
    requestId: "demo:" + id,
    operationId: "demo:" + id,
    recordedAt: time,
  });
  const end = { hasMore: false, nextOffset: null };
  return {
    async groups(q, current) {
      const result = page(
        groups.filter(
          (g) =>
            q.status !== "disabled" &&
            matches(q.search, [
              g.name,
              g.siteName,
              g.calendarName,
              workshops.get(g.id),
            ]),
        ),
        q,
      );
      return read(current, {
        ...result,
        ordersById: summaries(
          result.items.flatMap((g) => (g.headOrderId ? [g.headOrderId] : [])),
        ),
      });
    },
    async orders(q, current) {
      return read(
        current,
        page(
          orders.filter(
            (o) =>
              (q.allocation === "all" ||
                q.allocation === o.allocationState ||
                (q.allocation === "remaining" &&
                  Number(o.remainingQuantity) > 0)) &&
              matches(q.search, [
                o.id,
                o.orderNo,
                o.styleNo,
                o.customerName,
                o.brandName,
                o.contractNo,
                o.customerReference,
              ]),
          ),
          q,
        ),
      );
    },
    async queue(id, current) {
      const rows = lookup(queues, id);
      return read(current, {
        groupId: id,
        group: { ...resource(id), enabled: true },
        version: 1,
        assignments: rows,
        executions: {},
        resources: getResources(rows),
        ordersById: summaries(rows.map((a) => a.orderId)),
      });
    },
    async order(id, current) {
      return read(current, lookup(details, id));
    },
    async orderTracking(id, current) {
      return read(current, lookup(tracking, id));
    },
    async history(id, offset = 0, _version, current) {
      const assignment = lookup(assignments, id);
      return read(current, {
        assignment,
        resources: getResources([assignment]),
        asOfVersion: 1,
        offset,
        ...end,
        history: offset
          ? []
          : [
              {
                ...snapshot(id),
                reason: "本地试算 · 当前排单快照",
                snapshot: assignment,
              },
            ],
      });
    },
    async executionHistory(id, offset = 0, _version, current) {
      return read(current, {
        assignment: lookup(assignments, id),
        execution: null,
        asOfVersion: 0,
        offset,
        ...end,
        history: [],
      });
    },
    async orderTrackingHistory(id, offset = 0, _version, current) {
      const { order, tracking: record } = lookup(tracking, id);
      return read(current, {
        order,
        tracking: record,
        asOfVersion: 1,
        offset,
        limit: 25,
        ...end,
        history:
          offset || !record ? [] : [{ ...snapshot(id), snapshot: record }],
      });
    },
  };
}
