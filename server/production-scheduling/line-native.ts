import { accountedQuantity } from "../../features/production-scheduling/line-types.js";
import { nativeRows, type Bindings } from "./line-source.js";
import type { PoolClient } from "pg";
import type { Line, Plan, Seed } from "../../features/production-scheduling/line-types.js";
import type { TrustedIdentity } from "../auth/session.js";
import { appendOperationLog, createServerOperationId } from "../operation-logs/repository.js";
import { productionResourceUuid } from "../production-resources/contract.js";
import { freezePhysicalOrderGroups } from "../sales-orders/effective-attribution.js";
import { requireProductionPermissions } from "./command-transaction.js";
import { parsePlanIntent, type PlanData } from "./contract.js";
import { parseExecutionData } from "./execution-contract.js";
import { executionsForAssignments, persistExecution } from "./execution-store.js";
import { readPlanOrderSummaries } from "./read-model.js";
import { bumpPlanHeads, planFail, planHash, readAssignment, type StoredAssignment } from "./repository.js";
import { applyPlanBuild, buildPlan, planDraft, validateProductionOrder } from "./service.js";

type Entry = { line: Line; oid: string; gid: string; seq: number };
const closed = (line: Line) => line.state === "paused" || line.state === "done";
const mismatch = (): never => planFail(409, "board_native_inconsistent");

function progress(line: Line) {
  if (line.state === "planned") return null;
  return parseExecutionData({
    status: closed(line) ? "completed" : "in_progress",
    completedQuantity: String(line.completed),
    actualStartDate: line.actualStart || line.start,
    actualCompletedDate: closed(line) ? line.actualEnd || line.end : null,
  });
}

function project(rows: Map<number, Seed>, groups: Map<number, string>, plan: Plan) {
  const entries = new Map<number, Entry>(),
    positions = new Map<number, number>();
  const totals = new Map<string, { planned: number; completed: number }>();
  for (const line of plan.slots) {
    const seed = rows.get(line.order),
      gid = groups.get(line.group);
    if (
      !seed ||
      !gid ||
      entries.has(line.id) ||
      !Number.isSafeInteger(line.id) ||
      line.id <= 0 ||
      !["planned", "online", "paused", "done"].includes(line.state) ||
      !Number.isSafeInteger(line.q) ||
      line.q < 0 ||
      (line.q === 0 && line.state !== "paused" && !(line.state === "done" && line.endDifference)) ||
      !Number.isSafeInteger(line.completed) ||
      line.completed < 0 ||
      line.completed > line.q ||
      (closed(line) && line.completed !== line.q) ||
      (line.state === "planned" && line.completed !== 0) ||
      !Number.isSafeInteger(line.daily) ||
      line.daily < 1
    )
      return planFail(422, "board_invalid_line");
    const total = totals.get(seed.oid) ?? { planned: 0, completed: 0 };
    total.planned += accountedQuantity(line);
    total.completed += line.completed;
    if (total.planned > seed.q - (seed.reserved ?? 0)) planFail(422, "board_overassigned");
    totals.set(seed.oid, total);
    const seq = (positions.get(line.group) ?? 0) + 1;
    positions.set(line.group, seq);
    entries.set(line.id, { line, oid: seed.oid, gid, seq });
  }
  return { entries, totals };
}

