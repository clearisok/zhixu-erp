import { outputGroups } from "./outputs.js";
import { rememberIntent, readIntent } from "./intent.js";
import type { Pool, PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { requirePermission } from "../../auth/permissions.js";
import { lockEffectiveAttribution } from "../../sales-orders/effective-attribution.js";
import { orderCommandControlError } from "../../sales-orders/command-control.js";
import { transaction } from "../repository.js";
import {
  verifiedActor,
  command,
  invalid,
  retryLedgerTransaction,
  requirePublish,
  exactKeys,
  textField,
  uuid,
} from "./common.js";
import { parseDraft, desk, search, saveDraft, batches } from "./registry.js";
import { previewBatch, publish } from "./events.js";
import { overview, frozenSheet } from "./overview.js";
import { planEstimateAction } from "../plan-estimates.js";
import { readConfirmationReadiness } from "../confirmation-readiness.js";
import { pricingLock } from "../pricing-lock.js";
import { planAdjustment } from "./plan-adjustments.js";
import { revisionFollowHistory, revisionOrders } from "./revision-orders.js";
import { priceSummary } from "./price-summary.js";
import { review, ranges, decision, queue } from "./reviews.js";

type Body = Record<string, unknown>;
async function handle(c: PoolClient, a: TrustedIdentity, b: Body) {
  const action = b.action;
  requirePermission(a.permissions, "quote.view");
  if (action === "v5.intent" || action === "v5.remember") {
    requirePermission(a.permissions, "order.view");
    requirePermission(a.permissions, "order.commercial.adopt");
    return action === "v5.intent" ? readIntent(c, a, uuid(b.orderId)) : command(c, a, b, () => rememberIntent(c, a, b));
  }
  if (action === "v5.outputs") return outputGroups(c, a, b.items);
  if (action === "v5.confirmationReadiness") {
    exactKeys(b, ["action", "quoteId", "revisionId", "priceVersionId"]);
    return readConfirmationReadiness(c, a, {
      quoteId: textField(b.quoteId), revisionId: textField(b.revisionId), priceVersionId: textField(b.priceVersionId),
    });
  }
  if (action === "v5.pricingLock") {
    exactKeys(b, ["action", "quoteId", "revisionId"]);
    return pricingLock(c, a, textField(b.quoteId), textField(b.revisionId));
  }
  if (action === "v5.planEstimate" || action === "v5.savePlanEstimate") return planEstimateAction(c, a, b);
  if (action === "v5.revisionFollowHistory") {
    exactKeys(b, ["action", "quoteId", "revisionId"]);
    return revisionFollowHistory(c, a, textField(b.quoteId), textField(b.revisionId));
  }
  if (action === "v5.revisionOrders") {
    exactKeys(b, ["action", "quoteId", "revisionId"]);
    return revisionOrders(c, a, textField(b.quoteId), textField(b.revisionId));
  }
  if (action === "v5.priceSummary") {
    exactKeys(b, ["action", "quoteId", "includeOrders"]);
    if (b.includeOrders !== undefined && typeof b.includeOrders !== "boolean") invalid("订单读取范围无效");
    return priceSummary(c, a, textField(b.quoteId), b.includeOrders === true);
  }
  if (action === "v5.overview") return overview(c, a, textField(b.quoteId));
  if (action === "v5.sheet") return frozenSheet(c, a, textField(b.quoteId), textField(b.priceId));
  if (action === "v5.ranges") return ranges(c, a, uuid(b.orderId), textField(b.quoteId));
  if (action === "v5.queue") return queue(c, a);
  if (action === "v5.review") return (await review(c, a, b)).response;
  if (action === "v5.proof") return decision(c, a, b, true);
  if (action === "v5.decide") {
    requirePermission(a.permissions, "order.view");
    requirePermission(a.permissions, "commercial.sale.view");
    if (!["date", "keep_date"].includes(String(b.kind))) requirePermission(a.permissions, "quote.order_price.adjust");
    return command(c, a, b, () => decision(c, a, b));
  }
  if (action === "v5.receipt") {
    const receipt = (
      await c.query("SELECT action,result FROM quote_fx_receipts WHERE actor_id=$1 AND request_id=$2", [
        a.internalUserId,
        uuid(b.requestId),
      ])
    ).rows[0];
    if (!receipt) return { found: false };
    if (receipt.action === "v5.decide" || receipt.action === "v5.remember") {
      requirePermission(a.permissions, "order.view");
      requirePermission(a.permissions, "commercial.sale.view");
    } else if (receipt.action === "v5.savePlanEstimate") {
      for (const key of ["quote.cost.view", "commercial.labor.view", "estimate.view", "estimate.edit", "quote.edit"] as const)
        requirePermission(a.permissions, key);
    } else requirePublish(a);
    return { found: true, ...receipt.result };
  }
  requirePublish(a);
  if (action === "v5.planAdjustment" || action === "v5.planAdjustmentPreview") return planAdjustment(c, a, b);
  if (action === "v5.planAdjustmentSave" || action === "v5.planAdjustmentDiscard" || action === "v5.planAdjustmentPublish")
    return command(c, a, b, () => planAdjustment(c, a, b));
  switch (action) {
    case "v5.desk":
      return desk(c, a);
    case "v5.search":
      return search(c, a, b);
    case "v5.detail":
      return batches(c, a, uuid(b.eventId));
    case "v5.save": {
      exactKeys(b, ["action", "draft", "requestId"]);
      return command(c, a, b, () => saveDraft(c, a, parseDraft(b.draft, false)));
    }
    case "v5.preview": {
      exactKeys(b, ["action", "draft"]);
      return (await previewBatch(c, a, parseDraft(b.draft, true))).publicPreview;
    }
    case "v5.publish": {
      exactKeys(b, ["action", "draft", "fingerprint", "selected", "requestId"]);
      return command(c, a, b, () => publish(c, a, parseDraft(b.draft, true), b));
    }
    default:
      invalid("不支持的价格操作");
  }
}
export async function ledgerAction(pool: Pool, actor: TrustedIdentity, b: Body): Promise<unknown> {
  const write = ["v5.publish", "v5.save", "v5.remember", "v5.decide", "v5.savePlanEstimate",
    "v5.planAdjustmentSave", "v5.planAdjustmentDiscard", "v5.planAdjustmentPublish"].includes(String(b.action));
  if (!write) return transaction(pool, true, (c) => handle(c, actor, b));
  try {
    return await retryLedgerTransaction(() =>
      transaction(pool, false, async (c) => {
        await c.query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE");
        await c.query("SET LOCAL lock_timeout='5s'");
        await lockEffectiveAttribution(c);
        const a = await verifiedActor(c, actor);
        return handle(c, a, structuredClone(b));
      }),
    );
  } catch (error) {
    throw orderCommandControlError(error);
  }
}
