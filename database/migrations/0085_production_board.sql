-- One shared queue editor. Orders, assignments and execution remain authoritative.
-- No installation-time data or role changes. A first GET is read-only.
CREATE TABLE production_board_workspace (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  data jsonb NOT NULL CHECK (jsonb_typeof(data)='object')
);
CREATE TABLE production_board_journal (
  revision integer PRIMARY KEY CHECK (revision>0),
  actor_id bigint NOT NULL REFERENCES app_users(id),
  request_id uuid CHECK ((request_id IS NULL) = (revision=1)),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  action jsonb NOT NULL,
  plan jsonb NOT NULL,
  release jsonb,
  UNIQUE (actor_id, request_id),
  FOREIGN KEY (actor_id, request_id) REFERENCES production_schedule_commands(actor_id,request_id)
    DEFERRABLE INITIALLY DEFERRED
);
CREATE TRIGGER production_board_history_immutable BEFORE UPDATE OR DELETE ON production_board_journal
  FOR EACH ROW EXECUTE FUNCTION protect_production_plan_history();
ALTER TABLE production_schedule_commands DROP CONSTRAINT production_schedule_commands_action_check;
ALTER TABLE production_schedule_commands ADD CONSTRAINT production_schedule_commands_action_check
  CHECK(action IN ('create','update','cancel','replan','record_execution','set_order_tracking','board'));
