import type { PoolClient } from "pg";

// A drop must be measured by lost identities, not by the net row count.
// Always allow a single loss. Hold larger losses over 5% for review.
export function unusualLoss(missing: number, baseline: number) {
  return missing > Math.max(1, Math.floor(baseline / 20));
}

export function explicitCancellation(status: unknown) {
  return typeof status === "string" && ["取消", "已取消"].includes(status.trim());
}

// A legacy cancelled state alone never authorizes D357 side effects.
export function withdrawnByNext(alias: "so" | "o" | "target" | "running_order" | "owner") {
  return `(${alias}.lifecycle_state='cancelled' AND EXISTS(
    SELECT 1 FROM operation_logs withdrawal WHERE withdrawal.entity_type='SalesOrder'
    AND withdrawal.entity_id=${alias}.id::text AND withdrawal.metadata->>'code'='next_sales_contract_cancelled'))`;
}

// Read the receipt after acquiring the root row lock so a writer waiting on
// an in-flight cancellation sees both the status and its committed evidence.
export async function hasWithdrawal(client: PoolClient, orderId: string) {
  const result = await client.query(`SELECT 1 FROM sales_orders so WHERE so.id=$1 AND ${withdrawnByNext("so")}`, [orderId]);
  return result.rowCount === 1;
}

// SQL predicate for an immutable catalog identity (entry alias e).
export const cancelledOrder = `EXISTS(SELECT 1 FROM sales_order_source_links l JOIN sales_orders so ON so.id=l.sales_order_id
  WHERE l.source_system='ainuoke' AND l.source_entity_type='sales_contract' AND l.external_id=e.source_id
   AND l.sales_contract_no=e.sales_contract_no AND ${withdrawnByNext("so")})`;
