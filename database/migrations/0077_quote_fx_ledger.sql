-- Additive only. Do not infer applicability dates from legacy quote_fx_events.
-- A batch is an immutable publication. Appending another style never edits it.
CREATE TABLE quote_fx_batches (
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES quote_fx_batches(id),
  rate numeric(9,6) NOT NULL CHECK (rate > 0 AND rate < 1000),
  starts_on date NOT NULL, reason text NOT NULL CHECK (btrim(reason) <> ''),
  actor_id bigint NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  UNIQUE(id,event_id)
);
CREATE INDEX quote_fx_by_event ON quote_fx_batches(event_id,seq);
CREATE TABLE quote_fx_drafts (
  id uuid NOT NULL, version integer NOT NULL CHECK (version>0),
  actor_id bigint NOT NULL REFERENCES app_users(id),
  body jsonb NOT NULL CHECK (jsonb_typeof(body)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(actor_id,id,version)
);

-- The revision is stable. The existing repository deletes/reinserts physical
-- price version & cost rows when saving a revision, so keep the snapshot here.
CREATE TABLE quote_fx_prices (
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  id text PRIMARY KEY, batch_id uuid, event_id uuid,
  quote_id text NOT NULL, revision_id text NOT NULL, price_version_id text NOT NULL,
  predecessor text, starts_on date, rate numeric NOT NULL CHECK (rate>0 AND rate<'Infinity'),
  quoted numeric NOT NULL CHECK (quoted>=0 AND quoted<'Infinity'),
  confirmed numeric NOT NULL CHECK (confirmed>=0 AND confirmed<'Infinity'),
  confirmed_on date NOT NULL, evidence text NOT NULL,
  origin_hash text NOT NULL CHECK (length(origin_hash)=64),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  actor_id bigint NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (quote_id,revision_id) REFERENCES quote_center_revisions(quote_id,id),
  FOREIGN KEY (batch_id,event_id) REFERENCES quote_fx_batches(id,event_id) MATCH FULL DEFERRABLE INITIALLY DEFERRED,
  UNIQUE (event_id,quote_id,revision_id,price_version_id),
  UNIQUE (id,quote_id,revision_id,price_version_id),
  FOREIGN KEY (predecessor,quote_id,revision_id,price_version_id)
    REFERENCES quote_fx_prices(id,quote_id,revision_id,price_version_id),
  CHECK ((batch_id IS NULL AND predecessor IS NULL AND starts_on IS NULL)
    OR (batch_id IS NOT NULL AND starts_on IS NOT NULL AND predecessor IS NOT NULL AND predecessor<>id AND btrim(evidence)<>''))
);
CREATE UNIQUE INDEX quote_fx_original ON quote_fx_prices(quote_id,revision_id,price_version_id) WHERE batch_id IS NULL;
CREATE INDEX quote_fx_calendar ON quote_fx_prices(quote_id,revision_id,price_version_id,starts_on DESC,seq DESC);
CREATE TABLE quote_fx_brand_rates (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, brand_id text NOT NULL REFERENCES quote_master_brands(id),
  event_id uuid REFERENCES quote_fx_batches(id), batch_id uuid REFERENCES quote_fx_batches(id),
  effective_on date NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date,
  rate numeric CHECK(rate>0 AND rate<'Infinity'), active boolean NOT NULL,
  actor_id bigint NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(brand_id,event_id), CHECK (NOT active OR rate IS NOT NULL)
);
CREATE INDEX quote_fx_policy_date ON quote_fx_brand_rates(brand_id,effective_on DESC,seq DESC);
CREATE TABLE quote_fx_defaults (
  quote_id text NOT NULL, revision_id text NOT NULL, price_version_id text NOT NULL,
  quote_version integer NOT NULL DEFAULT 1 CHECK(quote_version>0),
  brand_id text NOT NULL REFERENCES quote_master_brands(id),
  policy_seq bigint REFERENCES quote_fx_brand_rates(seq),
  quote_day date NOT NULL, actual_rate numeric NOT NULL CHECK(actual_rate>0 AND actual_rate<'Infinity'),
  override_reason text, actor_id bigint NOT NULL REFERENCES app_users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(quote_id,quote_version,revision_id,price_version_id),
  CHECK (policy_seq IS NOT NULL OR nullif(btrim(override_reason),'') IS NOT NULL),
  FOREIGN KEY(quote_id,revision_id) REFERENCES quote_center_revisions(quote_id,id)
);
-- Every newly adopted FX basis follows the actual immutable commercial line.
CREATE TABLE quote_fx_adoptions (
  line_id uuid PRIMARY KEY REFERENCES sales_order_commercial_lines(id),
  price_id text NOT NULL REFERENCES quote_fx_prices(id),
  delivery_date date NOT NULL, evidence_hash text NOT NULL,
  basis numeric NOT NULL CHECK (basis>=0 AND basis<'Infinity')
);
CREATE INDEX quote_fx_by_price ON quote_fx_adoptions(price_id);
CREATE TABLE quote_fx_decisions (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sales_order_id uuid NOT NULL REFERENCES sales_orders(id), commercial_version_id uuid,
  FOREIGN KEY (sales_order_id,commercial_version_id)
    REFERENCES sales_order_commercial_versions(sales_order_id,id),
  kind text NOT NULL CHECK(kind IN ('date','keep_date','apply','keep','lock','unlock','verify','finance','skip','intent')),
  target text NOT NULL, reason text NOT NULL CHECK (btrim(reason)<>''),
  evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object'),
  actor_id bigint NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Enforce the same transaction-level freeze as the legacy commercial head.
-- Quote-only exclusions do not change the order. Finance has a separate gate.
CREATE TRIGGER order_command_gate_fx BEFORE INSERT ON quote_fx_decisions FOR EACH ROW
  WHEN (NEW.kind NOT IN ('skip','finance')) EXECUTE FUNCTION protect_order_command_write();
CREATE INDEX quote_fx_latest_decision ON quote_fx_decisions(sales_order_id,kind,seq DESC);
CREATE TABLE quote_fx_receipts (
  actor_id bigint NOT NULL REFERENCES app_users(id), request_id uuid NOT NULL,
  action text NOT NULL, payload_hash text NOT NULL CHECK(length(payload_hash)=64),
  result jsonb NOT NULL CHECK (jsonb_typeof(result)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(actor_id,request_id)
);
-- Durable transition stream. No initial scan or new order creates a date
-- change. A→B→A advances the generation even when the final value is equal.
CREATE TABLE quote_fx_observations (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, source_id text NOT NULL, contract_no text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('catalog','mirror')),
  previous_date text, observed_date text, evidence text NOT NULL, source_key text, conflicting_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX quote_fx_observed ON quote_fx_observations(source_id,contract_no,seq DESC);
CREATE FUNCTION quote_fx_observe_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='ainuoke_catalog_entries' THEN
    INSERT INTO quote_fx_observations(source_id,contract_no,kind,previous_date,observed_date,evidence,source_key)
      VALUES(NEW.source_id,NEW.sales_contract_no,'catalog',OLD.delivery_date,NEW.delivery_date,NEW.observed_run_id::text,NEW.source_key);
  ELSE
    INSERT INTO quote_fx_observations(source_id,contract_no,kind,previous_date,observed_date,evidence,conflicting_at)
      VALUES(NEW.source_id,NEW.sales_contract_no,'mirror',OLD.contract_delivery_date,NEW.contract_delivery_date,NEW.source_hash,
        CASE WHEN OLD.fetched_at=NEW.fetched_at THEN NEW.fetched_at END);
  END IF;
  RETURN NULL;
END; $$;
CREATE TRIGGER quote_fx_catalog_change AFTER UPDATE ON ainuoke_catalog_entries FOR EACH ROW
  WHEN (current_setting('weaveops.fx_capture',true)='on' AND
    (NEW.delivery_date IS DISTINCT FROM OLD.delivery_date OR NEW.visible IS DISTINCT FROM OLD.visible))
  EXECUTE FUNCTION quote_fx_observe_date();
CREATE TRIGGER quote_fx_mirror_change AFTER UPDATE ON ainuoke_sales_order_contract_mirrors FOR EACH ROW
  WHEN (current_setting('weaveops.fx_capture',true)='on' AND NEW.contract_delivery_date IS DISTINCT FROM OLD.contract_delivery_date)
  EXECUTE FUNCTION quote_fx_observe_date();
CREATE FUNCTION quote_fx_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'published FX history is immutable' USING ERRCODE='23514';
END; $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['batches','drafts','prices','brand_rates','defaults','adoptions','decisions','receipts','observations']
  LOOP
    EXECUTE format('CREATE TRIGGER preserve_fx BEFORE UPDATE OR DELETE ON quote_fx_%I FOR EACH ROW EXECUTE FUNCTION quote_fx_immutable()',t);
  END LOOP;
END; $$;
