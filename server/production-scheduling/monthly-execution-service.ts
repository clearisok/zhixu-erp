import type { Pool, PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { readCurrentActor } from "../auth/current-actor.js";
import { canonicalDecimal } from "../quotes/decimal-projection.js";
import { currentFactoryStyleSql, effectiveOrderJoins, sourceOwnerSql } from "../sales-orders/effective-order-sql.js";
import { boundProductionPayload, requireProductionPermissions } from "./command-transaction.js";
import { executionsForAssignments, productionExecutionsAvailable } from "./execution-store.js";
import { planFail, productionPlansAvailable, readAssignment } from "./repository.js";
import { monthDates, parseMonthlyExecutionQuery, verifyMonthlyLedger,
  type MonthlyExecution, type MonthlyEntry, type MonthlyExecutionLedger, type MonthlyExecutionQuery } from "./monthly-executions.js";

type Candidate = Pick<MonthlyExecution,"orderId"|"orderNo"|"styleNo"|"factoryStyleNo"|"assignmentId"|"groupId"> & { bytes: number };

// Physical assignments retain their captured workshop, including cancelled
// assignments with output. Technical registration time is not a production day.
function candidates(query: MonthlyExecutionQuery) {
  const { first, last } = monthDates(query.month);
  const args: string[] = [first,last];
  const search = query.search.split(/\s+/u).filter(Boolean).map(token => {
    args.push(token.toLowerCase());
    return "strpos(lower(concat_ws(' ',\"orderNo\",\"factoryStyleNo\",\"styleNo\",\"assignmentId\",name,site,color)), $" + args.length + ") > 0";
  });
  const sql = `WITH records AS (
    SELECT a.id::text AS "assignmentId", a.sales_order_id::text AS "orderId", so.order_no AS "orderNo",
      COALESCE(m.style_no,b.business_style_no) AS "styleNo", ${currentFactoryStyleSql("mirror")} AS "factoryStyleNo",
      a.production_group_id::text AS "groupId", a.color_name_snapshot AS color, a.created_at,
      s.facts#>>'{group,name}' AS name, s.facts#>>'{site,name}' AS site, octet_length(s.facts::text) AS bytes
    FROM production_schedule_executions e
      JOIN production_schedule_assignments a ON a.id=e.assignment_id AND a.sales_order_id=e.sales_order_id
      JOIN production_schedule_resource_snapshots s ON s.hash=a.resource_snapshot_hash
      JOIN sales_orders so ON so.id=a.sales_order_id ${effectiveOrderJoins(true)}
      LEFT JOIN ainuoke_sales_order_contract_mirrors m ON m.sales_order_id=${sourceOwnerSql(true)}
      LEFT JOIN processing_order_batch_consumptions bc ON bc.sales_order_id=so.id
      LEFT JOIN processing_order_batches b ON b.id=bc.batch_id
    WHERE a.execution_type='internal' AND (
      (COALESCE(e.actual_start_date,(e.created_at AT TIME ZONE 'Asia/Shanghai')::date) <= $2::date
       AND COALESCE(e.actual_completed_date,(now() AT TIME ZONE 'Asia/Shanghai')::date) >= $1::date)
      OR e.actual_completed_date BETWEEN $1::date AND $2::date
      OR EXISTS (SELECT 1 FROM production_schedule_execution_versions v WHERE v.assignment_id=e.assignment_id
        AND ((v.recorded_at AT TIME ZONE 'Asia/Shanghai')::date BETWEEN $1::date AND $2::date
          OR v.snapshot->>'actual_start_date' BETWEEN $1::date::text AND $2::date::text
          OR v.snapshot->>'actual_completed_date' BETWEEN $1::date::text AND $2::date::text)))
  ), selected AS (SELECT * FROM records ${search.length ? "WHERE "+search.join(" AND ") : ""})`;
  return { sql, args };
}

async function projectedRows(client: PoolClient, page: Candidate[]) {
  if (page.reduce((size,row) => size+row.bytes, 0) > 8 * 1024 * 1024) planFail(422,"production_execution_projection_limit");
  const ids = page.map(row => row.assignmentId);
  const heads = await executionsForAssignments(client,ids);
  if (Object.values(heads).reduce((sum,row) => sum + row.version,0) > 2000) planFail(422,"production_execution_read_too_large");
  const records = await client.query<MonthlyEntry & { id: string; owner: string; valid: boolean }>(`
    SELECT v.assignment_id::text AS id, v.sales_order_id::text AS owner, v.version, v.reason,
      (v.recorded_at AT TIME ZONE 'Asia/Shanghai')::date::text AS "recordedDate",
      v.snapshot->>'status' AS status, v.snapshot->>'completed_quantity' AS "completedQuantity",
      v.snapshot->>'actual_start_date' AS "actualStartDate", v.snapshot->>'actual_completed_date' AS "actualCompletedDate",
      v.snapshot->'attribution'=e.attribution AND v.snapshot->>'assignment_id'=v.assignment_id::text
        AND v.snapshot->>'sales_order_id'=v.sales_order_id::text AND v.snapshot->>'version'=v.version::text AS valid
    FROM production_schedule_execution_versions v JOIN production_schedule_executions e ON e.assignment_id=v.assignment_id
    WHERE v.assignment_id=ANY($1::uuid[]) ORDER BY v.assignment_id,v.version LIMIT 2001`,[ids]);
  if (records.rows.length > 2000) planFail(422,"production_execution_read_too_large");
  const history = new Map<string,MonthlyEntry[]>();
  for (const { id, owner, valid, ...entry } of records.rows) {
    if (!valid || heads[id]?.orderId !== owner) planFail(503,"production_execution_snapshot_invalid");
    if (!history.has(id)) history.set(id, []);
    history.get(id)!.push({ ...entry, completedQuantity:canonicalDecimal(entry.completedQuantity) });
  }
  const items: MonthlyExecution[] = [];
  for (const candidate of page) {
    const { assignmentId,orderId,orderNo,groupId,styleNo,factoryStyleNo } = candidate;
    const head = heads[assignmentId], entries = history.get(assignmentId) ?? [], last = entries.at(-1);
    const assignment = await readAssignment(client,assignmentId);
    const facts = assignment.resourceFacts;
    if (!head || head.orderId !== orderId || assignment.orderId !== orderId || assignment.productionGroupId !== groupId ||
      facts.executionType !== "internal" || facts.group.id !== groupId || facts.group.productionSiteId !== facts.site.id ||
      !last || last.version !== head.version || last.completedQuantity !== head.completedQuantity || last.status !== head.status ||
      last.actualStartDate !== head.actualStartDate || last.actualCompletedDate !== head.actualCompletedDate)
      return planFail(503,"production_execution_snapshot_invalid");
    items.push({ assignmentId, orderId, orderNo, groupId, styleNo, factoryStyleNo, version: head.version,
      groupName: facts.group.name, siteName: facts.site.name, colorName: assignment.colorNameSnapshot,
      cancelled: assignment.status === "cancelled", history: entries });
  }
  return items;
}

export async function readMonthlyExecutions(pool: Pool, identity: TrustedIdentity, params: URLSearchParams) {
  const query = parseMonthlyExecutionQuery(params);
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query("SET LOCAL statement_timeout='15s'");
    const actor = await readCurrentActor(client,identity);
    requireProductionPermissions(actor, ["order.view","schedule.view"]);
    await productionPlansAvailable(client);
    await productionExecutionsAvailable(client);
    const { sql, args } = candidates(query);
    const groups = (await client.query<MonthlyExecutionLedger["groups"][number]>(sql + `
      SELECT DISTINCT ON ("groupId") "groupId" AS id, name, site, count(*) OVER(PARTITION BY "groupId")::integer AS count
      FROM selected ORDER BY "groupId",created_at DESC,"assignmentId" LIMIT 501`,args)).rows;
    if (groups.length > 500) planFail(422,"production_execution_projection_limit");
    groups.sort((a,b) => a.site.localeCompare(b.site,"zh-CN") || a.name.localeCompare(b.name,"zh-CN") || a.id.localeCompare(b.id));
    const total = groups.reduce((n,group) => n + (!query.groupId || query.groupId === group.id ? group.count : 0),0);
    if (total > 100000) planFail(422,"production_execution_projection_limit");
    const filter = query.groupId ? 'WHERE "groupId"=$'+args.push(query.groupId) : "";
    const page = (await client.query<Candidate>(sql+`
      SELECT "assignmentId","orderId","orderNo","groupId","styleNo","factoryStyleNo",bytes FROM selected ${filter}
      ORDER BY site,name,"groupId","orderNo","assignmentId" LIMIT $${args.length+1} OFFSET $${args.length+2}`,
      [...args,query.limit,query.offset])).rows;
    const asOfDate = (await client.query<{day:string}>("SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date::text AS day")).rows[0].day;
    const result: MonthlyExecutionLedger = { schemaVersion:"production-month.v1", readOnly:true, query, asOfDate, groups, total,
      items: await projectedRows(client,page) };
    try { verifyMonthlyLedger(result,query); } catch { planFail(503,"production_execution_snapshot_invalid"); }
    boundProductionPayload(result,"production_execution_read_too_large");
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
