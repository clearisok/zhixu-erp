-- A local attribution, never a declaration or a replacement receipt.
CREATE TABLE cargo_shipment_merges (
  source_key text PRIMARY KEY CHECK (source_key ~ '^[0-9a-f]{32}$'),
  target_key text NOT NULL CHECK (target_key ~ '^[0-9a-f]{32}$' AND target_key <> source_key),
  invoice text NOT NULL CHECK (btrim(invoice) <> ''),
  source_hash text NOT NULL CHECK (source_hash ~ '^[0-9a-f]{64}$'),
  before_hash text NOT NULL CHECK (before_hash ~ '^[0-9a-f]{64}$'),
  after_hash text NOT NULL CHECK (after_hash ~ '^[0-9a-f]{64}$'),
  before_count integer NOT NULL CHECK (before_count > 0),
  members jsonb NOT NULL CHECK (jsonb_typeof(members) = 'array' AND jsonb_array_length(members) > 0),
  source_ids jsonb GENERATED ALWAYS AS (jsonb_path_query_array(members, '$[*].line')) STORED,
  eta date NOT NULL,
  arrived date,
  basis text CHECK (basis IN ('eta', 'manual', 'recorded')),
  captured_at timestamptz NOT NULL,
  actor_id bigint NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (target_key, before_count),
  CHECK ((arrived IS NULL) = (basis IS NULL)),
  CHECK (basis <> 'eta' OR arrived = eta)
);
CREATE FUNCTION protect_shipment_merge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'shipment merges are immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER cargo_shipment_merges_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON cargo_shipment_merges
  FOR EACH STATEMENT EXECUTE FUNCTION protect_shipment_merge();
