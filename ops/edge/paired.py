"""Next only. Pair a read-only PostgreSQL export with business files.
Restore is hard-wired to a new, offline drill cluster. Never write to the source.
Run from the verified Compose project root with an independently recorded target.
"""
from pathlib import Path
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess as sp
import sys
import time

PG = 'sha256:721873c34ceb9f8d8fc265984940dc982404c105f19ad51be9fdc5970a6080ea'
SITE = 'weaveops-next'
DB = SITE + '-db-1'
ROOT = Path.cwd()
FILES = ['objects', 'state', 'material', 'cost/history', 'personal/state', 'toolbox/state']
CONF = ['compose.yml', 'compose.material.yml', 'compose.personal.yml', 'compose.cost.yml',
        'compose.toolbox.yml', 'compose.toolbox-writes.yml']
PGCONF = ['pg_ident.conf', 'pg_hba.conf', 'postgresql.conf', 'postgresql.auto.conf']
ROLES = ('app', 'personal', 'material', 'cost-reader')


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def command(args, **kwargs):
    return sp.run(args, check=True, timeout=600, stderr=sp.DEVNULL, **kwargs)


def output(args):
    return command(args, stdout=sp.PIPE).stdout


def inspect(name):
    return json.loads(output(['docker', 'inspect', name]))[0]


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def save(path, data):
    with path.open('x') as f:
        json.dump(data, f, sort_keys=True)
        f.flush()
        os.fsync(f.fileno())


def read(path):
    return json.loads(path.read_bytes())


def private(folder):
    require(folder.is_absolute() and folder.resolve() == folder and folder.is_dir()
            and folder.stat().st_uid == 0 and folder.stat().st_mode & 0o077 == 0, 'private_folder')


def mounts(info):
    return {m['Destination']: Path(m['Source']) for m in info['Mounts'] if m['Type'] == 'bind'}


def live_identity(target):
    services = {}
    for service in ROLES:
        info = inspect(f'{SITE}-{service}-1')
        revision = target[service]
        require(re.fullmatch('[a-f0-9]{40}', revision) and
                info['Config']['Labels']['com.docker.compose.project'] == SITE and
                'WEAVEOPS_REVISION=' + revision in info['Config']['Env'] and
                mounts(info)['/next'] == ROOT / 'releases' / revision and
                info['State']['Running'] and info['State']['Health']['Status'] == 'healthy',
                'service_changed')
        services[service] = [info['Id'], info['Image'], info['State']['StartedAt']]
    app = mounts(inspect(SITE + '-app-1'))
    for dest, source in [('/material-feed', 'material/feed'), ('/state/next', 'state'),
                         ('/state/next/objects', 'objects'), ('/run/next-pg', 'socket')]:
        require(app[dest] == ROOT / source, 'unexpected_mount')
    require(mounts(inspect(SITE+'-material-1'))['/material-feed'] == app['/material-feed'], 'feed_mismatch')
    return services


def files(base, items=FILES, *, skip_socket=True):
    result = {}
    for item in items:
        start = base / item
        require(not start.is_symlink() and start.exists(), 'missing_input')
        for p in [start, *sorted(start.rglob('*'))] if start.is_dir() else [start]:
            require(not p.is_symlink(), 'unsafe_link')
            if p.is_dir():
                continue
            if skip_socket and p.is_socket() and (base / 'toolbox/state') in p.parents:
                continue
            require(p.is_file() and p.stat().st_nlink >= 1, 'unsafe_file')
            if item in ('objects', 'state'):
                require(p.stat().st_uid == 65534 and not (p.stat().st_mode & 0o077), 'object_mode')
            result[str(p.relative_to(base))] = [sha(p), p.stat().st_size]
    return result


def copy(base, dst, items):
    for item in items:
        path = dst / item
        require(not path.exists() and not path.is_symlink(), 'destination_exists')
        path.parent.mkdir(parents=True, exist_ok=True)
        if (base / item).is_dir():
            command(['rsync', '-a', '--no-specials', '--no-devices', str(base / item) + '/', str(path) + '/'], stdout=sp.DEVNULL)
        else:
            command(['cp', '-a', '--', str(base / item), str(path)])


