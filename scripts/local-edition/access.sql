-- Local copy only. Run as owner during explicit provisioning, never at startup.
-- Restoring the old ACL does not grant runtime rights on newly added objects.
CREATE TABLE IF NOT EXISTS wo_edition_install (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  install_id uuid NOT NULL UNIQUE,
  captured_at timestamptz NOT NULL,
  source_digest text NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$')
);
GRANT SELECT, INSERT (user_id, manual_upload, review_draft),
  UPDATE (manual_upload, review_draft, legacy, revision) ON toolbox_user_grants TO quote_trial;
GRANT SELECT ON wo_edition_install, wo_cargo_balance_v3 TO quote_trial;
GRANT SELECT (version, exchange_rate, tax_factor, uplift_factor),
  INSERT (version, exchange_rate, tax_factor, uplift_factor, actor_id)
  ON toolbox_plan_rules TO quote_trial;
GRANT SELECT, INSERT (id, owner_id, supplier, target, invoice_count, calculation, rule, application)
  ON toolbox_plan_records TO quote_trial;
GRANT SELECT, INSERT (record_id, attempt, request_id, state, pp, message)
  ON toolbox_plan_events TO quote_trial;
GRANT SELECT (owner_id, version, groups), INSERT (owner_id, version, groups)
  ON personal_material_field_revisions TO quote_trial;
GRANT SELECT (source_ids, source_key, target_key, invoice, source_hash, before_hash, after_hash, before_count, eta, arrived, basis),
  INSERT (source_key, target_key, invoice, source_hash, before_hash, after_hash, before_count, members, eta, arrived, basis, captured_at, actor_id)
  ON cargo_shipment_merges TO quote_trial;
GRANT SELECT (group_key, fingerprint, arrived),
  INSERT (group_key, fingerprint, members, captured_at, departed, arrived, actor_id)
  ON cargo_batch_arrivals TO quote_trial;
GRANT SELECT (id, group_key, line_id, basis, action, created_at),
  INSERT (group_key, line_id, basis, action, signature, member, captured_at, actor_id)
  ON cargo_shipment_actions TO quote_trial;
GRANT SELECT (id, group_key, line_id, basis, choice, waybill, document_key, member_ids, created_at),
  INSERT (group_key, line_id, basis, choice, waybill, document_key, member_ids, facts, signature, captured_at, actor_id)
  ON cargo_shipment_decisions TO quote_trial;
GRANT SELECT (id, operation_id, group_key, kind, happened, fingerprint, members),
  INSERT (operation_id, group_key, kind, departed, happened, fingerprint, signature, members, captured_at, actor_id)
  ON cargo_freight_events TO quote_trial;
GRANT SELECT (group_key, line_ids) ON cargo_arrival_scope TO quote_trial;
GRANT SELECT, INSERT ON material_demand_decisions, material_demand_unit_rules TO quote_trial;
GRANT SELECT, INSERT, UPDATE (name, ordinal), DELETE ON personal_order_groups TO quote_trial;
GRANT SELECT, INSERT, DELETE ON personal_order_group_members TO quote_trial;
GRANT SELECT (owner_id, version), INSERT (owner_id, version, changes)
  ON personal_order_group_revisions TO quote_trial;
GRANT SELECT, INSERT ON quote_price_records, quote_customer_templates, quote_fx_events,
  wo_cargo_history, wo_cargo_issue_links, wo_quote_archive_events TO quote_trial;
GRANT SELECT, INSERT, UPDATE ON wo_cargo_lines, wo_cargo_documents, wo_cargo_allocations,
  wo_cargo_shipments TO quote_trial;
GRANT USAGE, SELECT ON SEQUENCE wo_cargo_history_seq_seq, quote_price_records_id_seq,
  quote_customer_templates_id_seq TO quote_trial;
-- No local process needs the ability to rewrite migration or sync history.
REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM quote_trial;
GRANT SELECT, INSERT, UPDATE (publication,captured_at,baseline,gap_from,gap_to,initial)
  ON material_change_heads TO quote_trial;
GRANT SELECT, INSERT ON material_change_events TO quote_trial;
GRANT SELECT (owner_id,event_id), INSERT (owner_id,event_id) ON material_change_reads TO quote_trial;
GRANT SELECT, INSERT (binding,sales_order_id,source_id,contract,anchor,actor_id,request_id,body)
  ON material_follow_notes TO quote_trial;
-- #204. Append only. No existing order, source or financial grants are extended.
GRANT SELECT, INSERT ON quote_fx_batches, quote_fx_drafts, quote_fx_prices, quote_fx_brand_rates,
  quote_fx_defaults, quote_fx_adoptions, quote_fx_decisions, quote_fx_receipts, quote_fx_observations TO quote_trial;
GRANT USAGE ON SEQUENCE quote_fx_batches_seq_seq, quote_fx_prices_seq_seq, quote_fx_brand_rates_seq_seq,
  quote_fx_decisions_seq_seq, quote_fx_observations_seq_seq TO quote_trial;
-- #275. Plan reviews, confirmation bindings and revision follow-ups are append-only.
GRANT SELECT, INSERT ON quote_plan_estimates, quote_plan_estimate_confirmations, quote_revision_followups TO quote_trial;
GRANT USAGE ON SEQUENCE quote_plan_estimate_confirmations_seq_seq TO quote_trial;
-- R16. The runtime maintains one shared draft. Revisions are append-only.
GRANT SELECT, INSERT (data), UPDATE (data) ON production_board_workspace TO quote_trial;
GRANT SELECT, INSERT (revision, actor_id, request_id, action, plan, release) ON production_board_journal TO quote_trial;
