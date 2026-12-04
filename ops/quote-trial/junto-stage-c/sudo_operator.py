#!/usr/bin/python3 -I
"""Temporary exact-action source operator. No shell/argv passthrough.

Installed by install_sudo_operator.py, never executed from an upload directory.
No startup, import, status or install operation freezes business services.
"""
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time
from contextlib import nullcontext

BASE = Path('/var/lib/weaveops-stagec-20261204')
TOOLS = BASE / 'tools'
GENERATION = Path(__file__).resolve().parent.parent if os.environ.get('STAGEC_ENTRY_LOCKED') == '1' else BASE
ENTRY_LOCKED = os.environ.get('STAGEC_ENTRY_LOCKED') == '1'
if ENTRY_LOCKED: TOOLS = GENERATION / 'tools'
ROOT = Path('/data/weaveops-stagec-20261203')
WRAPPER = Path('/usr/local/sbin/weaveops-stagec-operator')
SUDOERS = Path('/etc/sudoers.d/weaveops-stagec-20261204')
ACTIONS = ('status', 'freeze-backup-seal', 'proof', 'handoff',
           'rollback-prepare', 'rollback-release', 'revoke')
SAFE_ENV = {'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'HOME': '/root',
            'LANG': 'C.UTF-8', 'PYTHONDONTWRITEBYTECODE': '1',
            'STAGEC_PINNED_RUNTIME': str(GENERATION / 'runtime')}


def require(ok, code):
    if not ok:
        raise RuntimeError(code)


def protected(path):
    st = path.lstat()
    require(not stat.S_ISLNK(st.st_mode) and st.st_uid == 0 and not st.st_mode & 0o022,
            'root_owned_nonwritable_required')


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def validate_args(args):
    require(len(args) == 1 and args[0] in ACTIONS, 'unapproved_action_or_arguments')
    return args[0]


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def write_receipt(path, value):
    with path.open('x') as f:
        json.dump(value, f, indent=2); f.flush(); os.fsync(f.fileno())
    os.chmod(path, 0o600)


def log(value):
    with (BASE / 'audit.jsonl').open('a') as f:
        f.write(json.dumps(value) + '\n'); f.flush(); os.fsync(f.fileno())


def proof_input(action, plan_sha):
    raw = sys.stdin.buffer.read(32769)
    require(0 < len(raw) <= 32768, 'proof_size')
    value = json.loads(raw)
    require(isinstance(value, dict) and value.get('planSha256') == plan_sha, 'proof_plan')
    stamp = dt.datetime.fromisoformat(value['at'])
    require(stamp.tzinfo is not None and 0 <= (dt.datetime.now(dt.timezone.utc)-stamp).total_seconds() < 30,
            'proof_expired')
    if action == 'handoff':
        require(value.get('state') == 'TARGET_NEVER_ADMITTED_PASS', 'target_not_closed')
    else:
        require(value.get('state') == 'TARGET_COLD_FOR_ABORT'
                and value.get('targetProject') == 'zhixu-quote-trial-junto-c20261203'
                and value.get('gatewayEverStarted') is False
                and value.get('admissionReceiptExists') is False
                and value.get('abortIntent') is True, 'target_not_cold')
    path = BASE / ('proof-' + str(time.time_ns()) + '.json')
    write_receipt(path, value)
    return path


def call(args, timeout=1800):
    r = subprocess.run(args, capture_output=True, env=SAFE_ENV, cwd=BASE, timeout=timeout)
    if r.returncode:
        path = BASE / ('failure-' + str(time.time_ns()) + '.private.log')
        path.write_bytes(r.stdout + b'\n' + r.stderr); os.chmod(path, 0o600)
        # Return a fixed child error code, never arbitrary stderr or credentials.
        code = 'nonzero_exit'
        try:
            parsed = json.loads(r.stdout)
            candidate = parsed.get('code', '')
            if re.fullmatch('[A-Za-z0-9_:.-]{1,160}', candidate): code = candidate
        except (ValueError, TypeError):
            pass
        raise RuntimeError('step_failed:' + code)
    return r.stdout


def tool(name, *args):
    require(name in ('direct_hold.py', 'backup_held.py', 'rollback_a.py'), 'unapproved_tool')
    # -I excludes uploaded cwd/PYTHONPATH/user site. Only the root-owned tools
    # directory is explicitly reintroduced for the reviewed local imports.
    bootstrap = "import sys,runpy;sys.path.insert(0," + repr(str(TOOLS)) + ");p=sys.argv.pop(1);runpy.run_path(p,run_name='__main__')"
    return ['/usr/bin/python3', '-I', '-B', '-c', bootstrap, str(TOOLS / name), *args]