def database(name, src, write=False):
    info = inspect(name)
    require(info['State']['Running'] and info['Config']['User'] == '70:70'
            and info['Image'] == PG and info['HostConfig']['NetworkMode'] == 'none'
            and mounts(info)['/pgdata'] == src / 'pgdata' and
            mounts(info)['/run/next-pg'] == src / 'socket', 'wrong_database')
    if write:
        require(name == DRDB and name != DB and src == DR and
                DR.resolve() == DR and DR.parent == ROOT / 'rehearsal' and
                info['Config']['Labels'].get('weaveops.drill') == TAG, 'restore_forbidden')
    return ['docker', 'exec', '-i', '-u', 'postgres', '-e', 'PGHOST=/run/next-pg', '-e',
            'PGOPTIONS=-c timezone=UTC -c datestyle=ISO,YMD -c statement_timeout=240000 -c lock_timeout=4000'
            + ('' if write else ' -c default_transaction_read_only=on'), info['Id']]


def snapshot(name, src, dest=None):
    args = database(name, src)
    before = files(src)
    start = time.time_ns()
    # Keep the transaction that owns the snapshot open for pg_dump and the
    # complete table digests. Check non-MVCC sequences again at the end.
    with sp.Popen(args + ['psql', '-XqAtw', '-v', 'ON_ERROR_STOP=1', '-d', 'weaveops'],
                  stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.DEVNULL, text=True) as proc:
        def query(sql):
            proc.stdin.write(sql + ';\n')
            proc.stdin.flush()
            row = proc.stdout.readline().strip()
            require(row, 'sql_no_result')
            return row

        mark = query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot()')
        require(re.fullmatch('[0-9A-F-]+', mark) and
                query("SELECT current_setting('listen_addresses'),current_setting('data_directory'),"
                      "inet_server_addr() IS NULL,current_user,current_setting('data_checksums'),"
                      "current_setting('transaction_read_only')") == '|/pgdata|t|postgres|on|on', 'db_identity')
        for sql in ["SELECT count(*) FROM pg_constraint WHERE NOT convalidated AND connamespace='public'::regnamespace",
                    "SELECT count(*) FROM pg_index WHERE NOT indisvalid",
                    "SELECT count(*) FROM pg_authid WHERE rolpassword IS NOT NULL",
                    "SELECT count(*) FROM app_users u WHERE active AND archived_at IS NULL AND NOT EXISTS"
                    "(SELECT 1 FROM app_user_roles ur JOIN app_roles r ON r.id=ur.role_id AND r.archived_at IS NULL"
                    " WHERE ur.user_id=u.id)"]:
            require(query(sql) == '0', 'db_invariant')
        require(query("SELECT count(*)||'/'||max(version) FROM schema_migrations") == '76/77', 'schema_changed')
        roles = query("SELECT jsonb_agg(r ORDER BY rolname) FROM (SELECT rolname,rolsuper,rolinherit,"
                      "rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolconnlimit,rolvaliduntil,"
                      "rolbypassrls,rolconfig FROM pg_roles WHERE rolname NOT LIKE 'pg_%') r")
        objects = json.loads(query("SELECT coalesce(json_object_agg('objects/'||id,json_build_array(sha256,byte_size)),"
                                   "'{}'::json) FROM quote_attachments WHERE lifecycle='available'"))
        require(objects == {k: v for k, v in before.items() if k.startswith('objects/')}, 'attachment_pair')
        relations = json.loads(query("SELECT json_object_agg(relname,relkind ORDER BY relname) FROM pg_class"
                                     " WHERE relnamespace='public'::regnamespace AND relkind IN ('r','S')"))
        require(all(re.fullmatch('[a-zA-Z_0-9]+', t) for t in relations) and
                list(relations.values()).count('r') == 181 and list(relations.values()).count('S') == 13, 'schema_scope')

        def sequences():
            return {t: query(f'SELECT last_value::text,is_called FROM public."{t}"')
                    for t, kind in relations.items() if kind == 'S'}

        seq = sequences()
        if dest is not None:
            require(name == DB and src == ROOT and dest == BK, 'incorrect_source')
            copy(src, dest, FILES)
            require(files(dest) == before, 'file_pair')
            with (dest / 'globals.sql').open('xb') as f:
                command(args + ['pg_dumpall', '--globals-only', '--no-role-passwords', '-w'], stdout=f)
            with (dest / 'weaveops.dump').open('xb') as f:
                command(args + ['pg_dump', '-Fc', '--create', '--snapshot=' + mark,
                                '--lock-wait-timeout=4000', '-w', '-d', 'weaveops'], stdout=f)
            with (dest / 'weaveops.dump').open('rb') as f:
                command(args + ['pg_restore', '--list'], stdin=f, stdout=sp.DEVNULL)
        rows = {}
        for t, kind in relations.items():
            if kind == 'r':
                rows[t] = query("SELECT count(*),encode(sha256(coalesce(string_agg(h,''::bytea ORDER BY h),"
                                "''::bytea)),'hex') FROM (SELECT sha256(convert_to(to_jsonb(r)::text,'UTF8')) h "
                                f'FROM public."{t}" r) s')
        require(seq == sequences(), 'sequence_moved')
        proc.stdin.write('ROLLBACK;\n')
        proc.stdin.close()
        require(proc.wait(timeout=15) == 0, 'snapshot_incomplete')
    require(before == files(src), 'files_moved')
    print(json.dumps(dict(action='snapshot', tables=len(rows), sequences=len(seq), files=len(before),
                          attachments=len(objects), duration_ms=(time.time_ns()-start)//1000000)), flush=True)
    return dict(roles=roles, files=before, rows=rows, sequences=seq)


def bundle(folder):
    entries = {}
    for p in sorted(folder.rglob('*')):
        if p == folder / 'manifest.json':
            continue
        s = p.lstat()
        if p.is_symlink():
            content = ['link', os.readlink(p)]
        elif p.is_dir():
            content = ['directory']
        else:
            require(p.is_file(), 'unexpected_entry')
            content = ['sha256', sha(p)]
        entries[str(p.relative_to(folder))] = [s.st_uid, s.st_gid, s.st_mode, content]
    return entries


def verify_backup():
    private(BK)
    require(sha(BK/'manifest.json') == (CK/'manifest.sha256').read_text().strip()
            and bundle(BK) == read(BK/'manifest.json'), 'manifest_mismatch')


def sqlite_check(base):
    count = 0
    for top in ('cost/history', 'toolbox/state'):
        for p in (base / top).rglob('*'):
            require(not p.is_symlink() and not p.name.endswith(('-journal', '-wal', '-shm')), 'sqlite_busy')
            if p.is_file():
                with p.open('rb') as f:
                    if f.read(16) != b'SQLite format 3\0':
                        continue
                conn = sqlite3.connect(p.as_uri()+'?mode=ro&immutable=1', uri=True)
                try:
                    require(conn.execute("PRAGMA integrity_check").fetchall() == [('ok',)], 'sqlite_integrity')
                    count += 1
                finally:
                    conn.close()
    print(json.dumps(dict(action='sqlite', count=count)), flush=True)


def configuration():
    found = files(ROOT, [*CONF, '.env', 'personal/key', *['pgdata/' + x for x in PGCONF]])
    auth = mounts(inspect(SITE+'-material-1'))
    for name in ('username', 'password'):
        p = auth['/private/'+name]
        require(p.is_file() and not p.is_symlink() and not p.stat().st_mode & 0o077 and
                p.stat().st_uid == 10001, 'source_mode')
        found[name] = [sha(p), p.stat().st_size]
    return found


def backup():
    require(shutil.disk_usage(ROOT).free > 64*1024**3, 'disk_reserve')
    before = live_identity(TARGET)
    database(DB, ROOT)
    config = configuration()
    BK.mkdir(mode=0o700)
    private(BK)
    materials = BK/'restricted'
    materials.mkdir(mode=0o700)
    copy(ROOT, materials, ['.env', 'personal/key', *['pgdata/' + x for x in PGCONF]])
    auth = mounts(inspect(SITE+'-material-1'))
    for name in ('username', 'password'):
        command(['cp', '-a', '--', str(auth['/private/'+name]), str(materials/name)])
    save(materials/'configuration.json', config)
    save(BK/'services.json', before)
    save(BK/'target.json', TARGET)
    support = set()
    for rev in set(TARGET.values()):
        path = ROOT / 'releases' / rev
        require(path.resolve() == path and (path/'node_modules').is_symlink()
                and os.readlink(path/'node_modules') == '/app/node_modules', 'unsafe_release')
        command(['sha256sum', '-c', '--quiet', 'SHA256SUMS'], cwd=path, stdout=sp.DEVNULL)
        support.add('releases/' + rev)
    tools = mounts(inspect(SITE + '-personal-1'))['/tool-source'].parent
    require(tools.parent == ROOT/'toolbox' and re.fullmatch('[0-9a-f]{40}', tools.name), 'tool_source')
    support.add('toolbox/' + tools.name)
    copy(ROOT, BK, [*CONF, *sorted(support)])
    images = sorted({v[1] for v in before.values()} | {PG})
    with (BK/'images.tar').open('xb') as f:
        command(['docker', 'image', 'save', *images], stdout=f)
    command(['tar', '-tf', str(BK/'images.tar')], stdout=sp.DEVNULL)
    require(files(ROOT, CONF) == files(BK, CONF), 'configuration_drift')
    for name, entry in config.items():
        dest = (BK if name in CONF else materials) / name
        require([sha(dest), dest.stat().st_size] == entry, 'configuration_pair')
    print('configuration_and_images_verified', flush=True)
    save(BK/'snapshot.json', snapshot(DB, ROOT, BK))
    sqlite_check(BK)
    require(live_identity(TARGET) == before and configuration() == config, 'service_drift')
    save(BK/'manifest.json', bundle(BK))
    with (CK/'manifest.sha256').open('x') as out:
        out.write(sha(BK/'manifest.json')+'\n')
    command(['sync', '-f', str(BK)])
    verify_backup()
    print('backup_verified', flush=True)


def compare(src, name, label):
    ref = read(BK/'snapshot.json')
    result = snapshot(name, src)
    delta = {k: sum(result[k].get(item) != ref[k].get(item) for item in set(result[k]) | set(ref[k]))
             for k in ('files', 'sequences', 'rows')}
    delta['roles'] = int(result['roles'] != ref['roles'])
    save(CK/(label+'-'+str(time.time_ns())+'.json'), delta)
    print(json.dumps(dict(action=label, differences=delta)), flush=True)
    require(not any(delta.values()), 'changed_snapshot')


def restore():
    verify_backup()
    require(shutil.disk_usage(ROOT).free > 60*1024**3, 'disk_reserve')
    DR.mkdir(mode=0o700)
    private(DR)
    copy(BK, DR, FILES)
    copy(BK/'restricted', DR, ['personal/key'])
    require(files(DR) == read(BK/'snapshot.json')['files'], 'restore_pair')
    sqlite_check(DR)
    for item in ('pgdata', 'socket'):
        (DR/item).mkdir(mode=0o700 if item == 'pgdata' else 0o755)
        os.chown(DR/item, 70, 70)
    (DR/'socket').chmod(0o755)
    flags = ['--pull', 'never', '--label', 'weaveops.drill='+TAG, '--network', 'none',
             '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
             '--tmpfs', '/tmp:size=128m,mode=1777,noexec,nosuid', '--ulimit', 'core=0',
             '--tmpfs', '/var/lib/postgresql/data:size=1m,noexec,nosuid',
             '--memory', '1280m', '--cpus', '1.5', '--pids-limit', '96', '--user', '70:70',
             '-v', str(DR/'pgdata')+':/pgdata', '-v', str(DR/'socket')+':/run/next-pg']
    command(['docker', 'run', '--rm', '--name', TAG+'-init', *flags, '--entrypoint', 'initdb', PG,
             '-D', '/pgdata', '-E', 'UTF8', '--locale=C', '-k', '-U', 'postgres',
             '--auth-local=peer', '--auth-host=reject'], stdout=sp.DEVNULL)
    copy(BK/'restricted', DR/'config-copy', ['pgdata/'+x for x in PGCONF])
    for name in PGCONF:
        command(['install', '-o', '70', '-g', '70', '-m', '600', str(DR/'config-copy/pgdata'/name),
                 str(DR/'pgdata'/name)])
    identifier = output(['docker', 'run', '-d', '--name', DRDB, *flags, '--shm-size', '256m',
                         '--entrypoint', 'postgres', PG, '-D', '/pgdata', '-c', 'listen_addresses=',
                         '-c', 'unix_socket_directories=/run/next-pg', '-c', 'log_min_error_statement=panic']).decode().strip()
    require(re.fullmatch('[a-f0-9]{64}', identifier), 'dr_identifier')
    save(CK/'drill.json', {'id': identifier})
    for _ in range(40):
        args = database(DRDB, DR, write=True)
        require(args[-1] == identifier, 'dr_identity')
        if sp.run(args+['pg_isready', '-d', 'postgres'], stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=10).returncode == 0:
            break
        time.sleep(1)
    sql = args + ['psql', '-XAtqw', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres']
    require(output(sql+['-c', 'SELECT count(*) FROM pg_database WHERE NOT datistemplate']).strip() == b'1',
            'dr_not_empty')
    globals_sql = (BK/'globals.sql').read_bytes()
    marker = b'\nCREATE ROLE postgres;\n'
    require(globals_sql.count(marker) == 1, 'unexpected_globals')
    command(sql, input=globals_sql.replace(marker, b'\n'), stdout=sp.DEVNULL)
    with (BK/'weaveops.dump').open('rb') as inp:
        command(args + ['pg_restore', '--create', '--exit-on-error', '-w', '-d', 'postgres'],
                stdin=inp, stdout=sp.DEVNULL)
    compare(DR, DRDB, 'isolated')
    save(CK/'restore-pass.json', {'id': identifier, 'manifest': sha(BK/'manifest.json'), 'time': time.time_ns()})
    print('isolated_restore_verified', flush=True)


def main(mode):
    os.umask(0o077)
    require(os.geteuid() == 0 and re.fullmatch(r'edge-284-[a-z0-9-]{3,35}', TAG), 'run_identity')
    for folder in (ROOT, ROOT/'backups', ROOT/'checks', ROOT/'rehearsal', CK):
        private(folder)
    require(set(TARGET) == set(ROLES), 'target_set')
    if mode == 'backup':
        backup()
    elif mode == 'restore':
        restore()
    elif mode == 'compare':
        verify_backup()
        require(read(CK/'restore-pass.json')['manifest'] == sha(BK/'manifest.json')
                and TARGET == read(BK/'target.json') and live_identity(TARGET) == read(BK/'services.json')
                and configuration() == read(BK/'restricted/configuration.json'), 'changed_site')
        compare(ROOT, DB, 'recheck')
    else:
        raise ValueError('mode')


if __name__ == '__main__':
    try:
        TAG = sys.argv[2]
        require(re.fullmatch(r'edge-284-[a-z0-9-]{3,35}', TAG), 'tag')
        CK = ROOT/'checks'/TAG
        BK = ROOT/'backups'/TAG
        DR = ROOT/'rehearsal'/TAG
        DRDB = TAG+'-db'
        private(CK)
        TARGET = read(CK/'target.json')
        # A standalone restore owns its whole drill. For multi-step validation
        # wrap the outer runner, so later checks can still use the temporary DB.
        if sys.argv[1] == 'restore':
            manager = '/usr/local/libexec/next-drill-v1/drill.py'
            if not os.environ.get('NEXT_DRILL_TAG'):
                os.execv(sys.executable, [sys.executable, '-IB', manager, 'run', 'restore',
                                          TAG, '--', sys.executable, '-IB', *sys.argv])
            require(os.environ['NEXT_DRILL_TAG'] == TAG and
                    Path(shutil.which('docker') or '') == Path(manager).parent/'bin/docker',
                    'drill_supervision_required')
        main(sys.argv[1])
    except Exception as exc:
        import traceback
        print(json.dumps(dict(stopped=type(exc).__name__, line=traceback.extract_tb(exc.__traceback__)[-1].lineno,
                              reason=str(exc) if type(exc) is RuntimeError else 'operation_failed')), file=sys.stderr)
        sys.exit(1)
