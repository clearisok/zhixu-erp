-- Explicit Junto Next upgrade. Run as the owner on the verified Next database.
-- No account, role, session, other permission or schema is provisioned here.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog, public;
SELECT pg_advisory_xact_lock(hashtext('zhixu-first-team-access'));

DO $check$
BEGIN
  IF current_database() <> 'weaveops' OR NOT EXISTS (
    SELECT 1 FROM public.wo_edition_install WHERE singleton
  ) THEN
    RAISE EXCEPTION 'Expected a verified Next installation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.app_roles r
    JOIN public.app_user_roles ur ON ur.role_id = r.id
    JOIN public.app_users u ON u.id = ur.user_id
    WHERE r.id = 'role-server-admin' AND r.archived_at IS NULL
      AND u.active AND u.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Missing active system administrator';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.app_role_permissions
    WHERE permission_key = 'costing.calculate' AND role_id <> 'role-server-admin'
  ) THEN
    RAISE EXCEPTION 'Unexpected existing cost grant; review before proceeding';
  END IF;
END
$check$;

INSERT INTO public.app_permissions (key, module, label, description)
VALUES ('costing.calculate', '成本核算', '核算整款成本', '只读查询艾诺科全款及各工厂成本、调整核算汇率并导出本人记录')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.app_role_permissions (role_id, permission_key)
VALUES ('role-server-admin', 'costing.calculate')
ON CONFLICT (role_id, permission_key) DO NOTHING;
COMMIT;
