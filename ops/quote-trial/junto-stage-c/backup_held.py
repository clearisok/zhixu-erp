"""Prepared final-pair adapter. Explicit execution only; NO automatic resume.

Reuses the pinned backup's target checks, snapshot, archive decoder and recovery
material copier. Does not call Backup.run(), update its latest/status receipts,
edit its source/policy, or claim normal-service cleanup success.
"""
import argparse
import datetime as dt
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import sys

from common import ROOT, SOURCE_POLICY, SOURCE_PROJECT, APP_SOURCE, elapsed, hostname, load_plan, private_write, require, run, sha, sql


def drop_backup_identity(policy):
    account = pwd.getpwnam('jackson')
    require(account.pw_uid == policy['uid'] == 1000 and account.pw_gid == 1000,
            'backup_account_changed')
    os.initgroups(account.pw_name, account.pw_gid)
    os.setgid(account.pw_gid); os.setuid(account.pw_uid); os.umask(0o077)
    os.chdir(ROOT / 'bundle')
    os.environ['HOME'] = account.pw_dir


def main():
    p = argparse.ArgumentParser(); p.add_argument('--plan', required=True); p.add_argument('--execute', required=True)
    p.add_argument('--identity-preflight', action='store_true')
    a = p.parse_args(); plan = load_plan(a.plan, a.execute)
    require(hostname() == 'weaveops-server' and os.getuid() == 0, 'source_root_operator_required')
    s = json.loads((ROOT / 'hold.json').read_text())
    if a.identity_preflight:
        require(s['phase'] == 'ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL', 'preflight_requires_restored_source')
    else:
        require(s['phase'] == 'FROZEN' and elapsed(s['maintenanceStartedAt']) < 15 * 60, 'not_fresh_frozen')
    require(sha(SOURCE_POLICY) == plan['sourcePolicySha256'], 'policy_changed')
    policy = json.loads(SOURCE_POLICY.read_text())
    require(policy['uid'] == 1000, 'source_uid_changed')
    old_hba = (ROOT / 'pg_hba.before').read_bytes()
    module_file = Path('/data/issue174-phase3-20261126b/runtime/paired-backup.py')
    require(str(module_file) in policy['files'] and sha(module_file) == policy['files'][str(module_file)], 'unpinned_backup_module')
    # The temporary sudo wrapper executes only its root-owned, hash-pinned copy.
    # Existing manually authenticated operation retains the original path.
    runtime = Path(os.environ.get('STAGEC_PINNED_RUNTIME', str(module_file.parent)))
    pinned_module = runtime / module_file.name
    require(sha(pinned_module) == policy['files'][str(module_file)], 'backup_copy_changed')
    if runtime != module_file.parent:
        for name in ('paired-backup.py', 'ainuoke_recovery_gate.py'):
            f = runtime / name
            st = f.lstat()
            require(not f.is_symlink() and st.st_uid == 0 and st.st_mode & 0o022 == 0,
                    'runtime_copy_not_root_protected')
            require(sha(f) == policy['files'][str(module_file.parent / name)], 'runtime_copy_changed')
    sys.path.insert(0, str(runtime))
    spec = importlib.util.spec_from_file_location('held_backup_pinned', pinned_module)
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    catalog_query = Path(__file__).with_name('catalog-proof.sql').read_text()
    inventory_probe = Path(__file__).with_name('full-object-inventory.mjs').read_bytes()
    # sudo starts with root's supplementary groups. Merely changing uid/gid
    # loses jackson's existing Docker membership and makes the held backup fail.
    # Restore ONLY that account's actual groups, never grant a new membership.
    drop_backup_identity(policy)
    b = module.Backup(policy); bundle = ROOT / 'bundle'
    if a.identity_preflight:
        require(os.stat('/var/run/docker.sock').st_gid in os.getgroups(), 'existing_docker_group_not_preserved')
        b.validate(require_running=True)
        require(os.access(bundle, os.W_OK), 'bundle_not_writable')
        module.execute(['docker', 'exec', b.db, 'pg_dump', '-U', 'quote_trial', '-d', 'quote_trial',
                        '--schema-only', '--format=custom', '--no-owner'], output=__import__('subprocess').DEVNULL,
                       timeout=60)
        result = json.loads(run(['docker', 'exec', '-i', '--user', '1000:1000',
            policy['services']['app']['id'], 'node', '--input-type=module', '-'], inventory_probe, timeout=60))
        require(result['allObjectsExactlyReferenced'] is True, 'minio_inventory_not_exact')
        print(json.dumps({'state': 'ACTUAL_DROPPED_IDENTITY_PREFLIGHT_PASS', 'uid': os.getuid(),
              'gid': os.getgid(), 'groups': os.getgroups(), 'dockerRead': True, 'databaseSchemaExport': True,
              'minioObjects': len(result['objects']), 'minioAllObjectsReferenced': True,
              'bundleWritable': True, 'sourceRequests': 0, 'businessWrites': 0,
              'formalBackupCreated': False, 'servicesStopped': False}))
        return
    require(not (bundle / 'database.dump').exists(), 'existing_pair_do_not_overwrite')
    lock = open(b.root / '.backup.lock', 'a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    b.validate(require_running=False)
    actual = b.inspect()
    require(not actual['app']['running'] and not actual['gateway']['running'], 'application_not_stopped')
    b.no_clients()
    before = b.snapshot()
    private_write(bundle / 'database-snapshot.json', before)
    with (bundle / 'database.dump').open('xb') as out:
        os.chmod(out.name, 0o600)
        module.execute(['docker', 'exec', b.db, 'pg_dump', '-w', '-U', 'quote_trial', '-d', 'quote_trial',
                        '--format=custom', '--no-owner', *b.archive_compression_args], output=out, timeout=600)
        out.flush(); os.fsync(out.fileno())
    with (bundle / 'database.dump').open('rb') as dump:
        b.verify_archive(dump)
    require(elapsed(s['maintenanceStartedAt']) < 25 * 60, 'backup_time_budget_exhausted')
    result = json.loads(run(['docker', 'exec', s['helperId'], 'node', '/trial/object-bundle.mjs', 'export', '--execute'], timeout=180))
    require(result['integrity'] == 'PASS', 'object_export_failed')
    objects = json.loads((bundle / 'object-bundle/objects.json').read_text())['objects']
    for row in objects:
        path = bundle / 'object-bundle/objects' / (row['id'] + '.bin')
        require(path.stat().st_size == int(row['bytes']) and sha(path) == row['sha256'], 'object_integrity_failed')
    private_write(bundle / 'source-catalog.private.json', json.loads(sql(SOURCE_PROJECT, catalog_query)))
    private_write(bundle / 'migration-checksums.json', json.loads(sql(SOURCE_PROJECT,
        'BEGIN READ ONLY; SELECT json_agg(json_build_object(\'filename\',filename,\'checksum\',checksum) ORDER BY version) FROM schema_migrations; COMMIT;')))
    baseline = json.loads(sql(SOURCE_PROJECT, """BEGIN READ ONLY;
 SELECT jsonb_build_object('orders',(SELECT count(*) FROM sales_orders),'quotes',(SELECT count(*) FROM quote_center_quotes),
 'attachments',(SELECT count(*) FROM quote_attachments),'controls',(SELECT jsonb_agg(to_jsonb(c)) FROM ainuoke_sync_controls c),
 'catalogHeads',(SELECT jsonb_agg(jsonb_build_object('source',source_key,'run',catalog_run_id)) FROM ainuoke_source_profiles),
 'contractHeads',(SELECT jsonb_agg(to_jsonb(c)) FROM ainuoke_contract_sync_state c),
 'usersInvariant',(SELECT jsonb_agg(to_jsonb(u)-'last_login_at' ORDER BY id) FROM app_users u),
 'rolesInvariant',(SELECT jsonb_agg(to_jsonb(r)-'updated_at' ORDER BY id) FROM app_roles r),
 'jobs',(SELECT jsonb_object_agg(status,n) FROM (SELECT status,count(*) n FROM ainuoke_sync_jobs GROUP BY status) j)); COMMIT;"""))
    baseline.update({'t0': s['t0'], 'maintenanceStartedAt': s['maintenanceStartedAt'], 'upstreamLatestAtT0': 'NOT_CLAIMED'})
    private_write(bundle / 't0-baseline.private.json', baseline)
    b.recovery_material(bundle / 'recovery')
    host_state = bundle / 'recovery/host-state'
    host_state.mkdir(mode=0o700)
    runtime = Path('/data/issue174-phase3-20261126b/runtime')
    for f in runtime.iterdir():
        if f.suffix in ('.json', '.jsonl', '.log', '.txt'):
            require(not f.is_symlink() and f.is_file(), 'host_evidence_requires_review')
            shutil.copyfile(f, host_state / f.name)
            os.chmod(host_state / f.name, 0o600)
    (bundle / 'recovery/source-pg_hba.before').write_bytes(old_hba)
    os.chmod(bundle / 'recovery/source-pg_hba.before', 0o600)
    b.no_clients(); require(b.snapshot() == before, 'local_database_changed_during_final_pair')
    require(elapsed(s['maintenanceStartedAt']) < 30 * 60, 'backup_budget_exhausted')
    manifest = {'contract': 'weaveops-paired-backup.v1', 'state': 'BACKUP_VERIFIED',
                'id': 'stagec-20261203', 'project': SOURCE_PROJECT, 'source': APP_SOURCE,
                'tables': 147, 'objects': len(objects), 'maintenanceHold': True,
                'originalServicesResumed': False, 't0': s['t0'],
                'maintenanceStartedAt': s['maintenanceStartedAt'],
                'finishedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
                'sourceRequests': 0, 'businessWrites': 0,
                'cleanup': {'verified': False, 'reason': 'held_maintenance_not_normal_resume'},
                'files': {str(f.relative_to(bundle)): {'bytes': f.stat().st_size, 'sha256': sha(f)}
                          for f in sorted(bundle.rglob('*')) if f.is_file()}}
    private_write(bundle / 'manifest.json', manifest)
    print(json.dumps({'state': 'HELD_PAIR_VERIFIED', 'manifestSha256': sha(bundle / 'manifest.json'),
                      'objects': len(objects), 'sourceResumed': False}))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        code = str(e) if isinstance(e, RuntimeError) and re.fullmatch('[A-Za-z0-9_]{1,120}', str(e)) else type(e).__name__
        print(json.dumps({'state': 'STOP_KEEP_HOLD', 'code': code})); raise SystemExit(1)
