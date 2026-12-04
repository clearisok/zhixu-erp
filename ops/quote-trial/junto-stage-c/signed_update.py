#!/usr/bin/python3 -I
"""Fixed verifier: signed, complete Stage C generations; never shell/path input.

This file, entry and public key are installed once under root protection and
are deliberately NOT in the update allowlist. Old generations are retained.
"""
import base64
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile

BASE = Path('/var/lib/weaveops-stagec-20261204')
MAX_BYTES = 4_000_000
FILES = frozenset(('tools/plan.private.json', 'tools/sudo_operator.py',
    'tools/direct_hold.py', 'tools/backup_held.py', 'tools/rollback_a.py',
    'tools/common.py', 'tools/source_hold.py', 'tools/fence_rules.py',
    'tools/catalog-proof.sql', 'tools/full-object-inventory.mjs',
    'runtime/paired-backup.py', 'runtime/ainuoke_recovery_gate.py'))
ENV = {'PATH': '/usr/sbin:/usr/bin:/sbin:/bin', 'HOME': '/root', 'LANG': 'C.UTF-8'}
OPENSSL = '/usr/bin/openssl'


def require(ok, code):
    if not ok: raise RuntimeError(code)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique(pairs):
    value = {}
    for k, v in pairs:
        require(k not in value, 'duplicate_json_key'); value[k] = v
    return value


def loads(raw):
    return json.loads(raw, object_pairs_hook=unique)


def protected(path):
    st = path.lstat()
    require(st.st_uid == 0 and not stat.S_ISLNK(st.st_mode) and not st.st_mode & 0o022,
            'unsafe_root_path')


def fsync_dir(path):
    if os.name == 'posix':
        fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
        try: os.fsync(fd)
        finally: os.close(fd)


def write(path, data):
    with path.open('xb') as f:
        os.chmod(path, 0o600); f.write(data); f.flush(); os.fsync(f.fileno())


def signature_ok(raw, signature, key):
    with tempfile.TemporaryDirectory(prefix='verify-', dir=BASE) as temp:
        temp = Path(temp); write(temp/'manifest', raw); write(temp/'signature', signature)
        p = subprocess.run([OPENSSL, 'dgst', '-sha256', '-verify', str(key),
            '-signature', str(temp/'signature'), str(temp/'manifest')],
            capture_output=True, env=ENV, timeout=15)
        require(p.returncode == 0, 'signature_rejected')


def decode(raw, trust, current):
    require(0 < len(raw) <= MAX_BYTES, 'package_size')
    envelope = loads(raw)
    require(set(envelope) == {'manifest', 'signature', 'files'}, 'envelope_format')
    manifest_raw = base64.b64decode(envelope['manifest'], validate=True)
    signature = base64.b64decode(envelope['signature'], validate=True)
    require(len(manifest_raw) <= 20_000 and len(signature) == 384, 'signature_format')
    signature_ok(manifest_raw, signature, BASE/'signing-public.pem')
    m = loads(manifest_raw)
    require(set(m) == {'contract', 'sequence', 'previous', 'planSha256', 'files'}, 'manifest_format')
    require(m['contract'] == 'weaveops-stagec-signed-update.v1', 'contract')
    require(type(m['sequence']) is int and m['sequence'] == current['sequence'] + 1, 'sequence_replay')
    require(m['previous'] == current['manifestSha256'], 'previous_generation_changed')
    require(m['planSha256'] == trust['planSha256'], 'plan_changed')
    require(set(m['files']) == FILES and set(envelope['files']) == FILES, 'file_allowlist')
    payload = {}
    for name in sorted(FILES):
        spec = m['files'][name]
        require(set(spec) == {'sha256', 'bytes'}, 'file_spec')
        data = base64.b64decode(envelope['files'][name], validate=True)
        require(0 < len(data) <= 500_000 and type(spec['bytes']) is int
                and len(data) == spec['bytes'] and sha(data) == spec['sha256'], 'file_integrity')
        if name in trust['immutableFiles']:
            require(sha(data) == trust['immutableFiles'][name], 'immutable_dependency_changed')
        if name.endswith('.py'): compile(data, name, 'exec')
        payload[name] = data
    return m, manifest_raw, payload


def audit(event):
    with (BASE/'update-audit.jsonl').open('a') as f:
        f.write(json.dumps({**event, 'at': dt.datetime.now(dt.timezone.utc).isoformat()})+'\n')
        f.flush(); os.fsync(f.fileno())


