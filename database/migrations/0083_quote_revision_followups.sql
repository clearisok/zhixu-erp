-- No row means a legacy revision. An explicit empty object means the user
-- selected no orders. Pin each choice to its adopted source or saved intent,
-- without changing the order, its commercial terms or the original intent.
CREATE FUNCTION valid_quote_followup_selections(items jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN jsonb_typeof(items) = 'object' THEN NOT EXISTS (
    SELECT 1 FROM jsonb_each_text(items)
    WHERE key !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       OR value IS NULL
       OR value !~ '^(adoption:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|intent:[1-9][0-9]*)$'
  ) ELSE false END
$$;

CREATE TABLE quote_revision_followups (
  quote_id text NOT NULL,
  revision_id text NOT NULL,
  parent_revision_id text NOT NULL CHECK (parent_revision_id <> revision_id),
  selections jsonb NOT NULL CHECK (valid_quote_followup_selections(selections)),
  actor_id bigint NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (quote_id, revision_id),
  FOREIGN KEY (quote_id, revision_id) REFERENCES quote_center_revisions(quote_id, id),
  FOREIGN KEY (quote_id, parent_revision_id) REFERENCES quote_center_revisions(quote_id, id)
);

CREATE FUNCTION preserve_quote_followups() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'quote follow-up history is immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER preserve_quote_followups BEFORE UPDATE OR DELETE OR TRUNCATE ON quote_revision_followups
  FOR EACH STATEMENT EXECUTE FUNCTION preserve_quote_followups();
