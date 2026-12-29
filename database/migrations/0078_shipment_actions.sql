-- A change to this batch's membership only. Retain both decisions and the
-- evidence shown to the operator, even after a later release or restoration.
CREATE TABLE cargo_shipment_actions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_key TEXT NOT NULL CHECK (group_key ~ '^[0-9a-f]{32}$'),
  line_id TEXT NOT NULL CHECK (line_id ~ '^[0-9a-f]{32}$'),
  basis TEXT NOT NULL CHECK (basis ~ '^[0-9a-f]{64}$'),
  action TEXT NOT NULL CHECK (action IN ('remove','restore')),
  signature TEXT NOT NULL UNIQUE CHECK (signature ~ '^[0-9a-f]{64}$'),
  member JSONB NOT NULL CHECK (
    jsonb_typeof(member) = 'object' AND
    (member->>'id') IS NOT DISTINCT FROM line_id AND
    (member->>'action') IS NOT DISTINCT FROM action
  ),
  captured_at TIMESTAMPTZ NOT NULL,
  actor_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION protect_shipment_actions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'shipment actions are immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER cargo_shipment_actions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON cargo_shipment_actions
  FOR EACH STATEMENT EXECUTE FUNCTION protect_shipment_actions();
