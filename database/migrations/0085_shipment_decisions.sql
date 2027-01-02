-- Opinions never replace a receipt or change the allocations of a ticket.
-- The sole membership decision is bound to an entire undeclared Express group.
CREATE TABLE cargo_shipment_decisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_key text NOT NULL CHECK (group_key ~ '^[0-9a-f]{32}$'),
  line_id text CHECK (line_id ~ '^[0-9a-f]{32}$'),
  basis text NOT NULL CHECK (basis ~ '^[0-9a-f]{64}$'),
  choice text NOT NULL CHECK (choice IN
    ('express','waitDocs','wrongOwner','waitProof','correct','keep','keepDate',
     'match','waitBalance','wrongQty','waitUnit','wrongUnit','keepLine','waitIssue')),
  waybill text UNIQUE CHECK (waybill ~ '^[A-Z0-9][A-Z0-9._/-]{0,63}$'),
  document_key text UNIQUE CHECK (document_key ~ '^[0-9a-f]{64}$'),
  member_ids jsonb,
  facts jsonb NOT NULL CHECK (jsonb_typeof(facts) = 'object'),
  signature text UNIQUE NOT NULL CHECK (signature ~ '^[0-9a-f]{64}$'),
  captured_at timestamptz NOT NULL,
  actor_id bigint NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (CASE WHEN choice = 'express' THEN
    line_id IS NULL AND waybill IS NOT NULL AND document_key IS NOT NULL AND
    member_ids IS NOT NULL AND jsonb_typeof(member_ids) = 'array' AND jsonb_array_length(member_ids) > 0
  ELSE waybill IS NULL AND document_key IS NULL AND member_ids IS NULL END)
);
CREATE UNIQUE INDEX cargo_express_original ON cargo_shipment_decisions(group_key)
  WHERE choice = 'express';
CREATE TRIGGER cargo_shipment_decisions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON cargo_shipment_decisions FOR EACH STATEMENT EXECUTE FUNCTION protect_shipment_actions();

-- An invoice may disappear after receipt. Compare its allocation IDs without
-- granting the application access to historic member details or actor IDs.
CREATE VIEW cargo_arrival_scope WITH (security_barrier = true) AS
  SELECT group_key, ARRAY(
    SELECT member->>'line' FROM jsonb_array_elements(members) member
    WHERE member->>'line' ~ '^[0-9a-f]{32}$'
  ) AS line_ids
  FROM cargo_batch_arrivals;
