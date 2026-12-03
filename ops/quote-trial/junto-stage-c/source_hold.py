"""Prepared, NOT deployed. Exact-plan acknowledgement is required for EVERY mutation.

This is a one-window operator adapter, not a scheduled service. It never calls
Backup.run/resume and never resumes a Worker. A failure leaves the source held.
"""
import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import time
from urllib.parse import quote

from common import (ROOT, SOURCE_PROJECT, SOURCE_POLICY, APP_IMAGE, inspect, hostname,
                    load_plan, private_write, require, run, sha, sql, elapsed)

CHAIN = 'WO_C_20261203'
HELPER = 'weaveops-c-export-20261203'
LAN = 'weaveops-staging-lan-ingress-1'
UNITS = ['zhixu-staging-backup.timer', 'zhixu-staging-healthcheck.timer',
         'zhixu-staging-backup.service', 'zhixu-staging-healthcheck.service']


def state():
    return json.loads((ROOT / 'hold.json').read_text())


def record(s, phase):
    s['phase'] = phase
    s['updatedAt'] = dt.datetime.now(dt.timezone.utc).isoformat()
    p = ROOT / 'hold.next'
    with p.open('w') as f:
        os.chmod(p, 0o600); f.write(json.dumps(s, indent=2)); f.flush(); os.fsync(f.fileno())
    os.replace(p, ROOT / 'hold.json')
    directory=os.open(ROOT,os.O_RDONLY|os.O_DIRECTORY)
    try:os.fsync(directory)
    finally:os.close(directory)
    with (ROOT / 'hold-history.jsonl').open('a') as f:
        os.chmod(f.name, 0o600)
        f.write(json.dumps({'phase': phase, 'at': s['updatedAt']}) + '\n')
        f.flush(); os.fsync(f.fileno())


def pinned(p):
    rows = inspect(SOURCE_PROJECT)
    require(set(rows) == set(p['sourceIds']), 'source_service_set_changed')
    require(all(rows[k]['Id'] == v for k, v in p['sourceIds'].items()), 'source_container_changed')
    require(sha(SOURCE_POLICY) == p['sourcePolicySha256'], 'source_policy_changed')
    require(json.loads(run(['docker', 'inspect', LAN]))[0]['Id'] == p['lanId'], 'lan_changed')
    return rows


def check_no_work():
    d = json.loads(sql(SOURCE_PROJECT, """BEGIN READ ONLY;
 SELECT jsonb_build_object('uploads',(SELECT count(*) FROM quote_attachments WHERE lifecycle<>'available'),
 'transactions',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND xact_start IS NOT NULL),
 'prepared',(SELECT count(*) FROM pg_prepared_xacts),'leases',(SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND granted),
 'jobs',(SELECT count(*) FROM ainuoke_sync_jobs WHERE status IN ('running','unknown')),
 'cleanup',(SELECT count(*) FROM ainuoke_sync_controls WHERE storage_cleanup_enabled)); COMMIT;"""))
    return all(v == 0 for v in d.values())


def prepare(p):
    rows = pinned(p)
    require(not ROOT.exists(), 'existing_task_requires_reconciliation')
    # Root owns the state directory: the backup UID can traverse to its bundle,
    # but cannot replace root's hold state or original scheduler/HBA evidence.
    ROOT.mkdir(mode=0o710); os.chown(ROOT, 0, 1000); os.chmod(ROOT, 0o710)
    (ROOT / 'bundle').mkdir(mode=0o700); os.chown(ROOT / 'bundle', 1000, 1000)
    (ROOT / 'bundle/object-bundle').mkdir(mode=0o700); os.chown(ROOT / 'bundle/object-bundle', 1000, 1000)
    env = dict(x.split('=', 1) for x in rows['app']['Config']['Env'])
    require(not env.get('DATABASE_URL'), 'unexpected_database_url_requires_review')
    # Only the non-server export helper can connect after the HBA fence. Its
    # connection defaults to READ ONLY; the process runs the pinned export only.
    env['DATABASE_URL'] = ('postgresql://' + quote(env['DB_USER'], safe='') + ':'
        + quote(env['DB_PASSWORD'], safe='') + '@' + env['DB_HOST'] + ':' + env['DB_PORT']
        + '/' + env['DB_NAME'] + '?options=-c%20default_transaction_read_only%3Don')
    secret = ROOT / 'export.env'
    secret.write_text(''.join(k + '=' + v + '\n' for k, v in env.items())); os.chmod(secret, 0o600)
    policy = json.loads(SOURCE_POLICY.read_text())
    tool = Path(policy['cli']).parent / 'object-bundle.mjs'
    require(str(tool) in policy['files'] and sha(tool) == policy['files'][str(tool)], 'export_tool_not_pinned')
    args = ['docker', 'run', '-d', '--name', HELPER, '--network', SOURCE_PROJECT + '_default',
            '--read-only', '--no-healthcheck', '--user', '1000:1000', '--env-file', str(secret)]
    for m in rows['app']['Mounts']:
        if m['Destination'] in ('/bundle', '/trial/object-bundle.mjs'):
            continue
        kind = m['Type']; require(kind in ('bind', 'volume'), 'unexpected_mount')
        source = m['Name'] if kind == 'volume' else m['Source']
        args += ['--mount', 'type=' + kind + ',source=' + source + ',target=' + m['Destination'] + ',readonly']
    args += ['--mount', 'type=bind,source=' + str(tool) + ',target=/trial/object-bundle.mjs,readonly',
             '--mount', 'type=bind,source=' + str(ROOT / 'bundle/object-bundle') + ',target=/bundle',
             '--entrypoint', 'node', APP_IMAGE, '-e', 'setInterval(()=>{},60000)']
    run(args)
    helper = json.loads(run(['docker', 'inspect', HELPER]))[0]
    ip = helper['NetworkSettings']['Networks'][SOURCE_PROJECT + '_default']['IPAddress']
    require(ip and not helper['HostConfig'].get('PortBindings'), 'unsafe_export_helper')
    record({'plan': p, 'helperId': helper['Id'], 'helperIp': ip, 'sourceIds': p['sourceIds']}, 'PREPARED')


