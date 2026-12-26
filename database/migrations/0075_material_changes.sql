-- Next material follow-up. No backfill from order snapshots or legacy ledgers.
CREATE TABLE material_change_heads (
  binding text PRIMARY KEY CHECK (binding ~ '^[a-f0-9]{64}$'),
  publication text NOT NULL CHECK (publication ~ '^[a-f0-9]{64}$'),
  captured_at timestamptz NOT NULL,
  baseline bytea NOT NULL,
  gap_from timestamptz,
  gap_to timestamptz,
  initial boolean NOT NULL
);
CREATE TABLE material_change_events (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  binding text NOT NULL CHECK (binding ~ '^[a-f0-9]{64}$'),
  sales_order_id uuid NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  source_id text NOT NULL,
  contract text NOT NULL,
  anchor text NOT NULL CHECK (anchor ~ '^[a-f0-9]{64}$'),
  occurred_at timestamptz NOT NULL,
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence)='object')
);
CREATE INDEX material_changes_scope ON material_change_events(binding,sales_order_id,occurred_at DESC,id);
CREATE TABLE material_change_reads (
  owner_id bigint NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  event_id text NOT NULL REFERENCES material_change_events(id) ON DELETE RESTRICT,
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(owner_id,event_id)
);
CREATE TABLE material_follow_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  binding text NOT NULL CHECK (binding ~ '^[a-f0-9]{64}$'),
  sales_order_id uuid NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  source_id text NOT NULL,
  contract text NOT NULL,
  anchor text NOT NULL CHECK (anchor ~ '^[a-f0-9]{64}$'),
  actor_id bigint NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(actor_id,request_id)
);
CREATE INDEX material_notes_scope ON material_follow_notes(binding,sales_order_id,anchor,created_at DESC);
CREATE FUNCTION protect_material_follow_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'material follow-up history is immutable' USING ERRCODE='23514'; END; $$;
CREATE TRIGGER immutable_material_changes BEFORE UPDATE OR DELETE ON material_change_events FOR EACH ROW EXECUTE FUNCTION protect_material_follow_history();
CREATE TRIGGER immutable_material_reads BEFORE UPDATE OR DELETE ON material_change_reads FOR EACH ROW EXECUTE FUNCTION protect_material_follow_history();
CREATE TRIGGER immutable_material_notes BEFORE UPDATE OR DELETE ON material_follow_notes FOR EACH ROW EXECUTE FUNCTION protect_material_follow_history();

INSERT INTO app_permissions(key,module,label,description)
VALUES ('style_progress.note.append','款式进度','追加物料跟进备注','仅追加内部备注，需同时具备订单、款式进度及历史查看权限') ON CONFLICT DO NOTHING;
INSERT INTO app_role_permissions(role_id,permission_key)
SELECT id,'style_progress.note.append' FROM app_roles WHERE id IN
  ('role-server-admin','role-team-material-manager','role-team-merchandising-manager')
ON CONFLICT DO NOTHING;
