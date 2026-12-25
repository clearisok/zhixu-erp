-- A receipt is an observation of the complete, dated Next invoice/express batch.
-- Preserve the actual members, including effective owners, independent of later syncs.
CREATE TABLE cargo_batch_arrivals (
  group_key TEXT PRIMARY KEY CHECK (group_key ~ '^[0-9a-f]{32}$'),
  fingerprint TEXT NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  members JSONB NOT NULL CHECK (jsonb_typeof(members) = 'array' AND jsonb_array_length(members) > 0),
  captured_at TIMESTAMPTZ NOT NULL,
  departed DATE NOT NULL,
  arrived DATE NOT NULL CHECK (arrived >= departed),
  actor_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK (arrived <= (created_at AT TIME ZONE 'Asia/Shanghai')::date)
);
CREATE FUNCTION protect_batch_arrival() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'batch arrivals are immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER cargo_batch_arrivals_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON cargo_batch_arrivals
  FOR EACH STATEMENT EXECUTE FUNCTION protect_batch_arrival();
