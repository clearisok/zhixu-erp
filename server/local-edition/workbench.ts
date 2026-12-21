
import type { SalesOrderReadModel } from "../sales-orders/model.js";

// The local index needs identity, matching, dates and display fields. Do not
// trigger independent material-progress and alert reads for each list row.
// The regular order endpoint, detail, and alert views keep their full shape.
export function workbenchOrder(row: SalesOrderReadModel) {
  if (!row.attribution) throw Error("missing_effective_order");
  return {
    id: row.id,
    orderNo: row.orderNo,
    styleNo: row.styleNo,
    brandName: row.brandName,
    quantity: row.quantity,
    contractDeliveryDate: row.contractDeliveryDate,
    salesContractNo: row.salesContractNo,
    businessSource: row.businessSource ?? null,
    lifecycleState: row.lifecycleState,
    attribution: { historicalDuplicate: row.attribution.historicalDuplicate },
    ...(row.sourceLifecycle
      ? { sourceLifecycle: { state: row.sourceLifecycle.state } }
      : {}),
  };
}
