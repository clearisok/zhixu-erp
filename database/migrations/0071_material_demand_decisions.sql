-- Empty, additive ledgers. An undo/disable is another version with SQL NULL,
-- never deletion. The previous-version FK also disallows skipped revisions.
CREATE TABLE material_demand_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_order_id UUID NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  demand_key TEXT NOT NULL CHECK (demand_key ~ '^[a-f0-9]{64}$'),
  version INTEGER NOT NULL CHECK (version > 0),
  previous_version INTEGER GENERATED ALWAYS AS (NULLIF(version - 1, 0)) STORED,
  actor_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  decision JSONB,
  UNIQUE (sales_order_id, demand_key, version),
  FOREIGN KEY (sales_order_id, demand_key, previous_version)
    REFERENCES material_demand_decisions(sales_order_id, demand_key, version),
  CHECK (decision IS NULL OR (
    jsonb_typeof(decision) = 'object'
    AND decision ?& ARRAY['fingerprint','quantity','unit','label','style','color','name','sourceIds','selection','reason']
    AND jsonb_typeof(decision->'fingerprint') = 'string'
    AND decision->>'fingerprint' ~ '^[a-f0-9]{64}$'
    AND jsonb_typeof(decision->'quantity') = 'number' AND (decision->>'quantity')::numeric >= 0
    AND jsonb_typeof(decision->'unit') = 'string'
    AND jsonb_typeof(decision->'label') = 'string'
    AND jsonb_typeof(decision->'style') = 'string'
    AND jsonb_typeof(decision->'color') = 'string'
    AND jsonb_typeof(decision->'name') = 'string'
    AND jsonb_typeof(decision->'reason') = 'string'
    AND jsonb_typeof(decision->'sourceIds') = 'array'
    AND jsonb_typeof(decision->'selection') = 'object'
    AND (decision#>>'{selection,kind}' = 'purchase'
      OR (decision#>>'{selection,kind}' = 'lines'
          AND jsonb_typeof(decision#>'{selection,ids}') = 'array'
          AND decision#>'{selection,ids}' <> '[]'::jsonb))
  ) IS TRUE)
);
CREATE INDEX material_demand_decisions_recent ON material_demand_decisions (created_at DESC, version DESC, id DESC);
CREATE TRIGGER material_demand_effective_owner BEFORE INSERT ON material_demand_decisions
  FOR EACH ROW EXECUTE FUNCTION protect_effective_order_business_write('sales_order_id');

-- Directional, shared across orders. Never infer an inverse or cross-material conversion.
CREATE TABLE material_demand_unit_rules (
  kind TEXT NOT NULL CHECK (kind IN ('面料','辅料')),
  name TEXT NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 200),
  from_unit TEXT NOT NULL CHECK (from_unit = btrim(from_unit) AND length(from_unit) BETWEEN 1 AND 64),
  to_unit TEXT NOT NULL CHECK (to_unit = btrim(to_unit) AND length(to_unit) BETWEEN 1 AND 64 AND to_unit <> from_unit),
  version INTEGER NOT NULL CHECK (version > 0),
  previous_version INTEGER GENERATED ALWAYS AS (NULLIF(version - 1, 0)) STORED,
  actor_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  factor NUMERIC CHECK (factor > 0 AND factor <= 1000000000 AND trunc(factor,8) = factor),
  PRIMARY KEY (kind, name, from_unit, to_unit, version),
  FOREIGN KEY (kind, name, from_unit, to_unit, previous_version)
    REFERENCES material_demand_unit_rules(kind, name, from_unit, to_unit, version)
);

CREATE FUNCTION protect_material_demand_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'material demand history is immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER material_demand_decisions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON material_demand_decisions
  FOR EACH STATEMENT EXECUTE FUNCTION protect_material_demand_history();
CREATE TRIGGER material_demand_unit_rules_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON material_demand_unit_rules
  FOR EACH STATEMENT EXECUTE FUNCTION protect_material_demand_history();