def freeze(p):
    s = state(); require(s['phase'] == 'PREPARED', 'not_prepared'); rows = pinned(p)
    require(not any(n.get('GlobalIPv6Address') for row in rows.values()
                    for n in row['NetworkSettings']['Networks'].values()), 'ipv6_fence_requires_review')
    require(check_no_work(), 'inflight_or_source_unknown_before_freeze')
    # Preserve exact scheduler state. Never stop global cron/docker/other projects.
    cron = subprocess.run(['crontab', '-u', 'jackson', '-l'], capture_output=True, check=True).stdout
    (ROOT / 'crontab.before').write_bytes(cron); os.chmod(ROOT / 'crontab.before', 0o600)
    kept = []
    for line in cron.decode().splitlines(True):
        scoped = ('/data/issue174-phase3-20261126b/' in line
                  or '/home/jackson/weaveops-staging-lan/' in line)
        kept.append('# STAGEC-HOLD ' + line if scoped and not line.lstrip().startswith('#') else line)
    held = ''.join(kept).encode(); (ROOT / 'crontab.held').write_bytes(held)
    os.chmod(ROOT / 'crontab.held', 0o600)
    s['units'] = {}
    for u in UNITS:
        a = subprocess.run(['systemctl', 'is-active', u], capture_output=True, text=True).stdout.strip()
        e = subprocess.run(['systemctl', 'is-enabled', u], capture_output=True, text=True).stdout.strip()
        s['units'][u] = {'active': a, 'enabled': e}
    s['maintenanceStartedAt'] = dt.datetime.now(dt.timezone.utc).isoformat()
    record(s, 'ARMING_HOLD')
    run(['crontab', '-u', 'jackson', '-'], held)
    for u in UNITS:
        run(['systemctl', 'stop', u])
        if u.endswith('.timer') and s['units'][u]['enabled'] == 'enabled':
            run(['systemctl', 'disable', u])
    # NEW flows into this project only. Existing transfers may drain; no global
    # firewall default policy or SSH/Tailscale rule is changed.
    run(['iptables', '-N', CHAIN])
    run(['iptables', '-A', CHAIN, '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'RETURN'])
    run(['iptables', '-A', CHAIN, '-s', s['helperIp'], '-j', 'RETURN'])
    tls_ip = rows['objects-tls']['NetworkSettings']['Networks'][SOURCE_PROJECT + '_default']['IPAddress']
    run(['iptables', '-A', CHAIN, '-s', tls_ip, '-j', 'RETURN'])
    for row in rows.values():
        for network in row['NetworkSettings']['Networks'].values():
            if network['IPAddress']:
                run(['iptables', '-A', CHAIN, '-d', network['IPAddress'], '-m', 'conntrack',
                     '--ctstate', 'NEW', '-j', 'REJECT'])
    run(['iptables', '-A', CHAIN, '-j', 'RETURN'])
    for chain in ('OUTPUT', 'DOCKER-USER'):
        run(['iptables', '-I', chain, '1', '-j', CHAIN])
    # Do not force a live transaction/upload through the drain deadline.
    end = time.monotonic() + 120
    quiet = 0
    while time.monotonic() < end:
        quiet = quiet + 1 if check_no_work() else 0
        if quiet >= 5:
            break
        time.sleep(2)
    require(quiet >= 5, 'drain_timeout_keep_hold_no_backup')
    for key in ('gateway', 'app'):
        run(['docker', 'stop', '--time', '45', rows[key]['Id']], timeout=60)
    run(['docker', 'stop', '--time', '45', p['lanId']], timeout=60)
    db = rows['database']['Id']; hba = '/var/lib/postgresql/data/pg_hba.conf'
    original = run(['docker', 'exec', '-u', '0', db, 'cat', hba])
    (ROOT / 'pg_hba.before').write_bytes(original); os.chmod(ROOT / 'pg_hba.before', 0o600)
    prefix = ('# STAGEC HOLD: one pinned read-only export helper; deny all other TCP\n'
              'host quote_trial quote_trial ' + s['helperIp'] + '/32 scram-sha-256\n'
              'host all all 0.0.0.0/0 reject\nhost all all ::/0 reject\n'
              'host replication all 0.0.0.0/0 reject\nhost replication all ::/0 reject\n').encode()
    run(['docker', 'exec', '-i', '-u', '0', db, 'sh', '-c', 'cat > ' + hba + '.stagec && chown postgres:postgres '
         + hba + '.stagec && chmod 600 ' + hba + '.stagec && mv ' + hba + '.stagec ' + hba], prefix + original)
    sql(SOURCE_PROJECT, 'SELECT pg_reload_conf();')
    require(check_no_work(), 'drain_changed_after_stop')
    require(json.loads(sql(SOURCE_PROJECT, "SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL;")) == 0,
            'hba_rule_invalid')
    s['t0'] = dt.datetime.now(dt.timezone.utc).isoformat()
    s['hbaHeldSha256'] = hashlib.sha256(prefix + original).hexdigest()
    record(s, 'FROZEN')


def seal(p):
    s = state(); require(s['phase'] == 'FROZEN' and (ROOT / 'bundle/manifest.json').exists(), 'pair_required')
    from common import verify_bundle
    m = verify_bundle(ROOT / 'bundle', sha(ROOT / 'bundle/manifest.json'))
    require(m['t0'] == s['t0'], 'different_freeze_pair')
    for key in ('app', 'gateway', 'objects-tls', 'objects', 'database'):
        run(['docker', 'stop', '--time', '30', p['sourceIds'][key]], timeout=45)
    run(['docker', 'stop', '--time', '10', s['helperId']], timeout=20)
    require(not any(x['State']['Running'] for x in inspect(SOURCE_PROJECT).values()), 'cold_seal_failed')
    record(s, 'SEALED')


def main():
    parser = argparse.ArgumentParser(); parser.add_argument('action', choices=['check', 'prepare', 'freeze', 'seal', 'handoff'])
    parser.add_argument('--plan', required=True); parser.add_argument('--execute')
    parser.add_argument('--target-proof')
    a = parser.parse_args(); p = load_plan(a.plan, a.execute)
    require(hostname() == 'weaveops-server', 'source_host_required')
    if a.action == 'check':
        pinned(p); print(json.dumps({'state': 'SOURCE_IDENTITIES_VERIFIED', 'mutation': False})); return
    require(a.execute is not None and os.getuid() == 0, 'explicit_root_execute_required')
    os.umask(0o077)
    if a.action == 'handoff':
        from verify_gate import source_cold
        source_cold(p)
        s = state(); require(s['phase'] == 'SEALED' and elapsed(s['maintenanceStartedAt']) < 55 * 60, 'handoff_no_go')
        require(a.target_proof is not None, 'target_closed_proof_required')
        proof = json.loads(Path(a.target_proof).read_text())
        age = elapsed(proof['at'])
        require(age < 30 and proof['state'] == 'TARGET_NEVER_ADMITTED_PASS'
                and proof['planSha256'] == sha(a.plan), 'fresh_target_proof_required')
        s['targetClosedProofSha256'] = sha(a.target_proof)
        record(s, 'HANDOFF_COMMITTED')
    else:
        {'prepare': prepare, 'freeze': freeze, 'seal': seal}[a.action](p)
    print(json.dumps({'state': state()['phase'], 'workerStarted': False, 'sourceRequests': 0}))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        # Deliberately no resume in finally. Inspect partial hold before rollback.
        print(json.dumps({'state': 'STOP_KEEP_HOLD', 'code': type(e).__name__})); raise SystemExit(1)
