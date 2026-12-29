import type { PoolClient } from "pg";

// Stored links remain binding even when the ledger is later switched off.
// Some legacy installations predate the ledger or the estimate migrations.
const optionalLinks = {
  quote_fx_prices: "SELECT 1 FROM quote_fx_prices WHERE quote_id=$1",
  quote_plan_estimate_confirmations: "SELECT 1 FROM quote_plan_estimate_confirmations WHERE quote_id=$1",
  quote_revision_followups: "SELECT 1 FROM quote_revision_followups WHERE quote_id=$1 AND selections <> '{}'::jsonb",
  quote_fx_decisions: "SELECT 1 FROM quote_fx_decisions WHERE kind='intent' AND evidence#>>'{selection,quoteId}'=$1",
};

/** Check the entire quote, including hidden revisions and orders. The overview
 * only exposes this bit. Deletion must recheck it after locking the quote. */
export async function quoteDeletionBlocked(client: PoolClient, id: string): Promise<boolean> {
  const available = await client.query<{ name: string }>(
    "SELECT name FROM unnest($1::text[]) AS t(name) WHERE to_regclass(name) IS NOT NULL", [Object.keys(optionalLinks)],
  );
  const extra = Object.entries(optionalLinks).filter(([table]) => available.rows.some(r => r.name === table))
    .map(([, sql]) => "UNION ALL " + sql).join("\n");
  const references = await client.query(
    `SELECT 1 FROM quote_center_revisions WHERE quote_id=$1 AND (metadata#>>'{confirmationSummary,confirmedCount}')::int > 0
     UNION ALL SELECT 1 FROM quote_center_cost_snapshots WHERE quote_id=$1 AND price_version_id IS NOT NULL
       AND (confirmation_metadata IS NOT NULL OR confirmed_garment_price IS NOT NULL OR confirmed_labor_price IS NOT NULL)
     UNION ALL SELECT 1 FROM confirmed_commercial_terms WHERE quote_id=$1
     UNION ALL SELECT 1 FROM quote_price_records WHERE quote_id=$1 AND kind='confirmation'
     UNION ALL SELECT 1 FROM sales_orders WHERE source_quote_id=$1
     UNION ALL SELECT 1 FROM sales_order_commercial_versions WHERE quote_id=$1
     UNION ALL SELECT 1 FROM quote_creation_order_contexts WHERE quote_id=$1
     UNION ALL SELECT 1 FROM sales_order_preparation_commercial_refs WHERE quote_id=$1
     UNION ALL SELECT 1 FROM processing_order_batches WHERE quote_id=$1
     UNION ALL SELECT 1 FROM sales_order_commercial_lines WHERE to_jsonb(sales_order_commercial_lines)->'labor_confirmation_source'->>'quoteId'=$1
     ${extra}
     LIMIT 1`,
    [id],
  );
  return references.rows.length > 0;
}
