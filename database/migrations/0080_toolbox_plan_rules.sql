-- No invoice data. Version zero is the built-in rule until the first admin save.
CREATE TABLE toolbox_plan_rules (
  version integer PRIMARY KEY CHECK (version > 0),
  previous_version integer GENERATED ALWAYS AS (NULLIF(version - 1, 0)) STORED
    REFERENCES toolbox_plan_rules(version),
  exchange_rate numeric NOT NULL CHECK (exchange_rate > 0 AND exchange_rate < 1000 AND scale(exchange_rate) <= 6),
  tax_factor numeric NOT NULL CHECK (tax_factor BETWEEN 1 AND 2 AND scale(tax_factor) <= 6),
  uplift_factor numeric NOT NULL CHECK (uplift_factor BETWEEN 1 AND 2 AND scale(uplift_factor) <= 6),
  actor_id bigint NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION protect_toolbox_plan_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'toolbox plan rules are immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER toolbox_plan_rules_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON toolbox_plan_rules
  FOR EACH STATEMENT EXECUTE FUNCTION protect_toolbox_plan_rule();
