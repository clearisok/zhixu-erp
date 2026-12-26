import type { PoolClient } from "pg";
import { sourceKey, type FxSource } from "../../../features/quote-center/model/fx-ledger.js";
import { readCostSnapshots } from "../repository.js";
import { canonicalDecimal } from "../model.js";
import type { findTermsByQuoteProvenance } from "../../confirmed-commercial-terms/repository.js";
import { calendars, original, type Revision, type Plan, type Price } from "./calendar.js";

export type Entry = FxSource & {
  confirmed: string | null;
  code: string;
  version: number;
  revision: Revision;
  plan: Plan;
  current: boolean;
  brand: string;
  brandVersion: number;
  active: boolean;
  conflict: boolean;
  origin: Price | null;
  deleted: boolean;
};
/** Fixed number of round trips for a page, including all revisions and CCT rows.
 * A historical display may include deleted quotes. New commands never do. */
export async function loadBooks(c: PoolClient, ids: string[]) {
  const book = await calendars(c, ids),
    entries = new Map<string, Entry>();
  if (!ids.length) return { book, entries };
  const rows = (
    await c.query(
      `SELECT q.id,q.version,q.quote_code,q.default_revision_id,q.metadata->>'deletedAt' AS deleted,
  r.id AS rid,r.metadata AS revision,p.id AS pid,p.metadata AS plan,p.quantity::text,s.id AS snapshot,b.version AS brand_version,b.name,b.status
  FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id
  JOIN quote_center_price_versions p ON p.quote_id=q.id AND p.revision_id=r.id
  JOIN quote_center_cost_snapshots s ON s.quote_id=q.id AND s.revision_id=r.id AND s.price_version_id=p.id
  LEFT JOIN quote_master_brands b ON b.id=r.metadata->'baseInfo'->>'brandId'
  WHERE q.id=ANY($1::text[]) ORDER BY q.id,r.position DESC,p.position`,
      [ids],
    )
  ).rows;
  const costs = await readCostSnapshots(
    c,
    rows.map((x) => x.snapshot),
    true,
  );
  const terms = (
    await c.query<NonNullable<Awaited<ReturnType<typeof findTermsByQuoteProvenance>>>>(
      "SELECT * FROM confirmed_commercial_terms WHERE ownership_scope='quote' AND quote_id=ANY($1::text[])",
      [ids],
    )
  ).rows;
  const bySource = new Map(
    terms.map((t) => [
      sourceKey({ quoteId: t.quote_id!, revisionId: t.revision_id!, priceVersionId: t.price_version_id! }),
      t,
    ]),
  );
  for (const row of rows) {
    const triple = { quoteId: row.id, revisionId: row.rid, priceVersionId: row.pid },
      key = sourceKey(triple);
    const plan: Plan = {
      ...row.plan,
      id: row.pid,
      quantity: row.quantity === null ? null : canonicalDecimal(row.quantity),
      ...costs.get(row.snapshot),
    };
    const revision: Revision = { ...row.revision, revisionId: row.rid, priceVersions: [plan] };
    const origin = await original(c, row.id, revision, plan, bySource.get(key) ?? null);
    const frozen = book.get(key);
    const conflict = !!frozen && origin?.originHash !== frozen[0].originHash;
    if (!frozen && origin) book.set(key, [origin]);
    entries.set(key, {
      ...triple,
      confirmed: bySource.has(key)
        ? bySource.get(key)!.customer_confirmed_price
        : (plan.confirmation?.confirmedGarmentPrice ?? null),
      code: row.quote_code,
      version: row.version,
      revision,
      plan,
      current: row.default_revision_id === row.rid,
      brand: row.name ?? revision.baseInfo.brandName,
      brandVersion: row.brand_version,
      active: row.status === "active",
      deleted: !!row.deleted,
      origin,
      conflict,
    });
  }
  return { book, entries };
}
export type Books = Awaited<ReturnType<typeof loadBooks>>;
