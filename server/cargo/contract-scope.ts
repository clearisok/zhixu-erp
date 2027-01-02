import type { PoolClient } from "pg";
import type { TrialContract } from "../ainuoke-source/material-trial.js";
import type { ContractLink } from "./gps-view.js";
import {
  currentFactoryStyleSql,
  effectiveOrderJoins,
  sourceOwnerSql,
} from "../sales-orders/effective-order-sql.js";

export type OwnedContract = ContractLink & {
  due: string | null;
  style: string;
  factoryStyle: string;
  brand: string;
  status: string;
  quantity: number | null;
};
export async function ownedContracts(c: PoolClient, writing = false) {
  return (
    await c.query<OwnedContract>(`SELECT so.id::text id,l.sales_contract_no contract,l.external_id "sourceId",m.contract_delivery_date::text due,
      COALESCE(m.style_no,'') style, COALESCE(${currentFactoryStyleSql("cargo")},'') "factoryStyle",
      COALESCE(m.brand_name_snapshot,'') brand, m.quantity::float8 quantity,
      so.lifecycle_state='cancelled' AS cancelled,
      CASE so.lifecycle_state
        WHEN 'draft' THEN '草稿' WHEN 'confirmed' THEN '已确认' WHEN 'active' THEN '执行中'
        WHEN 'completed' THEN '已完成' WHEN 'cancelled' THEN '已取消' ELSE '待核实'
      END status
    FROM sales_orders so ${effectiveOrderJoins(true)}
    JOIN sales_order_source_links l ON l.sales_order_id=${sourceOwnerSql(true)}
      AND l.source_system='ainuoke' AND l.source_entity_type='sales_contract'
    JOIN ainuoke_sales_order_contract_mirrors m ON m.sales_order_id=l.sales_order_id
      AND m.source_id=l.external_id AND m.sales_contract_no=l.sales_contract_no
    WHERE attribution.effective_order_id=so.id
      AND (so.creation_source='ainuoke' OR attribution.attribution_change_id IS NOT NULL)
    ORDER BY so.id,l.id ${writing ? "FOR SHARE OF so" : ""}`)
  ).rows;
}
export function trialOrderIds(rows: OwnedContract[], trial: TrialContract[]) {
  return rows
    .filter((row) =>
      !row.cancelled && trial.some(
        (t) =>
          row.sourceId === t.sourceId &&
          row.contract === t.contract &&
          row.due === t.due,
      ),
    )
    .map((row) => row.id);
}
