// A drop must be measured by lost identities, not by the net row count.
// Always allow a single loss. Hold larger losses over 5% for review.
export function unusualLoss(missing: number, baseline: number) {
  return missing > Math.max(1, Math.floor(baseline / 20));
}

export function explicitCancellation(status: unknown) {
  return typeof status === "string" && ["取消", "已取消"].includes(status.trim());
}

// SQL predicate for an immutable catalog identity (entry alias e).
export const cancelledOrder = `EXISTS(SELECT 1 FROM sales_order_source_links l JOIN sales_orders so ON so.id=l.sales_order_id
  WHERE l.source_system='ainuoke' AND l.source_entity_type='sales_contract' AND l.external_id=e.source_id
   AND l.sales_contract_no=e.sales_contract_no AND so.lifecycle_state='cancelled')`;
