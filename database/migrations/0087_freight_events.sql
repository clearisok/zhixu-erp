-- An operation can cover several invoices at the port. Factory observations
-- are append-only per ticket. Only the verified portions are receipt evidence.
CREATE TABLE cargo_freight_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operation_id uuid NOT NULL,
  group_key text NOT NULL CHECK (group_key ~ '^[0-9a-f]{32}$'),
  kind text NOT NULL CHECK (kind IN ('port','factory')),
  departed date NOT NULL,
  happened date NOT NULL CHECK (happened >= departed),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  signature text NOT NULL UNIQUE CHECK (signature ~ '^[0-9a-f]{64}$'),
  members jsonb NOT NULL CHECK (jsonb_typeof(members)='array' AND jsonb_array_length(members)>0),
  captured_at timestamptz NOT NULL,
  actor_id bigint NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (happened <= (created_at AT TIME ZONE 'Asia/Shanghai')::date),
  UNIQUE (group_key, operation_id)
);
CREATE UNIQUE INDEX cargo_freight_one_port ON cargo_freight_events(group_key) WHERE kind='port';
CREATE TRIGGER cargo_freight_events_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON cargo_freight_events FOR EACH STATEMENT EXECUTE FUNCTION protect_shipment_actions();