def activate(raw, trust, current, healthcheck):
    """Caller holds operation.lock. Durable generation before one pointer swap.

    pending.json precedes the swap: entry recovers it after power/process loss.
    A failed new-generation read-only preflight restores the exact old pointer.
    """
    m, signed, payload = decode(raw, trust, current)
    ident = sha(signed); dest = BASE/'generations'/ident
    require(not dest.exists(), 'generation_already_exists')
    dest.mkdir(mode=0o700)
    for name, data in payload.items():
        (dest/name).parent.mkdir(mode=0o700, exist_ok=True); write(dest/name, data)
    conf = {k: trust[k] for k in ('expiresAt', 'planSha256', 'wrapperSha256', 'sudoers')}
    conf.update({'files': {n: sha(d) for n,d in payload.items()}, 'generation': ident})
    write(dest/'installed.json', json.dumps(conf, sort_keys=True).encode())
    write(dest/'signed-manifest.json', signed)
    for folder in (dest/'tools', dest/'runtime', dest, dest.parent): fsync_dir(folder)
    next_pointer = {'sequence': m['sequence'], 'manifestSha256': ident}
    write(BASE/'pending.json', json.dumps({'previous': current, 'next': next_pointer}).encode())
    fsync_dir(BASE)
    try:
        replace_pointer(next_pointer)
        healthcheck(dest)
    except BaseException:
        replace_pointer(current)
        (BASE/'pending.json').unlink(); fsync_dir(BASE)
        audit({'state': 'ROLLED_BACK', 'generation': ident})
        raise
    # Record commit before removing recovery marker. Entry can distinguish a
    # completed generation from an interrupted healthcheck after a power loss.
    write(dest/'validated.json', json.dumps(next_pointer).encode()); fsync_dir(dest)
    (BASE/'pending.json').unlink(); fsync_dir(BASE)
    audit({'state': 'APPLIED', 'generation': ident, 'sequence': m['sequence']})
    return next_pointer


def replace_pointer(value):
    temp = BASE/'active.next'
    if temp.exists(): temp.unlink()  # only fixed root-private transaction scratch
    write(temp, json.dumps(value, sort_keys=True).encode())
    os.replace(temp, BASE/'active.json'); fsync_dir(BASE)
    # Compatibility receipt only; active.json is the single dispatch authority.
    installed = BASE/'generations'/value['manifestSha256']/'installed.json'
    if installed.is_file():
        mirror=BASE/'installed.next'
        if mirror.exists(): mirror.unlink()
        write(mirror,installed.read_bytes());os.replace(mirror,BASE/'installed.json');fsync_dir(BASE)


def recover():
    p = BASE/'pending.json'
    if p.exists():
        pending = loads(p.read_bytes()); next_value = pending['next']
        validated = BASE/'generations'/next_value['manifestSha256']/'validated.json'
        committed = validated.is_file() and loads(validated.read_bytes()) == next_value
        replace_pointer(next_value if committed else pending['previous'])
        p.unlink(); fsync_dir(BASE)
        audit({'state': 'RECOVERED_COMMITTED' if committed else 'RECOVERED_OLD'})


def run_generation(dest, action):
    env = {**ENV, 'STAGEC_ENTRY_LOCKED': '1'}
    code = 'import runpy;runpy.run_path('+repr(str(dest/'tools/sudo_operator.py'))+",run_name='__main__')"
    return subprocess.run(['/usr/bin/python3', '-I', '-B', '-c', code, action],
        env=env, cwd=BASE, capture_output=True, timeout=1800)


def check_generation(dest):
    p = run_generation(dest, 'status')
    require(p.returncode == 0, 'new_generation_status_failed')
    result = loads(p.stdout)['result']
    require(result['state'] == 'SUDO_OPERATOR_READY', 'new_generation_not_ready')
    if result['sourcePhase'] == 'ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL':
        require(result['actualDroppedIdentityPreflight']['state'] == 'ACTUAL_DROPPED_IDENTITY_PREFLIGHT_PASS',
                'new_generation_identity_failed')


def main():
    require(sys.argv[1:] == ['apply'], 'exact_apply_required')
    require(os.geteuid() == 0, 'root_required')
    os.umask(0o077); os.environ.clear(); os.environ.update(ENV)
    for p in (BASE, BASE/'trust.json', BASE/'signing-public.pem', Path(__file__)):
        protected(p)
    require(subprocess.check_output(['/usr/bin/hostname'],env=ENV).strip() == b'weaveops-server','wrong_host')
    trust = loads((BASE/'trust.json').read_bytes())
    require(sha((BASE/'signing-public.pem').read_bytes()) == trust['publicKeySha256'], 'public_key_changed')
    require(dt.datetime.now(dt.timezone.utc) < dt.datetime.fromisoformat(trust['expiresAt']), 'grant_expired')
    import fcntl
    with (BASE/'operation.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        recover()
        current = loads((BASE/'active.json').read_bytes())
        # Bounded read; no caller-specified file, path, command or environment.
        raw = sys.stdin.buffer.read(MAX_BYTES+1)
        try:
            result = activate(raw, trust, current, check_generation)
        except Exception as e:
            audit({'state': 'REJECTED', 'code': str(e) if isinstance(e,RuntimeError) else type(e).__name__})
            raise
        print(json.dumps({'state': 'SIGNED_UPDATE_APPLIED', **result}))


if __name__ == '__main__':
    try: main()
    except Exception as e:
        print(json.dumps({'state': 'UPDATE_DENIED_OR_ROLLED_BACK',
            'code': str(e) if isinstance(e,RuntimeError) else type(e).__name__})); raise SystemExit(1)
