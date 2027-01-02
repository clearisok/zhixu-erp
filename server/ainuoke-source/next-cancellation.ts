import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { appendOperationLog, createServerOperationId } from "../operation-logs/repository.js";
import { bumpPlanHeads } from "../production-scheduling/repository.js";
import { updateSalesOrderLifecycle } from "../sales-orders/repository.js";
import { SourceError } from "./contract.js";

export type CancellationCause = "missing" | "cancelled";
export type CancellationProof = {
  sourceKey: string; sourceId: string; contract: string;
  runId: string; previousRunId: string; requestId: string;
  capturedAt: string; cause: CancellationCause;
};

// Called only inside authenticated Next publication, under attribution, source
// and planning locks. Do not transfer a cancellation through an alias.
export async function cancelBoundOrder(c: PoolClient, actor: TrustedIdentity, proof: CancellationProof) {
  const { rows } = await c.query<{
    id: string; version: number; lifecycle_state: string; order_no: string;
  }>(`SELECT so.id,so.version,so.lifecycle_state,so.order_no
      FROM sales_order_source_links l JOIN sales_orders so ON so.id=l.sales_order_id
      JOIN sales_order_effective_identities a ON a.original_order_id=so.id
      JOIN ainuoke_sales_order_contract_mirrors m ON m.sales_order_id=so.id
       AND m.source_id=l.external_id AND m.sales_contract_no=l.sales_contract_no
      WHERE l.source_system='ainuoke' AND l.source_entity_type='sales_contract'
       AND l.sales_contract_no=$1 AND l.external_id=$2 AND so.creation_source='ainuoke'
       AND a.effective_order_id=so.id AND so.lifecycle_state<>'cancelled'
       AND NOT EXISTS(SELECT 1 FROM sales_order_effective_identities other
        WHERE other.effective_order_id=so.id AND other.original_order_id<>so.id)
      FOR UPDATE OF so`, [proof.contract, proof.sourceId]);
  if (rows.length !== 1) return false;
  const order = rows[0];
  const reason = proof.cause === "missing" ? "销售合同完整目录两遍均未找到" : "销售合同已取消";
  const operationId = createServerOperationId();
  // Keep production facts and original assignment revisions. Retire only
  // open commitments. A completed execution never becomes a cancellation.
  const assignments = await c.query<{ id: string; production_group_id: string | null }>(
    `SELECT a.id,a.production_group_id FROM production_schedule_assignments a
     WHERE a.sales_order_id=$1 AND a.status='planned'
       AND NOT EXISTS(SELECT 1 FROM production_schedule_executions x
         WHERE x.assignment_id=a.id AND x.status='completed')
     ORDER BY a.id FOR UPDATE OF a`, [order.id]);
  const groups = new Set<string>();
  for (const a of assignments.rows) {
    // The deferred assignment constraint requires an exact versioned snapshot.
    const changed = await c.query(`UPDATE production_schedule_assignments SET
        status='cancelled', version=version+1, updated_by=$2, updated_at=now()
        WHERE id=$1 AND status='planned'`, [a.id, actor.internalUserId]);
    if (changed.rowCount !== 1) throw new SourceError("catalog_identity_changed");
    await c.query(`INSERT INTO production_schedule_plan_versions
        (assignment_id,sales_order_id,version,snapshot,actor_id,request_id,operation_id,reason)
        SELECT id,sales_order_id,version,production_plan_row_snapshot(a),$2,$3,$4,$5
        FROM production_schedule_assignments a WHERE id=$1`,
      [a.id, actor.internalUserId, proof.requestId, operationId, reason]);
    if (a.production_group_id) groups.add(a.production_group_id);
  }
  if (assignments.rows.length) await bumpPlanHeads(c, [order.id], [...groups]);
  // Store the last confirmation version per affected month while the same
  // planning lock excludes confirm, reopen and lock commands. This preserves
  // historical views without rewriting a financial snapshot or its manifest.
  const periods = await c.query<{ period: string; confirmed: number }>(`
    SELECT v.period_id::text AS period, max(v.version) AS confirmed
    FROM server_closing_period_versions v WHERE v.action='confirm_period'
      AND v.period_id IN (SELECT a.period_id FROM server_closing_allocations a WHERE a.sales_order_id=$1)
    GROUP BY v.period_id`, [order.id]);
  const frozenThrough = Object.fromEntries(periods.rows.map(p => [p.period, p.confirmed]));
  const changed = await updateSalesOrderLifecycle(c, {
    id: order.id, expectedVersion: order.version, lifecycleState: "cancelled",
  });
  if (!changed) throw new SourceError("catalog_identity_changed");
  await appendOperationLog(c, actor, {
    module: "艾诺科同步", action: "艾诺科同步订单", entityType: "SalesOrder",
    entityId: order.id, operationId,
    beforeData: { objectName: order.order_no, values: { lifecycle: order.lifecycle_state } },
    afterData: { objectName: order.order_no, values: { lifecycle: "cancelled", reason } },
    metadata: { ...proof, code: "next_sales_contract_cancelled", version: changed.version,
      frozenThrough, assignments: assignments.rows.map(a => a.id) },
  });
  return true;
}
