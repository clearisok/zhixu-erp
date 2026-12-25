/** Fixed SQL only; current source ownership is a read projection, never a rebinding. */
export function effectiveOrderJoins(attributed: boolean): string {
  if (!attributed) return '';
  return `JOIN sales_order_effective_identities attribution ON attribution.original_order_id=so.id
    LEFT JOIN LATERAL (
      SELECT candidate.original_order_id AS sales_order_id
      FROM sales_order_effective_identities candidate
      JOIN sales_order_source_links trusted_link ON trusted_link.sales_order_id=candidate.original_order_id
        AND trusted_link.source_system='ainuoke' AND trusted_link.source_entity_type='sales_contract'
      JOIN ainuoke_sales_order_contract_mirrors trusted_mirror ON trusted_mirror.sales_order_id=trusted_link.sales_order_id
        AND trusted_mirror.source_id=trusted_link.external_id AND trusted_mirror.sales_contract_no=trusted_link.sales_contract_no
      WHERE (attribution.effective_order_id=so.id AND candidate.effective_order_id=so.id)
         OR (attribution.effective_order_id<>so.id AND candidate.original_order_id=so.id)
      ORDER BY (candidate.original_order_id=so.id) DESC,candidate.original_order_id LIMIT 1
    ) source_owner ON true`;
}
export function sourceOwnerSql(attributed: boolean): string {
  return attributed ? 'COALESCE(source_owner.sales_order_id,so.id)' : 'so.id';
}

/**
 * A factory style is a mutable source attribute. Only Next's current reads
 * may overlay it. Never rebind an order or rewrite the evidence used by a
 * quote, plan, sale or historical snapshot. All aliases are fixed by callers.
 */
export function currentFactoryStyleSql(view: "order" | "cargo" | "mirror") {
  const m = view === "order" ? "mirror" : "m";
  const link = view === "order" ? "sl" : view === "cargo" ? "l" : null;
  const fallback = (link ?? m) + ".inside_order_no";
  if (process.env.WEAVEOPS_NEXT_DIRECT !== "1" ||
      process.env.WEAVEOPS_NEXT_MATERIAL_SYNC !== "1") return fallback;
  const bound = link
    ? `${link}.external_id=${m}.source_id AND ${link}.sales_contract_no=${m}.sales_contract_no`
    : `EXISTS (SELECT 1 FROM sales_order_source_links bound
        WHERE bound.sales_order_id=m.sales_order_id AND bound.source_system='ainuoke'
        AND bound.source_entity_type='sales_contract' AND bound.external_id=m.source_id
        AND bound.sales_contract_no=m.sales_contract_no)`;
  return `COALESCE((SELECT CASE WHEN count(*)=1 THEN max(NULLIF(btrim(current_entry.inside_order_no),'')) END
    FROM ainuoke_catalog_entries current_entry
    JOIN ainuoke_source_profiles current_profile ON current_profile.source_key=current_entry.source_key
      AND current_profile.enabled AND current_profile.catalog_run_id=current_entry.observed_run_id
    JOIN ainuoke_catalog_runs current_run ON current_run.id=current_profile.catalog_run_id
      AND current_run.source_key=current_profile.source_key
      AND current_run.account_fingerprint=current_profile.account_fingerprint
    JOIN ainuoke_sync_controls current_control ON current_control.source_key=current_profile.source_key
      AND current_control.operator_id=current_run.actor_user_id
    WHERE (SELECT count(*) FROM ainuoke_source_profiles WHERE enabled)=1
      AND current_entry.visible AND current_entry.source_id=${m}.source_id
      AND current_entry.sales_contract_no=${m}.sales_contract_no AND ${bound}
      AND current_run.captured_at >= ${m}.fetched_at), ${fallback})`;
}