/** Command receipt, current permissions and production planning lock belong to runProductionCommand. */
export async function syncLines(
  client: PoolClient,
  actor: TrustedIdentity,
  requestId: string,
  rows: Seed[],
  before: Plan,
  after: Plan,
  bindings: Bindings,
): Promise<string[]> {
  requireProductionPermissions(actor, ["order.view", "schedule.view", "schedule.create", "schedule.edit", "schedule.complete"]);
  productionResourceUuid(requestId);
  const seeds = new Map(rows.map((r) => [r.j, r]));
  const groups = new Map(before.groups.map((g) => [g.groupNo, g.home]));
  const previous = project(seeds, groups, before),
    next = project(seeds, groups, after);
  const touched = new Set<string>(),
    queues = new Set<string>();
  const changes = new Set<number>();
  for (const id of new Set([...previous.entries.keys(), ...next.entries.keys()])) {
    const was = previous.entries.get(id),
      now = next.entries.get(id);
    if (was && now && planHash(was) === planHash(now)) continue;
    changes.add(id);
    for (const entry of [was, now])
      if (entry) {
        touched.add(entry.oid);
        queues.add(entry.gid);
      }
  }
  if (!touched.size) return [];
  if (rows.some((r) => r.frozen && touched.has(r.oid))) planFail(409, "production_order_frozen");
  await freezePhysicalOrderGroups(client, [...touched].sort());
  const closing = await client.query(
    "SELECT 1 FROM server_closing_allocation_versions WHERE sales_order_id=ANY($1::uuid[]) LIMIT 1",
    [[...touched]],
  );
  if (closing.rowCount) planFail(409, "board_closed");
  const operationId = createServerOperationId(),
    previewHash = planHash({ before, after });
  const reason = "生产排单 · 同步生产排段";
  let sequence = 0;

  const writePlan = async (entry: Entry, was: StoredAssignment | null, cancel = false) => {
    const { oid, gid, seq, line } = entry;
    const order = await validateProductionOrder(client, oid);
    if (Number(order.quantity) !== seeds.get(line.order)?.q) mismatch();
    const base = {
      orderId: oid,
      assignmentId: was?.id ?? null,
      expectedVersion: was?.version ?? 0,
      expectedPlanVersion: order.planVersion,
    };
    const data: PlanData = {
      // A closed execution accounts for actual output. Keep the original assignment,
      // including a zero-output pause, where planned_quantity must stay positive.
      executionType: "internal",
      executorId: gid,
      plannedQuantity: was && closed(line) ? was.plannedQuantity : String(line.q),
      colorId: was ? was.colorId : order.colors.length === 1 && !order.colors[0].ambiguous ? order.colors[0].id : null,
      dates: { mode: "manual_fixed", startDate: line.start, endDate: line.end },
      duration: { mode: "average_daily_output", dailyOutput: String(line.daily) },
      remark: line.state === "paused" ? "已暂停，余量待安排" : (was?.remark ?? ""),
    };
    const intent = parsePlanIntent(
      cancel
        ? { ...base, action: "cancel", reason }
        : was
          ? { ...base, action: "update", data, reason }
          : { ...base, action: "create", data },
    );
    const build = await buildPlan(client, intent, true);
    if (!cancel) {
      if (!build.mutations.length && was && was.queueSequence !== seq) {
        build.mutations.push({ before: was, after: { ...planDraft(was), version: was.version + 1 } });
      }
      if (build.mutations.length) build.mutations[0].after.queueSequence = seq;
    }
    if (!build.mutations.length && was) return was;
    if (build.mutations.length !== 1) return mismatch();
    const applied = await applyPlanBuild(client, actor, { intent, previewHash, requestId }, build, {
      operationId,
      sequenceStart: sequence++,
      deferHeads: true,
    });
    return readAssignment(client, applied.assignments[0].id);
  };

  const writeExecution = async (assignment: StoredAssignment, line: Line) => {
    const old = (await executionsForAssignments(client, [assignment.id]))[assignment.id] ?? null;
    const data = progress(line);
    if (
      !data ||
      (old &&
        old.status === data.status &&
        old.completedQuantity === data.completedQuantity &&
        old.actualStartDate === data.actualStartDate &&
        old.actualCompletedDate === data.actualCompletedDate)
    )
      return;
    const note = [
      reason,
      line?.state === "paused" ? "暂停" : "",
      line.endDifference && "结束差额 " + line.endDifference + " 件",
      line?.shortClose &&
        "短装结单 " +
          line.shortClose.quantity +
          " 件 · 跟单确认 " +
          line.shortClose.confirmedBy +
          " · " +
          line.shortClose.reason,
      line?.reason,
      line?.details,
    ]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 2000);
    const saved = await persistExecution(
      client,
      assignment,
      old,
      { ...data, version: (old?.version ?? 0) + 1 },
      actor,
      requestId,
      operationId,
      note,
    );
    const audit = (value: typeof saved) => ({
      orderId: assignment.orderId,
      scheduleAssignmentId: assignment.id,
      values: {
        累计完成: value.completedQuantity,
        实际开工: value.actualStartDate,
        实际结束: value.actualCompletedDate,
        状态: value.status === "completed" ? "已结束" : "进行中",
      },
    });
    await appendOperationLog(client, actor, {
      operationId,
      operationSequence: sequence++,
      module: "生产排单",
      entityType: "ScheduleAssignment",
      entityId: assignment.id,
      action: data.status === "completed" ? "标记生产完成" : "修改完成数量",
      beforeData: old ? audit(old) : null,
      afterData: audit(saved),
      metadata: { requestId, previewHash, reason: note, appliedVersion: saved.version },
    });
  };

  // Never cancel or transfer actual output. Returning an unstarted slot keeps the native cancellation history.
  for (const [id, was] of previous.entries) {
    if (!changes.has(id)) continue;
    const now = next.entries.get(id),
      executed = was.line.state !== "planned";
    if (now && now.oid === was.oid && (!executed || (now.gid === was.gid && now.line.state !== "planned"))) continue;
    if (executed || now) return mismatch();
    const assignment = await readAssignment(client, bindings[id].aid);
    await writePlan(was, assignment, true);
    delete bindings[id];
  }

  for (const [id, entry] of next.entries) {
    if (!changes.has(id)) continue;
    const existing = bindings[id],
      old = existing ? await readAssignment(client, existing.aid) : null;
    const was = previous.entries.get(id);
    const samePlan =
      was &&
      was.gid === entry.gid &&
      was.seq === entry.seq &&
      (["start", "end", "q", "daily"] as const).every((k) => was.line[k] === entry.line[k]);
    const assignment = samePlan && old ? old : await writePlan(entry, old);
    bindings[id] = { aid: assignment.id, version: assignment.version, execution: existing?.execution ?? 0 };
    if (entry.line.state !== "planned") await writeExecution(assignment, entry.line);
  }
  await bumpPlanHeads(client, [...touched], [...queues]);
  const assigned = await nativeRows(client, [...queues]);
  const mapping = new Map(Object.entries(bindings).map(([id, b]) => [b.aid, Number(id)]));
  const expected = [...next.entries.values()].filter((v) => queues.has(v.gid));
  if (assigned.length !== expected.length) return mismatch();
  const positions = new Map<string, number>();
  for (const a of assigned) {
    const id = mapping.get(a.aid) ?? mismatch(),
      entry = next.entries.get(id) ?? mismatch();
    const seq = (positions.get(a.gid) ?? 0) + 1;
    positions.set(a.gid, seq);
    if (entry.oid !== a.oid || entry.gid !== a.gid || seq !== entry.seq) return mismatch();
    if (!changes.has(id)) continue;
    const line = entry.line;
    if (line.completed !== Number(a.completed) || a.status !== (progress(line)?.status ?? null)) return mismatch();
    bindings[id].execution = a.execution;
  }
  const summaries = await readPlanOrderSummaries(client, [...touched]);
  for (const oid of touched) {
    const s = summaries[oid],
      target = next.totals.get(oid) ?? { planned: 0, completed: 0 };
    const reserved = rows.find((r) => r.oid === oid)?.reserved ?? 0;
    if (!s || Number(s.accountedQuantity) !== target.planned + reserved || s.overassignedQuantity !== "0") mismatch();
  }
  return [...touched];
}
