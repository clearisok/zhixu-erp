-- Ordered, account-private field lists. No material or order rows are copied.
CREATE TABLE personal_material_field_revisions (
  owner_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK (version > 0),
  previous_version INTEGER GENERATED ALWAYS AS (NULLIF(version - 1, 0)) STORED,
  groups JSONB NOT NULL CHECK (jsonb_typeof(groups) = 'array'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, version),
  FOREIGN KEY (owner_id, previous_version) REFERENCES personal_material_field_revisions(owner_id, version)
);
CREATE TRIGGER personal_material_field_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON personal_material_field_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION protect_personal_group_revision();
