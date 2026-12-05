"""Stage C operator helpers. Importing this module performs no I/O or mutation."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time

SOURCE_PROJECT = 'zhixu-quote-trial-i174-v2b'
TARGET_PROJECT = 'zhixu-quote-trial-junto-c20261203'
REHEARSAL_PROJECT = 'zhixu-quote-trial-junto-b20261203-r2'
MAIN = 'ab855176ee8721ed7e3e049a69850866b9be9269'
APP_SOURCE = '190e452deae52f264474308458f83a41d5fe2d6e'
APP_IMAGE = 'sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6'
PG_IMAGE = 'sha256:721873c34ceb9f8d8fc265984940dc982404c105f19ad51be9fdc5970a6080ea'
OBJECT_IMAGE = 'sha256:6dabb4a2088c9a79908de3bc05f4586c23ad2182c8908e7e3acbf61c1467fb20'
ROOT = Path('/data/weaveops-stagec-20261203')
SOURCE_POLICY = Path('/data/issue174-phase3-20261126b/backups/policy.json')


def require(ok, code):
    if not ok:
        raise RuntimeError(code)


def sha(path):
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def run(args, data=None, timeout=120):
    p = subprocess.run(args, input=data, capture_output=True, timeout=timeout)
    require(p.returncode == 0, 'command_failed:' + Path(args[0]).name)
    return p.stdout


def hostname():
    return run(['hostname']).decode().strip()


def inspect(project):
    require(project in (SOURCE_PROJECT, TARGET_PROJECT, REHEARSAL_PROJECT), 'unapproved_project')
    ids = run(['docker', 'ps', '-aq', '--filter', 'label=com.docker.compose.project=' + project]).decode().split()
    if not ids:
        return {}
    rows = json.loads(run(['docker', 'inspect', *ids]))
    result = {}
    for row in rows:
        labels = row['Config']['Labels']
        service = labels.get('com.docker.compose.service')
        require(labels.get('com.docker.compose.project') == project and service not in result,
                'ambiguous_target')
        require(service in ('app', 'gateway', 'database', 'objects', 'objects-tls'), 'unexpected_service')
        expected = PG_IMAGE if service == 'database' else OBJECT_IMAGE if service == 'objects' else APP_IMAGE
        require(row['Image'] == expected, 'image_changed')
        if service != 'gateway':
            require(not row.get('HostConfig', {}).get('PortBindings'), 'internal_service_published')
        for m in row['Mounts']:
            if m['Type'] == 'volume':
                require(m['Name'].startswith(project + '_'), 'foreign_volume')
        result[service] = row
    return result


def sql(project, query, timeout=300, role='postgres'):
    return run(['docker', 'exec', '-i', project + '-database-1', 'psql', '-XqAt',
                '-v', 'ON_ERROR_STOP=1', '-U', role, '-d', 'quote_trial'],
               query.encode(), timeout).decode()


def wait_healthy(project, services, timeout=60):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        rows = inspect(project)
        if all(k in rows and rows[k]['State']['Running']
               and rows[k]['State'].get('Health', {}).get('Status') == 'healthy' for k in services):
            return
        time.sleep(1)
    raise RuntimeError('health_wait_timeout_keep_entry_closed')


def private_write(path, value):
    path = Path(path)
    require(path.parent.resolve().is_relative_to(ROOT.resolve()), 'private_output_outside_task')
    with path.open('x', encoding='utf8') as f:
        os.chmod(path, 0o600)
        f.write(json.dumps(value, indent=2) + '\n')
        f.flush(); os.fsync(f.fileno())
    # Admission/abort receipts must be durable before changing a live entry.
    if os.name != 'nt':
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try: os.fsync(directory)
        finally: os.close(directory)


def load_plan(path, execute=None):
    path = Path(path)
    p = json.loads(path.read_text(encoding='utf8'))
    require(p['contract'] == 'weaveops-junto-stagec-plan.v1', 'plan_contract')
    require(p['main'] == MAIN and p['sourceProject'] == SOURCE_PROJECT and p['targetProject'] == TARGET_PROJECT,
            'plan_target_changed')
    require(p['access'] == 'tailscale-only' and p['targetPort'] == 18444, 'unapproved_access')
    require(p['root'] == str(ROOT), 'task_root_changed')
    if execute is not None:
        require(execute == sha(path), 'exact_plan_acknowledgement_required')
    return p


def elapsed(t0, now=None):
    start = dt.datetime.fromisoformat(t0)
    require(start.tzinfo is not None, 'timezone_required')
    seconds = ((now or dt.datetime.now(dt.timezone.utc)) - start).total_seconds()
    require(seconds >= 0, 'clock_regressed')
    return seconds


def admission_allowed(t0, necessary_acceptance, source_cold, target_never_opened, now=None):
    # Leave at least five minutes before the mandatory minute-60 no-go deadline.
    return elapsed(t0, now) < 55 * 60 and all((necessary_acceptance, source_cold, target_never_opened))


def verify_bundle(root, expected_hash):
    supplied = Path(root)
    require(not supplied.is_symlink(), 'unsafe_bundle_root')
    root = supplied.resolve()
    require(root.is_dir() and not any(p.is_symlink() for p in root.rglob('*')), 'unsafe_bundle_symlink')
    require(re.fullmatch('[a-f0-9]{64}', expected_hash or ''), 'manifest_hash_required')
    require(sha(root / 'manifest.json') == expected_hash, 'manifest_hash_mismatch')
    m = json.loads((root / 'manifest.json').read_text(encoding='utf8'))
    require(m['state'] == 'BACKUP_VERIFIED' and m['maintenanceHold'] is True
            and m['originalServicesResumed'] is False, 'held_pair_required')
    require(m['source'] == APP_SOURCE and m['tables'] == 147, 'backup_identity_changed')
    for name, item in m['files'].items():
        require(isinstance(name, str) and not Path(name).is_absolute()
                and '..' not in Path(name).parts and '\\' not in name, 'unsafe_manifest_path')
        f = root / name
        require(not f.is_symlink() and f.resolve().is_relative_to(root), 'unsafe_manifest_path')
        require(f.is_file() and f.stat().st_size == item['bytes'] and sha(f) == item['sha256'], 'file_integrity_failed')
    require({'database.dump', 'database-snapshot.json', 'source-catalog.private.json',
             'migration-checksums.json', 't0-baseline.private.json', 'object-bundle/objects.json'} <= set(m['files']),
            'backup_inventory_incomplete')
    actual_files = {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
    require(actual_files == set(m['files']) | {'manifest.json'}, 'unmanifested_bundle_file')
    return m
