import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { ledgerEnabled } from "../quotes/fx-ledger/common.js";
import { loadBooks } from "../quotes/fx-ledger/books.js";
import { orderHeads, readCandidates } from "../quotes/fx-ledger/orders.js";
import { currentPlan } from "../quotes/fx-ledger/reviews.js";
import { readClosingBasisInTransaction } from "./basis-service.js";
import { compareDecimals, closingFail } from "./contract.js";
import type { ClosingAllocationRecord } from "./repository.js";

// A directory observation is not a change of price. Only a trusted, unresolved
// switch of adopted price needs an explicit business decision before closing.
export async function pendingSaleReviews(c: PoolClient, ids: string[]) {
  if (!ledgerEnabled() || !ids.length) return false;
  const scope = (
    await c.query<{ id: string }>(
      `SELECT h.sales_order_id::text AS id FROM sales_order_commercial_heads h
 JOIN sales_order_commercial_versions v ON v.id=h.current_version_id
 WHERE h.sales_order_id=ANY($1::uuid[]) AND EXISTS(SELECT 1 FROM quote_fx_prices p WHERE p.quote_id=v.quote_id
   AND p.revision_id=v.revision_id AND p.event_id IS NOT NULL) ORDER BY h.sales_order_id`,
      [ids],
    )
  ).rows;
  for (let i = 0; i < scope.length; i += 100) {
    const heads = await orderHeads(c, { orders: scope.slice(i, i + 100).map((r) => r.id) });
    const books = await loadBooks(c, [...new Set(heads.map((h) => h.quoteId))]);
    for (const candidate of await readCandidates(c, heads)) {
      const { proposal } = currentPlan(candidate, books);
      // A skipped batch may be superseded by a later offer, but it is not
      // a decision to keep the current sale. Only count an actionable target.
      if (proposal.pending || (proposal.skipped && proposal.applicable && !proposal.kept && !proposal.reason))
        return true;
    }
  }
  return false;
}
const same = (x: string | null, y: string | null) => (x === null || y === null ? x === y : compareDecimals(x, y) === 0);

/** Only open -> confirmed. Never reinterpret a frozen historical period.
 * Active quantity and month-line coverage are checked by the month owner.
 * Existing period writes freeze all physical orders before this second check. */
export async function verifySaleAdoptions(c: PoolClient, actor: TrustedIdentity, rows: ClosingAllocationRecord[]) {
  if (!ledgerEnabled()) return;
  const sales = new Map<string, ClosingAllocationRecord[]>();
  for (const row of rows) {
    if (row.status !== "active" || !row.snapshot.channels.sales) continue;
    const list = sales.get(row.orderId) ?? [];
    list.push(row);
    sales.set(row.orderId, list);
  }
  for (const [id, items] of sales) {
    const current = await readClosingBasisInTransaction(c, actor, id);
    const byColor = new Map(current.priceLines.map((l) => [l.colorId, l]));
    for (const { snapshot: s } of items) {
      const line = byColor.get(s.colorId),
        sale = line?.garmentSale;
      if (
        id !== s.order.id ||
        current.commercial?.id !== s.commercial.id ||
        current.commercial.version !== s.commercial.version ||
        line?.priceVersionId !== s.commercial.priceVersionId ||
        line.commercialVersionId !== s.commercial.id ||
        !same(current.order.quantity, s.quantityBasis.order) ||
        !same(line.quantity, s.quantityBasis.color) ||
        sale?.visibility !== "allowed" ||
        sale.eligibility.state !== "eligible" ||
        !sale.value ||
        sale.value.price === null ||
        !s.prices.sale ||
        !same(sale.value.price, s.prices.sale.price)
      ) {
        closingFail(409, "closing_sale_reconciliation_required");
      }
    }
  }
  if (await pendingSaleReviews(c, [...sales.keys()])) closingFail(409, "closing_pending_sale_review");
}