def health_diagnostic():
    """Fixed read-only unit, bounded raw evidence root-private; no arbitrary unit."""
    unit = 'zhixu-staging-healthcheck.service'
    meta = subprocess.run(['/usr/bin/systemctl','show',unit,'-p','Result','-p','ExecMainStatus',
        '-p','ActiveState','-p','ExecMainExitTimestamp'],capture_output=True,env=SAFE_ENV,timeout=15)
    journal = subprocess.run(['/usr/bin/journalctl','-u',unit,'-n','80','--no-pager','-o','cat'],
        capture_output=True,env=SAFE_ENV,timeout=15)
    evidence = BASE / ('health-diagnostic-'+str(time.time_ns())+'.private.log')
    evidence.write_bytes(meta.stdout+b'\n'+journal.stdout);os.chmod(evidence,0o600)
    raw=journal.stdout.decode(errors='replace')
    categories=[label for label in ('local health','public HTTPS health','PostgreSQL not ready',
        'cloudflared inactive','backup timer inactive','no PostgreSQL backup found','health=',
        'memory available','unable to read public TLS certificate')
        if any(label in line and any(tag in line.lower() for tag in ('fail','error','unhealthy'))
               for line in raw.splitlines())]
    # Do not echo raw journal, endpoints, env or business data to the caller.
    return {'unit':unit,'metadata':meta.stdout.decode(errors='replace').splitlines(),
            'journalCaptured':journal.returncode==0,'privateEvidence':evidence.name,
            'observedFailureCategories':categories,'legacyComposeDirectory':'/opt/zhixu/staging',
            'serviceRestarted':False}


def execute(action, conf):
    plan = TOOLS / 'plan.private.json'; ack = conf['planSha256']
    def direct(a, *extra):
        return json.loads(call(tool('direct_hold.py', a, '--plan', str(plan), '--execute', ack, *extra)))
    if action == 'status':
        phase = json.loads((ROOT / 'hold.json').read_text()).get('phase') if (ROOT / 'hold.json').exists() else 'ABSENT'
        last = [json.loads(p.read_text()) for p in sorted(BASE.glob('result-*.json'))]
        last = [p for p in last if p['action'] != 'status']
        preflight = None
        if phase == 'ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL':
            preflight = json.loads(call(tool('backup_held.py', '--plan', str(plan), '--execute', ack,
                                            '--identity-preflight'), timeout=120))
        diagnostic = health_diagnostic()
        return {'state': 'SUDO_OPERATOR_READY', 'euid': os.geteuid(), 'host': 'weaveops-server',
                'planSha256': ack, 'expiresAt': conf['expiresAt'], 'sourcePhase': phase,
                'protectedFiles': len(conf['files']), 'lastResult': last[-1] if last else None,
                'actualDroppedIdentityPreflight': preflight, 'healthcheckDiagnostic': diagnostic}
    if action == 'revoke':
        require(SUDOERS.read_text() == conf['sudoers'], 'sudoers_changed_do_not_remove')
        require(subprocess.run(['/usr/sbin/visudo', '-c'], capture_output=True, env=SAFE_ENV).returncode == 0,
                'sudoers_precheck_failed')
        # Retain root-protected evidence; only this task's exact grant is removed.
        SUDOERS.rename(BASE / 'sudoers.revoked')
        require(subprocess.run(['/usr/sbin/visudo', '-c'], capture_output=True, env=SAFE_ENV).returncode == 0,
                'sudoers_postcheck_failed')
        return {'state': 'TEMPORARY_GRANT_REVOKED', 'evidenceRetained': True}
    if action in ('handoff', 'rollback-prepare', 'rollback-release'):
        proof = proof_input(action, ack)
        if action == 'handoff': return direct('handoff', '--target-proof', str(proof))
        return json.loads(call(tool('rollback_a.py', action.split('-')[1], '--plan', str(plan),
                                    '--execute', ack, '--target-proof', str(proof))))
    if action == 'proof': return direct('proof')
    require(action == 'freeze-backup-seal', 'unapproved_action')
    cron = subprocess.run(['/usr/bin/crontab', '-l'], capture_output=True, env=SAFE_ENV, text=True)
    require(cron.returncode in (0, 1), 'root_cron_check_failed')
    active = [x for x in cron.stdout.splitlines() if x.strip() and not x.lstrip().startswith('#')]
    require(not any('/data/issue174-phase3-20261126b/' in x or 'zhixu-quote-trial-i174-v2b' in x
                    for x in active), 'unhandled_source_root_cron')
    # Never invoke the old finally/resume path, a Worker, or an upstream client.
    direct('rearm' if (ROOT / 'hold.json').exists() else 'prepare')
    direct('freeze')
    globals_file = ROOT / 'database-globals.private.sql'
    with globals_file.open('xb') as f:
        r = subprocess.run(['/usr/bin/docker', 'exec', 'zhixu-quote-trial-i174-v2b-database-1',
                            'pg_dumpall', '--globals-only', '-U', 'postgres'],
                           stdout=f, stderr=subprocess.PIPE, timeout=60, env=SAFE_ENV)
        require(r.returncode == 0, 'globals_export_failed')
    os.chmod(globals_file, 0o600); os.chown(globals_file, 1000, 1000)
    backup = json.loads(call(tool('backup_held.py', '--plan', str(plan), '--execute', ack)))
    direct('seal')
    row = json.loads(call(['/usr/bin/docker', 'inspect', 'zhixu-quote-trial-i174-v2b-objects-1']))[0]
    require(not row['State']['Running'], 'objects_not_cold')
    volumes = [m for m in row['Mounts'] if m['Type'] == 'volume' and m['Destination'] == '/bitnami/minio/data']
    require(len(volumes) == 1 and volumes[0]['Name'] == 'zhixu-quote-trial-i174-v2b_objects', 'object_volume_changed')
    volume = Path(volumes[0]['Source'])
    require(volume.is_dir() and str(volume) == '/var/lib/docker/volumes/zhixu-quote-trial-i174-v2b_objects/_data',
            'object_volume_path_changed')
    call(['/usr/bin/tar', '-cpf', str(ROOT / 'minio-cold.tar'), '-C', str(volume), '.'], timeout=180)
    os.chmod(ROOT / 'minio-cold.tar', 0o600); os.chown(ROOT / 'minio-cold.tar', 1000, 1000)
    manifest = {'contract': 'weaveops-final-migration-pair.v1', 'finishedAt': now(),
                'sourceFrozen': True, 'pairedManifestSha256': backup['manifestSha256'],
                'files': {n: {'bytes': (ROOT / n).stat().st_size, 'sha256': digest(ROOT / n)}
                          for n in ['bundle/manifest.json', 'database-globals.private.sql', 'minio-cold.tar']},
                'originalServicesResumed': False, 'workerStarted': False}
    combined = ROOT / 'migration-manifest.json'; write_receipt(combined, manifest); os.chown(combined, 1000, 1000)
    call(['/usr/bin/tar', '-cpf', str(ROOT / 'migration-package.tar'), '-C', str(ROOT),
          'bundle', 'database-globals.private.sql', 'minio-cold.tar', 'migration-manifest.json'], timeout=180)
    os.chmod(ROOT / 'migration-package.tar', 0o600); os.chown(ROOT / 'migration-package.tar', 1000, 1000)
    return {'state': 'SOURCE_FROZEN_PAIR_SEALED', 'backup': backup,
            'migrationManifestSha256': digest(combined), 'packageSha256': digest(ROOT / 'migration-package.tar'),
            'packageBytes': (ROOT / 'migration-package.tar').stat().st_size, 'sourceProof': direct('proof')}


