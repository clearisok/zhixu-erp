import type { Pool } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import { readStableOrderColors } from "../sales-orders/color-identities.js";
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.js";
import { identityUuid } from "../sales-orders/identity-model.js";
import { getSalesOrderById } from "../sales-orders/repository.js";
import { journalRows } from "./service.js";

// The manual journal has no foreign key into an external material demand.
// Return allocations for one physical order only, never contract-wide totals.
export async function readReconciliationLedger(
  pool: Pool,
  actor: TrustedIdentity,
  orderId: string,
) {
  const grants = ["order.view", "style_progress.read"] as const;
  for (const key of grants) requirePermission(actor.permissions, key);
  if (!identityUuid.test(orderId))
    throw new HttpError(400, "invalid_order_id", "订单 ID 无效");
  const c = await pool.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const current = await readCurrentActor(c, actor);
    for (const key of grants) requirePermission(current.permissions, key);
    const order = await getSalesOrderById(c, orderId);
    if (!order) throw new HttpError(404, "sales_order_not_found", "找不到订单");
    const { lines, documents, shipments } = await journalRows(c, order.id);
    const canEstimate = [actor, current].every(
      (a) =>
        a.permissions.includes("quote.view") &&
        a.permissions.includes("quote.cost.view"),
    );
    const deal = canEstimate
      ? (await readOrderCommercialState(c, order.id)).current
      : null;
    const colors = deal ? await readStableOrderColors(c, order.id) : [];
    const {
      rows: [clock],
    } = await c.query(
      "SELECT now() AS stamp, (now() at time zone 'Asia/Shanghai')::date::text AS today",
    );
    await c.query("COMMIT");
    return {
      orderId: order.id,
      orderVersion: order.version,
      contract: order.salesContractNo,
      quantity: order.quantity,
      readAt: clock.stamp.toISOString() as string,
      today: clock.today as string,
      restricted:
        !!order.attribution?.historicalDuplicate ||
        order.sourceLifecycle?.state === "source_deleted" ||
        ["completed", "cancelled"].includes(order.lifecycleState),
      canEstimate,
      deal: deal && {
        quoteId: deal.quoteId,
        quoteVersion: deal.quoteVersion,
        revisionId: deal.revisionId,
        colors: colors.map(({ id, quantity, ambiguous }) => ({
          id,
          quantity,
          ambiguous,
        })),
        lines: (deal.lines ?? []).map(
          ({ colorId, colorName, priceVersionId, quantity }) => ({
            colorId,
            colorName,
            priceVersionId,
            quantity,
          }),
        ),
      },
      lines,
      documents: documents.map(
        ({ id, line, kind, reference, happened, amount }) => ({
          id,
          line,
          kind,
          reference,
          happened,
          amount,
        }),
      ),
      shipments: shipments.map(({ id, invoice, departed, eta, items }) => ({
        id,
        invoice,
        departed,
        eta,
        items,
      })),
    };
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }
}
