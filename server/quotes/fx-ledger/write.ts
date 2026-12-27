import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { appendOperationLog } from "../../operation-logs/repository.js";
import { appendLineCommercialVersion } from "../../sales-orders/color-commercial.js";
import { ensureStableOrderColor } from "../../sales-orders/color-identities.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import type { FxDecision } from "../../../features/quote-center/model/fx-ledger.js";
import { conflict, canAdjust } from "./common.js";
import { protectDeal, pricedDay } from "./delivery.js";
import type { PlanOrder } from "./orders.js";

export async function decide(
  c: PoolClient,
  a: TrustedIdentity,
  p: PlanOrder,
  kind: FxDecision | "skip",
  target: string,
  reason: string,
  evidence: object,
) {
  const { head, basis } = p.candidate;
  await c.query(
    `INSERT INTO quote_fx_decisions(sales_order_id,commercial_version_id,kind,target,reason,evidence,actor_id)
  VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [
      head.id,
      head.head,
      kind,
      target,
      reason,
      { binding: basis.binding, generation: basis.generation, date: basis.date, ...evidence },
      a.internalUserId,
    ],
  );
}
export async function writePrice(c: PoolClient, a: TrustedIdentity, p: PlanOrder, reason: string, batchId?: string) {
  if (!canAdjust(a) || p.proposal.reason || !p.proposal.applicable)
    conflict(p.proposal.reason ?? "价格已变化，须重新预览");
  const { basis, head, colors } = p.candidate;
  protectDeal(basis);
  pricedDay(basis);
  for (const color of colors) await ensureStableOrderColor(c, head.id, color);
  const next = await appendLineCommercialVersion(c, {
    orderId: head.id,
    version: head.version + 1,
    previousVersionId: head.head,
    actorId: a.internalUserId,
    requestId: randomUUID(),
    payloadHash: productHash([p.fingerprint, batchId, reason]),
    reason,
    lines: p.next,
    changeKind: "sale_adjustment",
  });
  await decide(c, a, p, "apply", p.proposal.target, reason, {
    before: head.head,
    after: next.id,
    lines: p.proposal.lines,
    batchId,
  });
  await appendOperationLog(c, a, {
    module: "报价中心",
    action: "调整订单成交价",
    entityType: "OrderCommercialVersion",
    entityId: next.id,
    quoteId: head.quoteId,
    beforeData: { values: { commercialVersionId: head.head } },
    afterData: { values: { salesOrderId: head.id, commercialVersionId: next.id } },
    metadata: { workflowAction: "fx.v5.apply", batchId },
  });
  return next.id;
}
