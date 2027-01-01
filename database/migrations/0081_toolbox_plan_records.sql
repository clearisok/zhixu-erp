-- Only an explicit confirmation creates a snapshot. Never persist the upload.
CREATE TABLE toolbox_plan_records (
  id uuid PRIMARY KEY,
  owner_id bigint NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  supplier text NOT NULL CHECK (length(supplier) > 0),
  target numeric(22,2) NOT NULL CHECK (target > 0),
  invoice_count integer NOT NULL CHECK (invoice_count > 0),
  calculation jsonb NOT NULL CHECK (jsonb_typeof(calculation) = 'object'),
  rule jsonb NOT NULL CHECK (jsonb_typeof(rule) = 'object'),
  application jsonb NOT NULL CHECK (jsonb_typeof(application->'ids') = 'array')
);
CREATE INDEX toolbox_plan_owner_idx ON toolbox_plan_records (owner_id, created_at DESC, id DESC);
CREATE INDEX toolbox_plan_sources_idx ON toolbox_plan_records USING gin ((application->'ids'));

-- One durable intent per attempt, followed by at most one receipt. An intent
-- without a receipt remains reserved even if the application process restarts.
CREATE TABLE toolbox_plan_events (
  record_id uuid NOT NULL REFERENCES toolbox_plan_records(id) ON DELETE RESTRICT,
  attempt integer NOT NULL CHECK (attempt > 0),
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL CHECK (state IN ('processing','draft','uncertain','rejected')),
  receipt boolean GENERATED ALWAYS AS (state <> 'processing') STORED,
  pp text NOT NULL DEFAULT '' CHECK (pp = '' OR pp ~ '^PP[0-9]{7}$'),
  message text NOT NULL DEFAULT '' CHECK (length(message) <= 500),
  CHECK (CASE WHEN state = 'draft' THEN pp <> '' WHEN state = 'uncertain' THEN true ELSE pp = '' END),
  PRIMARY KEY (record_id, attempt, receipt),
  UNIQUE (request_id, receipt)
);

CREATE FUNCTION protect_toolbox_plan_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'invoice plan history is immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER toolbox_plan_records_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON toolbox_plan_records
  FOR EACH STATEMENT EXECUTE FUNCTION protect_toolbox_plan_history();
CREATE TRIGGER toolbox_plan_events_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON toolbox_plan_events
  FOR EACH STATEMENT EXECUTE FUNCTION protect_toolbox_plan_history();