def main():
    action = validate_args(sys.argv[1:])
    require(os.geteuid() == 0, 'root_required')
    os.umask(0o077); os.environ.clear(); os.environ.update(SAFE_ENV)
    for path in (Path('/var'), Path('/var/lib'), BASE, GENERATION, TOOLS, GENERATION / 'runtime', WRAPPER, GENERATION / 'installed.json'):
        protected(path)
    require(subprocess.check_output(['/usr/bin/hostname'], env=SAFE_ENV).strip() == b'weaveops-server', 'wrong_host')
    conf = json.loads((GENERATION / 'installed.json').read_text())
    require(action == 'revoke' or dt.datetime.now(dt.timezone.utc) < dt.datetime.fromisoformat(conf['expiresAt']), 'grant_expired')
    for name, expected in conf['files'].items():
        path = GENERATION / name; protected(path); require(digest(path) == expected, 'installed_file_changed')
    require(digest(WRAPPER) == conf['wrapperSha256'], 'wrapper_changed')
    if ROOT.exists():
        protected(ROOT)
        for name in ('hold.json', 'hold-history.jsonl', 'pg_hba.before', 'crontab.before', 'crontab.held'):
            if (ROOT / name).exists(): protected(ROOT / name)
    with (nullcontext() if ENTRY_LOCKED else (BASE / 'operation.lock').open('a')) as lock:
        if not ENTRY_LOCKED: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        receipt = {'action': action, 'startedAt': now(), 'sudoUid': os.environ.get('SUDO_UID', 'sanitized'),
                   'state': 'STARTED'}
        log(receipt)
        try:
            result = execute(action, conf)
            receipt.update({'state': 'COMPLETE', 'result': result, 'exitCode': 0, 'finishedAt': now()})
        except Exception as e:
            code = str(e) if isinstance(e, RuntimeError) else type(e).__name__
            receipt.update({'state': 'STOP_PRESERVE_CURRENT_STATE', 'code': code, 'exitCode': 1, 'finishedAt': now()})
        log(receipt)
        write_receipt(BASE / ('result-' + str(time.time_ns()) + '.json'), receipt)
        print(json.dumps(receipt))
        return receipt['exitCode']


if __name__ == '__main__':
    try: raise SystemExit(main())
    except (RuntimeError, OSError, ValueError) as e:
        print(json.dumps({'state': 'DENIED_NO_ACTION', 'code': str(e) if isinstance(e, RuntimeError) else type(e).__name__}))
        raise SystemExit(64)
