import type { PoolClient } from "pg";
import {
  difference,
  sourceKey,
  type FxSource,
  type FxVerification,
} from "../../../features/quote-center/model/fx-ledger.js";
import type { CommercialLine } from "../../sales-orders/color-commercial.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { costIdentity, type Plan, type Revision, type Price } from "./calendar.js";

export type Prior = { priceId: string | null; confirmed: string; rate: string; from?: string; event?: string };
type OldLink = {
  orderId: string;
  version: number;
  eventId: string;
  beforeId: string;
  afterId: string;
  rate: string;
  quoteId: string;
  revisionId: string;
  priceVersionId: string;
  colorId: string | null;
  before: string | null;
  after: string | null;
  confirmed: string | null;
  adjusted: string | null;
  delta: string | null;
  oldRate: string | null;
  proved: boolean;
};
/** Read-only reconstruction of the retired workflow. A matched order number,
 * adjacent timestamp, revision copy, or equal amounts alone are never proof.
 * Superseded sources end at the most recent adoption / replacement. */
export async function oldLinks(c: PoolClient, ids: string[]) {
  const map = new Map<string, OldLink[]>();
  if (!ids.length) return map;
  const result = await c.query<OldLink>(
    `WITH events AS (
   SELECT e.*,o->>'id' AS oid,o->>'version' AS ver,o->'lines' AS actual
   FROM quote_fx_events e CROSS JOIN LATERAL jsonb_array_elements(e.result->'orders') o
   WHERE o->>'id'=ANY($1::text[])
 ), chain AS (
 SELECT e.*,v.sales_order_id,v.id AS before_id,v.version AS pre,v.revision_id,v.quote_id,v.price_version_id
 FROM events e JOIN sales_order_commercial_versions v ON v.sales_order_id::text=e.oid AND v.version::text=e.ver
 WHERE NOT EXISTS (SELECT 1 FROM sales_order_commercial_versions n WHERE n.sales_order_id=v.sales_order_id
   AND n.version>v.version AND n.change_kind IN ('source_adoption','source_replacement'))
 )
 SELECT e.oid AS "orderId",e.pre AS version,e.id::text AS "eventId",e.new_rate::text AS rate,
 e.quote_id AS "quoteId",e.revision_id AS "revisionId",ch->>'priceVersionId' AS "priceVersionId",
 e.before_id::text AS "beforeId",rec.after_version_id::text AS "afterId",ol.color_id::text AS "colorId",
 ol.actual_sale_price::text AS before,nl.actual_sale_price::text AS after,
 ch->>'confirmed' AS confirmed,ch->>'adjusted' AS adjusted,ch->>'delta' AS delta,ch->>'oldRate' AS "oldRate",
 (e.plan->'sourceRevisions' @> jsonb_build_array(jsonb_build_object('quoteId',e.quote_id,'revisionId',e.revision_id))
   AND EXISTS(SELECT 1 FROM operation_logs log WHERE log.metadata->>'eventId'=e.id::text AND log.quote_id=e.quote_id
    AND log.before_data#>>'{values,revisionId}'=e.revision_id AND log.entity_id IN(SELECT jsonb_array_elements_text(e.result->'revisions')))
   AND op.actor_id=e.actor_id AND op.created_at=e.created_at AND op.reason=nv.reason
   AND nv.previous_version_id=e.before_id AND nv.version=e.pre+1 AND nv.quote_id=e.quote_id AND nv.revision_id=e.revision_id
   AND EXISTS(SELECT 1 FROM jsonb_array_elements(op.command_plan) item CROSS JOIN LATERAL jsonb_array_elements(item->'overrides') x
     WHERE item->>'salesOrderId'=e.oid AND item->>'expectedVersion'=e.ver AND (x->>'colorId') IS NOT DISTINCT FROM ol.color_id::text
       AND x->>'price'=nl.actual_sale_price::text)
   AND EXISTS(SELECT 1 FROM jsonb_array_elements(e.actual) v WHERE v->>'before'=ol.actual_sale_price::text AND v->>'after'=nl.actual_sale_price::text)
   ) AS proved
 FROM chain e LEFT JOIN LATERAL jsonb_array_elements(e.result->'changes') ch ON ch->>'id'=e.quote_id
 LEFT JOIN sales_order_commercial_lines ol ON ol.commercial_version_id=e.before_id AND ol.price_version_id=ch->>'priceVersionId'
 LEFT JOIN order_sale_adjustment_receipts rec ON rec.sales_order_id=e.sales_order_id AND rec.before_version_id=e.before_id AND rec.status='updated'
 LEFT JOIN order_sale_adjustment_operations op ON op.id=rec.operation_id
 LEFT JOIN sales_order_commercial_versions nv ON nv.id=rec.after_version_id
 LEFT JOIN sales_order_commercial_lines nl ON nl.commercial_version_id=nv.id AND nl.price_version_id=ol.price_version_id
   AND nl.color_id IS NOT DISTINCT FROM ol.color_id ORDER BY e.oid,e.pre,e.id`,
    [ids],
  );
  for (const row of result.rows) {
    const arr = map.get(row.orderId) ?? [];
    arr.push(row);
    map.set(row.orderId, arr);
  }
  return map;
}
export function scopeHash(binding: string, versionId: string, lines: CommercialLine[]) {
  return productHash([
    binding,
    versionId,
    lines.map((l) => [l.colorId, sourceKey(l.source), l.productHash, l.quantity]),
  ]);
}
export function structuralIssue(l: CommercialLine, s: Pick<FxSource, "quoteId" | "revisionId">) {
  if (
    !l.source ||
    l.source.quoteId !== s.quoteId ||
    l.source.revisionId !== s.revisionId ||
    l.source.priceVersionId !== l.priceVersionId ||
    l.source.quoteType !== "distribution" ||
    l.product?.priceVersion?.id !== l.priceVersionId ||
    l.product?.revision?.revisionId !== s.revisionId ||
    !l.product.revision.baseInfo ||
    !l.product.priceVersion.pricingParameters ||
    productHash(l.product) !== l.productHash
  )
    return "产品快照或成交来源不一致，需维护来源";
  if (l.salePrice === null) return "缺少实际成交价";
  return null;
}
export function priorEvidence(
  l: CommercialLine,
  book: Price[],
  links: OldLink[],
  manual?: FxVerification,
): Prior | null {
  const fx = l.source.fx;
  const base = book[0];
  if (fx) {
    const p = book.find((x) => x.id === fx.priceId);
    if (!p || difference(p.confirmed, fx.confirmed) !== "0" || difference(p.rate, fx.rate) !== "0") return null;
    return { priceId: p.id, confirmed: p.confirmed, rate: p.rate };
  }
  if (manual) return { priceId: null, rate: manual.rate, confirmed: manual.confirmed, from: manual.from };
  if (!base || l.baseSalePrice === null || l.source.salePrice === null) return null;
  const fact = base.snapshot.confirmation;
  if (
    fact.source !== l.source.sourceKind ||
    fact.cctId !== l.source.sourceCctId ||
    fact.cctVersion !== l.source.sourceCctVersion ||
    !fact.confirmedAt ||
    Date.parse(fact.confirmedAt) !== Date.parse(l.source.sourceConfirmedAt) ||
    costIdentity(l.product.revision as Revision, l.product.priceVersion as Plan) !==
      costIdentity(base.snapshot.revision, base.snapshot.plan) ||
    difference(l.source.salePrice, base.confirmed) !== "0" ||
    difference(l.baseSalePrice, base.confirmed) !== "0"
  )
    return null;
  let prior: Prior = { priceId: base.id, confirmed: base.confirmed, rate: base.rate };
  for (const step of links) {
    if (!step.priceVersionId) return null;
    if (step.priceVersionId !== l.priceVersionId) continue;
    if (step.colorId !== l.colorId && step.colorId !== null) continue;
    if (
      !step.proved ||
      step.colorId !== l.colorId ||
      sourceKey(step) !== sourceKey(l.source) ||
      !step.before ||
      !step.after ||
      !step.delta ||
      !step.confirmed ||
      !step.oldRate ||
      !step.adjusted ||
      difference(step.confirmed, prior.confirmed) !== "0" ||
      difference(step.oldRate, prior.rate) !== "0" ||
      difference(step.before, step.after) !== difference(step.confirmed, step.adjusted) ||
      difference(difference(step.confirmed, step.adjusted), step.delta) !== "0"
    )
      return null;
    prior = { priceId: null, confirmed: step.adjusted, rate: step.rate, event: step.eventId };
  }
  return prior;
}
