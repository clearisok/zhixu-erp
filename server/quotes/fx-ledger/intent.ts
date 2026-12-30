import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { readPreparationQuoteIntent } from "../../sales-orders/preparation-source.js";
import { readPricingColors, pricingTarget } from "../../sales-orders/color-commercial.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { sourceKey, type FxIntent, type FxIntentState, type FxSource } from "../../../features/quote-center/model/fx-ledger.js";
import { conflict, exactKeys, invalid, revisionAccess, textField, uuid } from "./common.js";
import { deliveryBases } from "./delivery.js";
import { canFollowRevision, followedPlans, readRevisionChoices } from "./quote-lineage.js";

type IntentPlan = FxSource & { current: boolean; parentId: string | null; label: string };

export function matchingColors(colors: Awaited<ReturnType<typeof readPricingColors>>, assignments: FxIntent["assignments"]) {
  const targets = new Set(assignments.map((line) => line.colorId));
  if (targets.size !== assignments.length || targets.size !== (colors.length || 1) ||
      (colors.length ? colors.some((color) => color.ambiguous || !targets.has(color.id)) : !targets.has(null))) return false;
  return true;
}

/** A saved choice carries no commercial terms. Only read the IDs and revision labels. */
async function followIntent(c: PoolClient, id: string, selection: FxIntent, seq: string) {
  const { quoteId, revisionId, assignments } = selection;
  const colors = await readPricingColors(c, id);
  if (!matchingColors(colors, assignments)) return;
  const plans = [...new Set(assignments.map((line) => line.priceVersionId))];
  const { rows } = await c.query<IntentPlan>(
    `SELECT q.id AS "quoteId",r.id AS "revisionId",p.id AS "priceVersionId",
      r.id=q.default_revision_id AS current,r.metadata->>'parentRevisionId' AS "parentId",
      r.metadata->>'revisionLabel' AS label
    FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id
    JOIN quote_center_price_versions p ON p.quote_id=q.id AND p.revision_id=r.id
    WHERE q.id=$1 AND r.metadata#>>'{baseInfo,quoteType}'='distribution'`,
    [quoteId],
  );
  const entries = new Map(rows.map((row) => [sourceKey(row), row]));
  const originalLabel = rows.find(row => row.revisionId === revisionId)?.label;
  const current = rows.find(row => row.current);
  if (!originalLabel || !current) return;
  const tip = followedPlans(entries, row => row.parentId, await readRevisionChoices(c, quoteId), {
    quoteId, revisionId, plans, orderId: id, binding: "intent:" + seq,
  }, current.revisionId)?.[0];
  if (!tip?.label || tip.revisionId === revisionId) return;
  return { originalLabel, revisionId: tip.revisionId, revisionLabel: tip.label };
}

export async function readIntent(c: PoolClient, a: TrustedIdentity, id: string): Promise<FxIntentState> {
  const d = (
    await c.query(
      `SELECT d.seq::text,d.evidence AS item,q.default_revision_id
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
  if (!basis || basis.binding !== d.item.binding) return { selection: null };
  if (selected.revisionId === d.default_revision_id || !canFollowRevision(basis)) return { selection: selected };
  const followUp = await followIntent(c, id, selected, d.seq);
  return followUp ? { selection: selected, followUp } : { selection: selected };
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
