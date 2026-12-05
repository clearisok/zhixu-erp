"""Prepared NEW-target-only restore. Never uses/overwrites the rehearsal.

Default is check-only. Explicit exact plan acknowledgement permits new files,
containers and restore after the separately approved final frozen pair exists.
"""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import shutil

from common import (ROOT, TARGET_PROJECT, REHEARSAL_PROJECT, PG_IMAGE, APP_IMAGE,
                    hostname, load_plan, require, run, sql, verify_bundle, elapsed)


def restore(plan, supplied, manifest_sha):
    manifest = verify_bundle(supplied, manifest_sha)
    require(elapsed(manifest['maintenanceStartedAt']) < 35 * 60, 'restore_start_budget_no_go')
    require(not ROOT.exists(), 'existing_target_directory_do_not_overwrite')
    require(not run(['docker', 'ps', '-aq', '--filter', 'label=com.docker.compose.project=' + TARGET_PROJECT]).strip(), 'existing_target')
    require(not run(['docker', 'volume', 'ls', '-q', '--filter', 'label=com.docker.compose.project=' + TARGET_PROJECT]).strip(), 'existing_target_volumes')
    prior = json.loads(run(['docker', 'inspect', REHEARSAL_PROJECT + '-app-1']))[0]
    require(prior['Image'] == APP_IMAGE, 'rehearsal_image_changed')
    source = Path(plan['opsSource']); require(source.is_dir(), 'reviewed_ops_missing')
    cfg = {}
    for line in Path('/data/weaveops-junto-b-20261203/trial-r2.conf').read_text().splitlines():
        if line and not line.startswith('#'):
            k, v = line.split('=', 1); cfg[k] = v
    ROOT.mkdir(mode=0o700)
    shutil.copytree(supplied, ROOT / 'bundle')
    for name in ('tls', 'secrets', 'offline-object-bundle'):
        (ROOT / name).mkdir(mode=0o700)
    for name in ('ca.pem', 'cert.pem', 'key.pem'):
        shutil.copyfile('/data/weaveops-junto-b-20261203/tls/' + name, ROOT / 'tls' / name)
    for name in ('cos-id', 'cos-key'):
        (ROOT / 'secrets' / name).write_text(secrets.token_urlsafe(40))
    shutil.copyfile(ROOT / 'bundle/recovery/material-units.json', ROOT / 'material-units.json')
    cfg.update({'TRIAL_PROJECT': TARGET_PROJECT, 'TRIAL_PORT': '18444',
                'TRIAL_HTTPS_ORIGIN': 'https://localhost:18444',
                'TRIAL_ACCESS_PROFILE': 'tailscale', 'TRIAL_BIND_HOST': '100.125.216.46',
                'TRIAL_PUBLIC_HTTPS_ORIGIN': 'https://100.125.216.46:18444',
                'TRIAL_DATABASE_IMAGE': PG_IMAGE, 'TRIAL_IMAGE': APP_IMAGE,
                'TRIAL_DB_PASSWORD': secrets.token_urlsafe(48),
                'JUNTO_PG_ADMIN_PASSWORD': secrets.token_urlsafe(48),
                'TRIAL_COMPOSE_OVERRIDE': str(ROOT / 'runtime.compose.yml'),
                'TRIAL_OBJECT_BUNDLE_DIR': str(ROOT / 'offline-object-bundle'),
                'TRIAL_SECRET_ID_FILE': str(ROOT / 'secrets/cos-id'),
                'TRIAL_SECRET_KEY_FILE': str(ROOT / 'secrets/cos-key')})
    for key, name in [('TRIAL_TLS_CA_FILE', 'ca.pem'), ('TRIAL_TLS_CERT_FILE', 'cert.pem'), ('TRIAL_TLS_KEY_FILE', 'key.pem')]:
        cfg[key] = str(ROOT / 'tls' / name)
    config = ROOT / 'trial.conf'
    config.write_text(''.join(k + '=' + v + '\n' for k, v in cfg.items()))
    package = Path(__file__).parent.resolve()
    override = ROOT / 'runtime.compose.yml'
    override.write_text('services:\n  database:\n    environment:\n      POSTGRES_USER: postgres\n'
        '      POSTGRES_PASSWORD: ${JUNTO_PG_ADMIN_PASSWORD:?}\n  app:\n    environment:\n'
        '      ZHIXU_AINUOKE_UNIT_CONFIRMATIONS_FILE: /run/material-units.json\n    volumes:\n'
        '      - ' + str(ROOT / 'material-units.json') + ':/run/material-units.json:ro\n'
        '      - ' + str(source / 'ops/quote-trial/object-bundle.mjs') + ':/trial/object-bundle.mjs:ro\n'
        '      - ${TRIAL_OBJECT_BUNDLE_DIR:?}:/bundle\n'
        '      - ' + str(package / 'verify-api.mjs') + ':/trial/stagec-verify-api.mjs:ro\n')
    # UID 1000 is the reviewed app/runtime secret reader, not a DB superuser.
    for path in [ROOT, *ROOT.rglob('*')]:
        require(not path.is_symlink(), 'unexpected_input_symlink')
        os.chown(path, 1000, 1000)
        os.chmod(path, 0o700 if path.is_dir() else 0o600)
    os.chown(ROOT, 0, 1000); os.chmod(ROOT, 0o710)
    cli = source / 'ops/quote-trial/trial.mjs'
    def trial(action, *extra):
        return run(['node', str(cli), action, str(config), '--execute=' + TARGET_PROJECT, *extra], timeout=240)
    # A check reads the same model/images as prepare. No init/migrate operation.
    trial('check'); trial('prepare-local')
    compose = ['docker', 'compose', '--env-file', str(config), '-f', str(source / 'ops/quote-trial/compose.yml'),
               '-f', str(source / 'ops/quote-trial/local-objects.compose.yml'), '-f', str(override), '-p', TARGET_PROJECT]
    run(compose + ['up', '-d', '--wait', '--pull', 'never', 'database'], timeout=120)
    empty = json.loads(sql(TARGET_PROJECT, "SELECT jsonb_build_object('bootstrap',(SELECT rolname FROM pg_roles WHERE oid=10),'tables',(SELECT count(*) FROM pg_tables WHERE schemaname='public'),'clients',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()));"))
    require(empty == {'bootstrap': 'postgres', 'tables': 0, 'clients': 0}, 'new_empty_postgres_required')
    catalog = json.loads((ROOT / 'bundle/source-catalog.private.json').read_text())
    require({x['name'] for x in catalog['roles']} == {'postgres', 'quote_trial', 'ainuoke_storage_maintenance'}, 'unexpected_database_roles_review_required')
    password = cfg['TRIAL_DB_PASSWORD']; require(re.fullmatch('[A-Za-z0-9_-]{40,}', password), 'password_encoding')
    sql(TARGET_PROJECT, "CREATE ROLE quote_trial LOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '" + password + "'; CREATE ROLE ainuoke_storage_maintenance NOLOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT CONNECT ON DATABASE quote_trial TO quote_trial;")
    db = TARGET_PROJECT + '-database-1'
    with (ROOT / 'bundle/database.dump').open('rb') as dump:
        import subprocess
        p = subprocess.run(['docker', 'exec', '-i', db, 'pg_restore', '--exit-on-error', '--no-owner', '-U', 'postgres', '-d', 'quote_trial'], stdin=dump, capture_output=True, timeout=600)
        require(p.returncode == 0, 'restore_failed_do_not_overwrite_retry')
    sql(TARGET_PROJECT, """ALTER SCHEMA public OWNER TO pg_database_owner;
 ALTER FUNCTION public.ainuoke_storage_prune(text,boolean,integer) OWNER TO ainuoke_storage_maintenance;
 ALTER FUNCTION public.ainuoke_storage_resolve_failure(text,text,uuid,boolean,text,jsonb) OWNER TO ainuoke_storage_maintenance;
 ALTER FUNCTION public.ainuoke_storage_rollup(text,integer) OWNER TO ainuoke_storage_maintenance;
 ALTER FUNCTION public.hold_ainuoke_attribution_evidence() OWNER TO ainuoke_storage_maintenance;
 ALTER ROLE quote_trial IN DATABASE quote_trial SET enable_presorted_aggregate=off;""")
    # Create stopped entry/app identities; never publish/start the gateway here.
    run(compose + ['up', '--no-start', '--no-deps', '--pull', 'never', 'app', 'gateway'], timeout=120)
    require(elapsed(manifest['maintenanceStartedAt']) < 45 * 60, 'restore_budget_no_go')
    trial('objects-init')
    object_result = json.loads(trial('objects-restore', '--bundle-dir=' + str(ROOT / 'bundle/object-bundle')))
    require(object_result['integrity'] == 'PASS' and object_result['bundleReadOnly'] is True, 'storage_restore_failed')
    (ROOT / 'objects-restored.json').write_text(json.dumps(object_result))
    print(json.dumps({'state': 'NEW_TARGET_RESTORED_GATEWAY_NEVER_STARTED', 'project': TARGET_PROJECT,
                      'manifestSha256': manifest_sha, 'objects': object_result['referencedObjects'],
                      'workerStarted': False, 'migrationsExecuted': 0}))


def main():
    p = argparse.ArgumentParser(); p.add_argument('--plan', required=True); p.add_argument('--bundle', required=True)
    p.add_argument('--manifest-sha256', required=True); p.add_argument('--execute')
    a = p.parse_args(); plan = load_plan(a.plan, a.execute)
    require(hostname() == 'junto-weaveops', 'junto_host_required')
    verify_bundle(a.bundle, a.manifest_sha256)
    if a.execute is None:
        print(json.dumps({'state': 'PAIR_CHECK_ONLY', 'mutation': False})); return
    require(os.getuid() == 0, 'root_target_operator_required'); os.umask(0o077)
    restore(plan, Path(a.bundle).resolve(), a.manifest_sha256)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print(json.dumps({'state': 'STOP_KEEP_TARGET_CLOSED_SOURCE_FROZEN', 'code': str(e) if isinstance(e, RuntimeError) else type(e).__name__})); raise SystemExit(1)
