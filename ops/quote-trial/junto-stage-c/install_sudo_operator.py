"""One authenticated install only. Does not freeze, back up, or start services.

Input manifest hash must be embedded in the separately reviewed launcher.
Every installed executable/import/config is root-owned and content-pinned.
"""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

BASE = Path('/var/lib/weaveops-stagec-20261204')
UPLOAD = Path('/home/jackson/weaveops-stagec-20261204/sudo-package')
WRAPPER = Path('/usr/local/sbin/weaveops-stagec-operator')
SUDOERS = Path('/etc/sudoers.d/weaveops-stagec-20261204')
ACTIONS = ('status', 'freeze-backup-seal', 'proof', 'handoff',
           'rollback-prepare', 'rollback-release', 'revoke')


def require(ok, code):
    if not ok: raise RuntimeError(code)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_regular(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        st = os.fstat(fd); require(stat.S_ISREG(st.st_mode) and st.st_size < 5_000_000, 'invalid_input_file')
        with os.fdopen(fd, 'rb', closefd=False) as f: return f.read()
    finally: os.close(fd)


def sudoers_text():
    return '# Temporary WeaveOps Stage C only; remove with operator revoke.\n' + \
        'jackson weaveops-server=(root) NOPASSWD: NOSETENV: ' + ', '.join(WRAPPER.as_posix() + ' ' + a for a in ACTIONS) + '\n'


def install(expected_manifest):
    require(os.geteuid() == 0, 'root_required')
    require(subprocess.check_output(['/usr/bin/hostname']).strip() == b'weaveops-server', 'wrong_host')
    require(re.fullmatch('[a-f0-9]{64}', expected_manifest or ''), 'manifest_sha_required')
    os.umask(0o077)
    raw = read_regular(UPLOAD / 'manifest.json'); require(sha(raw) == expected_manifest, 'manifest_changed')
    m = json.loads(raw)
    require(m['contract'] == 'weaveops-stagec-sudo-package.v1', 'manifest_contract')
    require(not any(p.exists() for p in (BASE, WRAPPER, SUDOERS)), 'existing_install_do_not_overwrite')
    for parent in (Path('/var'), Path('/var/lib'), WRAPPER.parent, SUDOERS.parent):
        st = parent.lstat()
        require(st.st_uid == 0 and not stat.S_ISLNK(st.st_mode) and not st.st_mode & 0o022, 'unsafe_parent')
    payload = {}
    for name, digest in m['files'].items():
        require(re.fullmatch(r'(tools|runtime)/[A-Za-z0-9_.-]+', name) is not None, 'unsafe_payload_path')
        require(not (UPLOAD / name).parent.is_symlink(), 'symlink_payload_parent')
        data = read_regular(UPLOAD / name); require(sha(data) == digest, 'payload_changed'); payload[name] = data
    require({'tools/plan.private.json', 'tools/sudo_operator.py', 'tools/direct_hold.py',
             'tools/backup_held.py', 'tools/rollback_a.py', 'tools/common.py', 'tools/source_hold.py',
             'tools/fence_rules.py', 'tools/catalog-proof.sql', 'tools/full-object-inventory.mjs',
             'runtime/paired-backup.py', 'runtime/ainuoke_recovery_gate.py'} <= payload.keys(), 'dependency_missing')
    plan = json.loads(payload['tools/plan.private.json'])
    require(sha(payload['tools/plan.private.json']) == m['planSha256'], 'plan_changed')
    require(plan['sourceProject'] == 'zhixu-quote-trial-i174-v2b'
            and plan['targetProject'] == 'zhixu-quote-trial-junto-c20261203', 'wrong_project')
    policy = json.loads(read_regular(Path('/data/issue174-phase3-20261126b/backups/policy.json')))
    for name in ('paired-backup.py', 'ainuoke_recovery_gate.py'):
        require(sha(payload['runtime/' + name]) == policy['files']['/data/issue174-phase3-20261126b/runtime/' + name],
                'runtime_policy_mismatch')
    BASE.mkdir(mode=0o700)
    for name, data in payload.items():
        dest = BASE / name; dest.parent.mkdir(mode=0o700, exist_ok=True)
        with dest.open('xb') as f: f.write(data)
        os.chmod(dest, 0o600); os.chown(dest, 0, 0)
    body = payload['tools/sudo_operator.py']
    with WRAPPER.open('xb') as f: f.write(body)
    os.chmod(WRAPPER, 0o700); os.chown(WRAPPER, 0, 0)
    rule = sudoers_text(); candidate = BASE / 'sudoers.candidate'; candidate.write_text(rule)
    require(subprocess.run(['/usr/sbin/visudo', '-cf', str(candidate)], capture_output=True).returncode == 0,
            'sudoers_candidate_invalid')
    receipt = {'contract': m['contract'], 'installedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
               'expiresAt': (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=24)).isoformat(),
               'planSha256': m['planSha256'], 'files': m['files'], 'wrapperSha256': sha(body), 'sudoers': rule}
    (BASE / 'installed.json').write_text(json.dumps(receipt, indent=2))
    with SUDOERS.open('x') as f: f.write(rule)
    os.chown(SUDOERS, 0, 0); os.chmod(SUDOERS, 0o440)
    if subprocess.run(['/usr/sbin/visudo', '-c'], capture_output=True).returncode:
        SUDOERS.rename(BASE / 'sudoers.rejected'); raise RuntimeError('sudoers_global_invalid_grant_removed')
    # Execute the installed root-owned wrapper, not anything from UPLOAD.
    r = subprocess.run([str(WRAPPER), 'status'], capture_output=True, text=True)
    require(r.returncode == 0, 'installed_wrapper_status_failed')
    print(json.dumps({'state': 'RESTRICTED_OPERATOR_INSTALLED', 'visudo': 'PASS',
                      'expiresAt': receipt['expiresAt'], 'protectedFiles': len(payload), 'status': json.loads(r.stdout)}))


if __name__ == '__main__':
    try:
        require(len(sys.argv) == 2, 'expected_manifest_argument_required'); install(sys.argv[1])
    except Exception as e:
        failure = {'state': 'INSTALL_STOP_NO_MAINTENANCE',
                   'code': str(e) if isinstance(e, RuntimeError) else type(e).__name__}
        if os.geteuid() == 0:
            # Exclusive, fixed diagnostic output only; no raw traceback/secrets.
            try:
                receipt = Path('/var/tmp/weaveops-stagec-install-failure.json')
                with receipt.open('x') as f: json.dump(failure, f)
                os.chmod(receipt, 0o600); os.chown(receipt, 1000, 1000)
            except OSError: pass
        print(json.dumps(failure))
        raise SystemExit(1)
