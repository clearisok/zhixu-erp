-- Evidence stays outside customer attachments, snapshots and workbooks.
CREATE TABLE quote_price_records (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quote_id text NOT NULL, revision_id text NOT NULL, price_version_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('confirmation','target')),
  business_date date, target numeric CHECK(target>=0),
  proof text CHECK(length(proof)<=1500000),
  actor_id bigint NOT NULL REFERENCES app_users(id), actor_name text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind='target' AND target IS NOT NULL) OR (kind='confirmation' AND business_date IS NOT NULL)),
  FOREIGN KEY (quote_id, revision_id) REFERENCES quote_center_revisions(quote_id,id)
);
CREATE INDEX quote_price_history ON quote_price_records(quote_id,revision_id,kind,price_version_id,id DESC);
CREATE TABLE quote_customer_templates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, content bytea NOT NULL,
  actor_id bigint NOT NULL REFERENCES app_users(id), created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE quote_master_brands ADD COLUMN fx_event_active boolean NOT NULL DEFAULT false;
CREATE TABLE quote_fx_events(
  id uuid PRIMARY KEY, actor_id bigint NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(), new_rate numeric NOT NULL CHECK(new_rate>0),
  plan jsonb NOT NULL, result jsonb NOT NULL
);
