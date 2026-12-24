-- Empty, account-scoped preferences. A group ID is unique only within its
-- owner's collection. No source groups, seed rows or new grants are imported.
CREATE TABLE personal_order_groups (
  owner_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  id UUID NOT NULL,
  name TEXT NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 40),
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY (owner_id, id),
  -- The editor can swap two names or positions in one atomic save.
  UNIQUE (owner_id, name) DEFERRABLE INITIALLY DEFERRED,
  UNIQUE (owner_id, ordinal) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE personal_order_group_members (
  owner_id BIGINT NOT NULL,
  group_id UUID NOT NULL,
  sales_order_id UUID NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  PRIMARY KEY (owner_id, group_id, sales_order_id),
  FOREIGN KEY (owner_id, group_id) REFERENCES personal_order_groups(owner_id, id) ON DELETE CASCADE
);
-- Historical members remain stored but invisible until ownership is valid
-- again. Only newly created links require a current effective order.
CREATE TRIGGER personal_group_effective_owner BEFORE INSERT OR UPDATE ON personal_order_group_members
  FOR EACH ROW EXECUTE FUNCTION protect_effective_order_business_write('sales_order_id');

-- Every successful save appends one account-local version in the same
-- transaction. Keep change metadata private, out of shared operation logs.
CREATE TABLE personal_order_group_revisions (
  owner_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK (version > 0),
  previous_version INTEGER GENERATED ALWAYS AS (NULLIF(version - 1, 0)) STORED,
  changes JSONB NOT NULL CHECK (jsonb_typeof(changes) = 'array'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, version),
  FOREIGN KEY (owner_id, previous_version) REFERENCES personal_order_group_revisions(owner_id, version)
);
CREATE FUNCTION protect_personal_group_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'personal group revisions are immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER personal_group_revision_immutable BEFORE UPDATE OR DELETE ON personal_order_group_revisions
  FOR EACH ROW EXECUTE FUNCTION protect_personal_group_revision();
