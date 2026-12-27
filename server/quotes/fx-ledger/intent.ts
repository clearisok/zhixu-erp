import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { readPreparationQuoteIntent } from "../../sales-orders/preparation-source.js";
import { readPricingColors, pricingTarget } from "../../sales-orders/color-commercial.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import type { FxIntent } from "../../../features/quote-center/model/fx-ledger.js";
import { conflict, exactKeys, invalid, revisionAccess, textField, uuid } from "./common.js";
import { deliveryBases } from "./delivery.js";

export async function readIntent(c: PoolClient, a: TrustedIdentity, id: string) {
  const d = (
    await c.query(
      `SELECT d.evidence AS item,q.default_revision_id
  FROM quote_fx_decisions d JOIN quote_center_quotes q ON q.id=d.evidence->'selection'->>'quoteId'
  WHERE d.kind='intent' AND d.sales_order_id=$1 AND q.metadata->>'deletedAt' IS NULL
   AND NOT EXISTS (SELECT 1 FROM sales_order_commercial_heads WHERE sales_order_id=$1) ORDER BY d.seq DESC LIMIT 1`,
      [id],
    )
  ).rows[0];
  if (!d) return { selection: null };
  const selected = d.item.selection as FxIntent;
  revisionAccess(a, d.default_revision_id !== selected.revisionId);
  const basis = (await deliveryBases(c, [id])).get(id);
  return { selection: basis?.binding === d.item.binding ? selected : null };
}
export async function rememberIntent(c: PoolClient, a: TrustedIdentity, b: Record<string, unknown>) {
  exactKeys(b, ["action", "orderId", "requestId", "selection"]);
  const id = uuid(b.orderId);
  const business = await pricingTarget(c, id);
  if (
    business.businessType !== "ainuoke_contract" ||
    (await c.query("SELECT 1 FROM sales_order_commercial_heads WHERE sales_order_id=$1", [id])).rowCount
  )
    conflict("仅未定价的成衣订单可暂存选择");
  exactKeys(b.selection, ["quoteId", "revisionId", "assignments"]);
  const { quoteId, revisionId, assignments } = b.selection as FxIntent;
  textField(quoteId);
  textField(revisionId);
  if (!Array.isArray(assignments) || assignments.length > 1000) invalid("请核对逐色方案");
  const colors = await readPricingColors(c, id);
  if (colors.some((x) => x.ambiguous) || assignments.length !== (colors.length || 1)) conflict("颜色已变化");
  for (const v of assignments) {
    exactKeys(v, ["colorId", "priceVersionId"]);
    textField(v.priceVersionId);
    if (colors.length ? !colors.some((x) => x.id === v.colorId) : v.colorId !== null) conflict("颜色已变化");
  }
  if (new Set(assignments.map((x) => x.colorId)).size !== assignments.length) conflict("颜色重复");
  for (const priceVersionId of new Set(assignments.map((x) => x.priceVersionId)))
    await readPreparationQuoteIntent(c, { quoteId, revisionId, priceVersionId });
  const root = (await c.query("SELECT default_revision_id FROM quote_center_quotes WHERE id=$1", [quoteId])).rows[0];
  revisionAccess(a, root.default_revision_id !== revisionId);
  const basis = (await deliveryBases(c, [id])).get(id);
  if (!basis) conflict("订单归属已变化");
  await c.query(
    `INSERT INTO quote_fx_decisions(sales_order_id,kind,target,reason,evidence,actor_id)
 VALUES($1,'intent',$2,'暂存报价选择',$3,$4)`,
    [id, productHash(b.selection), { selection: b.selection, binding: basis.binding }, a.internalUserId],
  );
  return { saved: true };
}
