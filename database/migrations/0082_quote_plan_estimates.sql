-- Append-only independent internal estimates. A source plan's physical row
-- is rewritten on every aggregate save. The revision, however, is stable.
-- No legacy estimate is automatically reassigned or copied to another plan.
CREATE TABLE quote_plan_estimates (
  quote_id text NOT NULL, revision_id text NOT NULL, price_version_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  quote_version integer NOT NULL CHECK (quote_version > 0),
  source_values jsonb NOT NULL CHECK (jsonb_typeof(source_values) = 'object'),
  estimate_values jsonb NOT NULL CHECK (jsonb_typeof(estimate_values) = 'object'),
  review_rate numeric CHECK (review_rate > 0 AND review_rate < 'Infinity'),
  actor_id bigint REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (quote_id,revision_id,price_version_id,version),
  FOREIGN KEY (quote_id,revision_id) REFERENCES quote_center_revisions(quote_id,id),
  CHECK (actor_id IS NOT NULL OR source_values = estimate_values)
);

-- Original confirmations may predate the first ledger publication. Bind their
-- immutable cost evidence now, without creating or inferring an FX publication.
CREATE TABLE quote_plan_estimate_confirmations (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quote_id text NOT NULL, revision_id text NOT NULL, price_version_id text NOT NULL,
  price_id text NOT NULL, estimate_version integer NOT NULL,
  record_id bigint UNIQUE REFERENCES quote_price_records(id),
  evidence text CHECK(length(evidence) BETWEEN 1 AND 256),
  rate numeric CHECK (rate > 0 AND rate < 'Infinity'),
  total numeric CHECK (total >= 0 AND total < 'Infinity'),
  actor_id bigint NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (quote_id,revision_id,price_version_id,estimate_version)
    REFERENCES quote_plan_estimates(quote_id,revision_id,price_version_id,version)
);
CREATE INDEX quote_plan_estimate_prices
  ON quote_plan_estimate_confirmations(quote_id,revision_id,price_version_id,price_id,seq DESC);
CREATE FUNCTION preserve_plan_estimate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'plan estimate history is immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER preserve_estimates BEFORE UPDATE OR DELETE ON quote_plan_estimates
  FOR EACH ROW EXECUTE FUNCTION preserve_plan_estimate();
CREATE TRIGGER preserve_estimate_confirmations BEFORE UPDATE OR DELETE ON quote_plan_estimate_confirmations
  FOR EACH ROW EXECUTE FUNCTION preserve_plan_estimate();
