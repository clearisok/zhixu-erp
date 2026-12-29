import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { ledgerEnabled, revisionAccess } from "./fx-ledger/common.js";
import type { ServerQuote } from "./model.js";

/** Called under the quote row lock for writes. Shared terms, when present,
 * supersede the inline confirmation. A published price also retains its basis.
 * Only plan ids are read; neither amounts nor customer evidence leave this query. */
export async function confirmedPlans(c: PoolClient, quoteId: string, revisionId: string) {
  const result = await c.query<{ price_version_id: string }>(
    `SELECT s.price_version_id
     FROM quote_center_cost_snapshots s
     LEFT JOIN confirmed_commercial_terms t ON t.ownership_scope='quote'
       AND (t.quote_id,t.revision_id,t.price_version_id)=(s.quote_id,s.revision_id,s.price_version_id)
     WHERE s.quote_id=$1 AND s.revision_id=$2 AND
       CASE WHEN t.id IS NOT NULL THEN t.customer_confirmed_price IS NOT NULL AND t.confirmed_labor_price IS NOT NULL
            ELSE s.confirmation_metadata IS NOT NULL AND s.confirmed_garment_price IS NOT NULL AND s.confirmed_labor_price IS NOT NULL END
     UNION
     SELECT price_version_id FROM quote_fx_prices WHERE quote_id=$1 AND revision_id=$2`,
    [quoteId, revisionId],
  );
  return new Set(result.rows.map((r) => r.price_version_id));
}

export function pricingLocked(): never {
  throw new HttpError(409, "quote_pricing_locked", "本版已有客户确认，修改明细请另建报价版本。改汇或议价请发起调价。");
}

/** Expose one read-only bit to the editor, including roles without access to
 * sales amounts. Revision history still requires the existing separate grant. */
export async function pricingLock(c: PoolClient, actor: TrustedIdentity, quoteId: string, revisionId: string) {
  const row = (
    await c.query(
      `SELECT q.default_revision_id<>r.id OR (r.metadata->>'readOnly')::boolean AS historical
     FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id
     WHERE q.id=$1 AND r.id=$2 AND q.metadata->>'deletedAt' IS NULL
       AND r.metadata#>>'{baseInfo,quoteType}'='distribution'`,
      [quoteId, revisionId],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "quote_revision_not_found", "未找到报价版本");
  revisionAccess(actor, row.historical);
  return { locked: row.historical || (await confirmedPlans(c, quoteId, revisionId)).size > 0 };
}

/** Freezing the old revision to create a new draft is valid. In the same
 * revision only a still-pending plan may gain a confirmation, never new terms
 * or a changed quantity, material, labor, fee, exchange rate or plan set. */
export async function protectConfirmedPricing(c: PoolClient, saved: ServerQuote, next: ServerQuote) {
  if (!ledgerEnabled()) return;
  const before = saved.revisions.find((r) => r.revisionId === saved.defaultRevisionId)!;
  if (before.baseInfo.quoteType !== "distribution") return;
  const after = next.revisions.find((r) => r.revisionId === before.revisionId)!;
  if (isDeepStrictEqual(before, after) || next.defaultRevisionId !== saved.defaultRevisionId) return;
  const locked = await confirmedPlans(c, saved.id, before.revisionId);
  if (!locked.size) return;
  if (!isDeepStrictEqual(before.baseInfo, after.baseInfo) || before.priceVersions.length !== after.priceVersions.length)
    pricingLocked();
  for (const [i, plan] of before.priceVersions.entries()) {
    const updated = after.priceVersions[i];
    const expected = locked.has(plan.id) ? plan : { ...plan, confirmation: updated.confirmation };
    if (!isDeepStrictEqual(expected, updated)) pricingLocked();
  }
}
