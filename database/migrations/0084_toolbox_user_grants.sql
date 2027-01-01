-- Only existing active users may inherit the previously deployed per-user
-- grants. No access is conferred by this migration alone. An explicit choice,
-- including false/false, permanently supersedes both legacy write lists.
CREATE TABLE toolbox_user_grants (
  user_id bigint PRIMARY KEY REFERENCES app_users(id),
  manual_upload boolean NOT NULL DEFAULT false,
  review_draft boolean NOT NULL DEFAULT false,
  legacy boolean NOT NULL DEFAULT false,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  CHECK (NOT legacy OR NOT (manual_upload OR review_draft))
);
INSERT INTO toolbox_user_grants (user_id, legacy)
  SELECT id, true FROM app_users
  WHERE active AND archived_at IS NULL AND NOT password_reset_required;
