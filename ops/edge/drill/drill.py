"""Next-only rehearsal supervisor. No production cleanup or configurable Docker endpoint."""
import argparse
import contextlib
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from zoneinfo import ZoneInfo

ROOT = Path("/data/weaveops-next-20261222")
STATE = Path("/var/lib/next-drill-v1")
REPORTS = Path("/var/log/next-drill-v1")
HERE = Path(__file__).resolve().parent
DOCKER = ("/usr/bin/docker", "--host", "unix:///run/docker.sock")
ZONE = ZoneInfo("Asia/Shanghai")
GIB = 1024**3
TTL = 72 * 3600
PROJECT = "weaveops-next"
ROLES = ("app", "personal", "receiver", "cost-reader", "db")
IDENT = re.compile(r"[a-z0-9][a-zA-Z0-9_-]{1,89}")
SHA = re.compile("[a-f0-9]{64}")
ZERO = dict(files=0, rows=0, roles=0, sequences=0)


class Blocked(RuntimeError):
    """Only fixed, non-sensitive reason codes reach reports."""


def require(condition, reason):
    if not condition:
        raise Blocked(reason)


def private(path):
    st = path.lstat()
    require(path.resolve() == path and stat.S_ISDIR(st.st_mode) and
            st.st_uid == 0 and not st.st_mode & 0o022, "untrusted-directory")


def read(path, limit=32 * 1024**2):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        st = os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_size <= limit, "invalid-file")
        data = stream.read(min(limit, st.st_size or 4096) + 1)
        require(len(data) <= limit and (not st.st_size or st.st_size == len(data)), "changed-read")
        return data


def obj(path):
    return json.loads(read(path))


def atomic(path, payload):
    private(path.parent)
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as f:
        f.write(payload)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)
    fd = os.open(path.parent, os.O_DIRECTORY | os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


@contextlib.contextmanager
def lock(path, shared=False, create=False):
    flags = os.O_NOFOLLOW | os.O_NONBLOCK | os.O_RDONLY
    with os.fdopen(os.open(path, flags | (os.O_CREAT if create else 0), 0o600), "rb") as fp:
        st = os.fstat(fp.fileno())
        require(st.st_nlink == 1 and stat.S_ISREG(st.st_mode) and st.st_uid == 0, "unsafe-lock")
        try:
            fcntl.flock(fp, (fcntl.LOCK_SH if shared else fcntl.LOCK_EX) | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Blocked("busy-lock") from None
        yield fp


def docker(*args, timeout=25):
    result = subprocess.run([*DOCKER, *args], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            timeout=timeout, text=True, check=True)
    return result.stdout.strip()


def containers():
    # Never request Env, credentials, commands or application logs.
    fields = ['.Id', '.Name', '.State.Status', '.State.ExitCode', '.State.OOMKilled',
              '.RestartCount', '.State.FinishedAt', '.HostConfig.RestartPolicy.Name',
              '.HostConfig.NetworkMode', '(index .Config.Labels "weaveops.drill")',
              '.Mounts', '(index .Config.Labels "com.docker.compose.project")',
              '.HostConfig.PortBindings', '.HostConfig.Privileged', '.Config.User',
              '.State.Pid', '.State.StartedAt', '(index .State "Health")', '.HostConfig.AutoRemove', '(index .Config.Labels "com.docker.compose.container-number")']
    fmt = '[' + ','.join('{{json ' + key + '}}' for key in fields) + ']'
    keys = "id name state rc oom restarts end restart net tag mounts project ports privileged user pid start health auto compose_number".split()
    ids = docker("container", "ls", "-aq", "--no-trunc").split()
    require(ids and all(SHA.fullmatch(k) for k in ids), "inventory")
    rows = []
    for i in range(0, len(ids), 32):
        for line in docker("container", "inspect", "--format", fmt, *ids[i:i+32]).splitlines():
            values = json.loads(line)
            require(len(values) == len(keys), "inspect")
            x = dict(zip(keys, values))
            x["health"] = {"Status": (x["health"] or {}).get("Status")}
            rows.append(x)
    require(sorted(x["id"] for x in rows) == sorted(ids), "inventory-drift")
    return rows


def related(path, root):
    return path == root or path in root.parents or root in path.parents


def identity(tag):
    require(IDENT.fullmatch(tag) and tag not in ("objects", "socket", "state", "pgdata"), "bad-tag")
    d, b, c = (ROOT / sub / tag for sub in ("rehearsal", "backups", "checks"))
    return d, b, c


def live(rows):
    ids, versions = {}, set()
    for role in ROLES:
        names = [x for x in rows if x["name"] == "/" + PROJECT + "-" + role + "-1"]
        require(len(names) == 1, "production-missing")
        x = names[0]
        require(x["project"] == PROJECT and not x["tag"] and x["state"] == "running" and
                (x["health"] or {}).get("Status") == "healthy", "production-health")
        ids[role] = x["id"]
        mounts = {m["Destination"]: Path(m["Source"]) for m in x["mounts"]}
        require(not any(related(p, ROOT/"rehearsal") for p in mounts.values()), "production-mount")
        if role == "db":
            require(mounts.get("/pgdata") == ROOT/"pgdata", "production-db")
        else:
            path = mounts["/next"]
            require(path.parent == ROOT/"releases" and re.fullmatch("[0-9a-f]{40}", path.name), "release")
            versions.add(path.name)
    return ids, versions


def members(tag, rows, pinned=None):
    d, _, _ = identity(tag)
    private(d)
    result = []
    db = []
    for x in rows:
        src = [Path(m["Source"]) for m in x["mounts"]]
        hits = [p for p in src if related(p, d) or related(p.resolve(), d)]
        if not hits and x["tag"] != tag:
            continue
        require(x["tag"] == tag and x["name"].startswith("/" + tag + "-") and
                SHA.fullmatch(x["id"]) and x["net"] == "none"
                and (not x["project"] or (x["project"] == "contract-invoice"
                     and x["name"].endswith("-personal") and x["user"] == "10002:65534"
                     and not x["compose_number"]))
                and not x["privileged"] and not x["ports"] and not x["auto"]
                and x["restart"] in ("no", "") and not x["restarts"] and hits, "foreign-container")
        for m in x["mounts"]:
            p = Path(m["Source"])
            require(m["Type"] == "bind" and p.is_absolute() and
                    (not m["RW"] or d in p.parents) and
                    (p not in hits or (p.resolve() == p and d in p.parents)), "foreign-bind")
        if any(m["Destination"] == "/pgdata" for m in x["mounts"]):
            require(x["name"] == "/" + tag + "-db" and x["user"] == "70:70" and
                    len(src) == 2 and {m["Destination"]: Path(m["Source"]) for m in x["mounts"]} ==
                    {"/pgdata": d/"pgdata", "/run/next-pg": d/"socket"}, "db-mount")
            db.append(x)
        result.append(x)
    require(len(db) == 1, "missing-db")
    ids = sorted(x["id"] for x in result)
    if pinned is not None:
        require(ids == pinned["ids"] and db[0]["id"] == pinned["db"] and
                d.stat().st_ino == pinned["inode"], "changed-identity")
    return db[0], result


def pg_idle(uid):
    require(SHA.fullmatch(uid), "db-id")
    sql = """SELECT current_setting('transaction_read_only'),current_setting('data_directory'),
    current_setting('listen_addresses')='',inet_server_addr() IS NULL,
    (SELECT count(*) FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND backend_type='client backend'),
    (SELECT count(*) FROM pg_prepared_xacts),(SELECT count(*) FROM pg_stat_replication),
    (SELECT count(*) FROM pg_replication_slots),(SELECT count(*) FROM pg_subscription)"""
    answer = docker("exec", "-u", "postgres", "-e", "PGHOST=/run/next-pg", "-e",
                    "PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=5000",
                    uid, "psql", "-XAtqw", "-v", "ON_ERROR_STOP=1", "-d", "weaveops", "-c", sql)
    require(answer == "on|/pgdata|t|t|0|0|0|0|0", "db-busy")


def graceful(x, db):
    require(x["state"] == "running", "not-running")
    is_db = x["id"] == db["id"]
    if is_db:
        pg_idle(x["id"])
    # No daemon-side SIGKILL timer. A client timeout leaves the resource held for investigation.
    require(docker("container", "stop", "--signal", "SIGTERM", "--timeout", "-1", x["id"],
                   timeout=120 if is_db else 60) == x["id"], "stop-unconfirmed")


def stopped(group):
    return all(x["state"] == "exited" and x["rc"] == 0 and not x["oom"]
               and not x["restarts"] for x in group)


def shutdown_tree(d):
    pg = d/"pgdata"
    require(not (pg/"postmaster.pid").exists() and not (d/"socket/.s.PGSQL.5432").exists()
            and pg.resolve() == pg and (pg/"global").resolve() == pg/"global"
            and int.from_bytes(read(pg/"global/pg_control", 65536)[16:20], "little") == 1,
            "shutdown-incomplete")


def no_users(d):
    needle = re.compile(re.escape(str(d)) + r"(?:/|\s|$)")
    for proc in Path("/proc").iterdir():
        if not proc.name.isdigit():
            continue
        try:
            for item in (proc/"cwd", proc/"root", proc/"exe", *(proc/"fd").iterdir()):
                try:
                    value = os.readlink(item)
                except (FileNotFoundError, ProcessLookupError):
                    continue
                require(not needle.match(value), "open-file")
            for name in ("maps", "mountinfo"):
                require(not needle.search((proc/name).read_text(errors="replace")), "active-mount")
        except (FileNotFoundError, ProcessLookupError):
            continue
    require(not needle.search(Path("/proc/net/unix").read_text(errors="replace")), "open-socket")


def clock_end(x):
    return dt.datetime.fromisoformat(x["end"].replace("Z", "+00:00")).timestamp()


def write_job(job):
    atomic(STATE / (job["tag"] + ".json"), json.dumps(job, sort_keys=True) + "\n")


def load_job(tag):
    identity(tag)
    job = obj(STATE / (tag + ".json"))
    require(job["tag"] == tag and job["schema"] == 1, "journal-identity")
    return job


def birth(pid):
    # Reused PIDs and reboots cannot renew another job's ownership.
    try:
        start = Path("/proc", str(pid), "stat").read_text().rsplit(")", 1)[1].split()[19]
        return read(Path("/proc/sys/kernel/random/boot_id"), 128).strip().decode() + ":" + start
    except (FileNotFoundError, ProcessLookupError):
        return None


def marker(tag):
    d, b, c = identity(tag)
    for root in (c, d, b):
        if root.exists():
            private(root)
            require(not any(re.search(r"(^|[._-])(hold|keep|pin|pinned|do-not-delete)([._-]|$)",
                                      path.name, re.I) for path in root.iterdir()), "held")


def pin_job(job, rows):
    tag = job["tag"]
    d, _, c = identity(tag)
    marker(tag)
    db, group = members(tag, rows, job.get("pin"))
    require(obj(c/"drill.json")["id"] == db["id"], "missing-drill-id")
    if "pin" not in job:
        require(d.stat().st_ctime >= job["started"] - 1 and
                all(dt.datetime.fromisoformat(x["start"].replace("Z", "+00:00")).timestamp()
                    >= job["started"] - 1 for x in group), "predates-run")
        job["pin"] = dict(db=db["id"], ids=sorted(x["id"] for x in group), inode=d.stat().st_ino)
        write_job(job)
    return db, group


def finish(job, orphan=False):
    """Caller owns the lease, then obtains the release lock, never the reverse."""
    tag = job["tag"]
    d, _, _ = identity(tag)
    with lock(ROOT/"checks/release213.lock"):
        require(not runner_session_active(job), "worker-active")
        rows = containers()
        prod, _ = live(rows)
        db, group = pin_job(job, rows)
        if orphan:
            require(not any(x["state"] not in ("running", "exited") for x in group), "unstable")
            if db["state"] == "running":
                pg_idle(db["id"])
            observed = job.get("idle")
            now = time.time()
            if not observed or not 600 <= now - observed <= 2100:
                if not observed or now < observed or now - observed > 2100:
                    job["idle"] = now
                    write_job(job)
                return "observing"
        # Terminate clients first. Do not kill a busy database to make shutdown succeed.
        order = sorted(group, key=lambda x: (x["id"] == db["id"], "personal" in x["name"]))
        for item in order:
            if item["state"] == "exited":
                continue
            rows = containers()
            require(live(rows)[0] == prod, "production-changed")
            db, current = pin_job(job, rows)
            x = next(x for x in current if x["id"] == item["id"])
            if x["state"] != "exited":
                require(not runner_session_active(job), "worker-active")
                if x["id"] == db["id"]:
                    require(all(v["id"] == db["id"] or v["state"] == "exited" for v in current),
                            "client-running")
                graceful(x, db)
        rows = containers()
        require(live(rows)[0] == prod, "production-changed")
        db, group = pin_job(job, rows)
        require(stopped(group), "abnormal-exit")
        shutdown_tree(d)
        no_users(d)
        if job.get("passed") and not orphan:
            try:
                evidence(job)
                job["manifest"] = backup(tag, db["id"], False)
            except Exception as exc:
                job.update(status="retained", reason=code(exc), finished=time.time())
                write_job(job)
                raise
        job.update(finished=time.time(), last_exit=max(map(clock_end, group)),
                   status="closed" if job.get("passed") and not orphan else "retained")
        job.pop("idle", None)
        write_job(job)
        return job["status"]


def supervise(tag, cmd, mode):
    require(cmd and os.geteuid() == 0 and Path.cwd() == ROOT, "invocation")
    d, _, c = identity(tag)
    private(c)
    with lock(STATE/(tag + ".lock"), create=True):
        require(not os.path.lexists(d) and not os.path.lexists(STATE/(tag+".json")), "occupied")
        rows = containers()
        live(rows)
        require(not any(x["tag"] == tag or x["name"].startswith("/"+tag+"-") for x in rows), "tag-in-use")
        job = dict(schema=1, tag=tag, mode=mode, status="running", started=time.time(),
                   owner=os.getpid(), birth=birth(os.getpid()), passed=False)
        write_job(job)
        env = dict(os.environ, NEXT_DRILL_TAG=tag, PATH=str(HERE/"bin")+":"+os.environ["PATH"])
        rc = 1
        try:
            # The session outlives its leader. A nested worker does not have
            # to inherit our release lock or be a direct child to be seen.
            p = subprocess.Popen(cmd, env=env, start_new_session=True)
            job.update(child=p.pid, child_birth=birth(p.pid), session=p.pid,
                       boot=job["birth"].split(":", 1)[0])
            write_job(job)
            def forward(sig, frame):
                try:
                    os.killpg(p.pid, sig)
                except ProcessLookupError:
                    pass
            saved = {sig: signal.signal(sig, forward)
                     for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)}
            try:
                rc = p.wait()
            finally:
                for sig, old in saved.items():
                    signal.signal(sig, old)
            job["passed"] = rc == 0
        finally:
            job.update(status="pending", ended=time.time())
            write_job(job)
            if "child" not in job or not owner_running(job, child_only=True):
                if not os.path.lexists(d):
                    job.update(status="retained", reason="not-created")
                    write_job(job)
                else:
                    finish(job)
            elif not rc:
                raise Blocked("worker-active")
        return rc


def runner_session_active(job):
    sid = job.get("session")
    if not sid:
        return False
    require(isinstance(sid, int) and sid > 1 and sid == job["child"], "session-identity")
    if job["boot"] != read(Path("/proc/sys/kernel/random/boot_id"), 128).strip().decode():
        return False
    for path in Path("/proc").iterdir():
        if not path.name.isdigit():
            continue
        try:
            # Field 6 is the session ID. A comm may itself contain spaces or ')'.
            fields = (path/"stat").read_text(errors="replace").rsplit(")", 1)[1].split()
            if fields[0] not in ("Z", "X") and int(fields[3]) == sid:
                return True
        except (FileNotFoundError, ProcessLookupError):
            continue
    return False


def owner_running(job, child_only=False):
    return runner_session_active(job) or any(job.get(p) and job.get(b) and birth(job[p]) == job[b] for p, b in
               ([("child", "child_birth")] if child_only else
                [("child", "child_birth"), ("owner", "birth")]))


def code(exc):
    return str(exc) if isinstance(exc, Blocked) else type(exc).__name__


def sweep():
    errors = []
    for path in sorted(STATE.glob("*.json")):
        tag = path.stem
        if not IDENT.fullmatch(tag):
            continue
        try:
            with lock(STATE/(tag+".lock")):
                job = load_job(tag)
                if job["status"] not in ("pending", "running"):
                    continue
                # Losing the supervisor between fork and persistence cannot
                # establish worker absence. Never adopt such a resource.
                require(job.get("session") and job.get("boot"), "unregistered-session")
                if owner_running(job):
                    if job.pop("idle", None) is not None:
                        write_job(job)
                    continue
                try:
                    status = finish(job, orphan=True)
                    print(tag, status, flush=True)
                except Exception:
                    job.pop("idle", None)
                    write_job(job)
                    raise
        except Exception as exc:
            if code(exc) != "busy-lock":
                errors.append((tag, code(exc)))
    for name, reason in errors:
        print(name, reason, file=sys.stderr)
    return int(bool(errors))


def signature(st):
    return (st.st_dev, st.st_ino, st.st_mode, st.st_nlink, st.st_size, st.st_mtime_ns, st.st_ctime_ns)


def checksum(path):
    h = hashlib.sha256()
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        first = os.fstat(f.fileno())
        require(stat.S_ISREG(first.st_mode), "special")
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
        require(signature(first) == signature(os.fstat(f.fileno())), "changed-file")
    return h.hexdigest()


def walk(root):
    dev = root.lstat().st_dev
    def visit(folder):
        for name in sorted(os.listdir(folder)):
            p = folder/name
            st = p.lstat()
            require(st.st_dev == dev and not os.path.ismount(p), "nested-mount")
            yield p, st
            if stat.S_ISDIR(st.st_mode):
                yield from visit(p)
    yield from visit(root)


def footprint(d):
    st = d.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_dev == ROOT.stat().st_dev and
            not os.path.ismount(d) and d.resolve() == d, "bad-tree")
    latest = max(st.st_ctime, st.st_mtime)
    size = st.st_blocks*512
    h = hashlib.sha256(repr(signature(st)).encode())
    unsafe = False
    for p, s in walk(d):
        size += s.st_blocks*512
        latest = max(latest, s.st_ctime, s.st_mtime)
        if not (stat.S_ISDIR(s.st_mode) or (stat.S_ISREG(s.st_mode) and s.st_nlink == 1)):
            unsafe = True
        h.update(repr((str(p.relative_to(d)), signature(s))).encode())
    return dict(bytes=size, latest=latest, inode=st.st_ino, fingerprint=h.hexdigest(), unsafe=unsafe)


def backup(tag, dbid, full):
    _, b, c = identity(tag)
    private(b)
    private(c)
    receipt = obj(c/"restore-pass.json")
    digest = checksum(b/"manifest.json")
    require(digest == receipt["manifest"] == read(c/"manifest.sha256").decode().strip()
            and receipt["id"] == dbid and SHA.fullmatch(dbid), "receipt")
    manifest = obj(b/"manifest.json")
    require({"weaveops.dump", "snapshot.json", "target.json", "globals.sql", "images.tar"} <= set(manifest),
            "incomplete-backup")
    if full:
        seen = set()
        for p, s in walk(b):
            name = str(p.relative_to(b))
            if name == "manifest.json":
                continue
            seen.add(name)
            if stat.S_ISREG(s.st_mode):
                content = ["sha256", checksum(p)]
            elif stat.S_ISDIR(s.st_mode):
                content = ["directory"]
            elif stat.S_ISLNK(s.st_mode):
                content = ["link", os.readlink(p)]
            else:
                raise Blocked("special-backup-file")
            require(manifest.get(name) == [s.st_uid, s.st_gid, s.st_mode, content], "backup-mismatch")
        require(seen == set(manifest) and checksum(b/"manifest.json") == digest, "backup-inventory")
    return digest


def evidence(job):
    tag = job["tag"]
    _, b, c = identity(tag)
    require(job["mode"] in ("restore", "validation", "release"), "mode")
    require(not (c/"fallback-used.json").exists(), "fallback")
    def passed(prefix):
        files = sorted(c.glob(prefix+"-*.json"))
        require(files and obj(files[-1]) == ZERO, "comparison")
    passed("isolated")
    if list(c.glob("recheck-*.json")) or job["mode"] == "release":
        passed("recheck")
    if job["mode"] != "release":
        require(not any((c/f).exists() for f in ("switched.json", "switch-start.json")), "wrong-plan")
    if job["mode"] != "restore":
        require((c/"verified.json").is_file() or
                all((c/f).is_file() for f in ("rollback-pass.json", "candidate-pass.json")), "unverified-tests")
    version = None
    if job["mode"] == "release":
        sw = obj(c/"switched.json")
        version = sw.get("revision") or sw.get("version")
        require(re.fullmatch(r"[0-9a-f]{40}", version), "switch")
    target = obj(b/"target.json")["app"]
    require(re.fullmatch(r"[0-9a-f]{40}", target), "target")
    return version, target


def protections(rows):
    _, keep = live(rows)
    recent = []
    for p in (ROOT/"checks").iterdir():
        if not p.is_dir() or p.is_symlink() or not IDENT.fullmatch(p.name):
            continue
        sw = p/"switched.json"
        if sw.is_file() and (p/"restore-pass.json").is_file() and not (p/"fallback-used.json").exists():
            value = obj(sw)
            revision = value.get("version") or value.get("revision")
            if revision and re.fullmatch("[a-f0-9]{40}", revision):
                recent.append((sw.stat().st_mtime, p.name, revision))
    tags = set()
    for _, tag, rev in sorted(recent, reverse=True)[:3]:
        tags.add(tag)
        keep.add(rev)
        target = ROOT/"backups"/tag/"target.json"
        if target.is_file():
            keep.add(obj(target)["app"])
    successful = []
    for p in STATE.glob("*.json"):
        j = load_job(p.stem)
        if j["status"] == "closed" and j["passed"]:
            successful.append((j["finished"], j["tag"]))
    tags.update(t for _, t in sorted(successful, reverse=True)[:3])
    return tags, keep


def eligible(job, tree, exits, now):
    require(job["status"] == "closed" and job["passed"] is True, "retained")
    require(0 < job["started"] <= job["ended"] <= job["finished"] <= now, "clock")
    require(0 < job["last_exit"] <= now and 0 < tree["latest"] <= now, "clock")
    last = max(job["finished"], job["last_exit"], tree["latest"], *exits)
    require(now - last > TTL, "waiting-72h")
    require(not tree["unsafe"], "unsafe-node")
    require(job["pin"]["inode"] == tree["inode"], "new-tree")


def candidate(tag, rows, protected, now, tree=None):
    job = load_job(tag)
    d, _, _ = identity(tag)
    marker(tag)
    require(tag not in protected[0], "protected")
    db, group = members(tag, rows, job["pin"])
    require(stopped(group), "exit")
    tree = tree or footprint(d)
    eligible(job, tree, [clock_end(x) for x in group], now)
    shutdown_tree(d)
    no_users(d)
    version, _ = evidence(job)
    require(not version or version not in protected[1], "release-in-use")
    digest = backup(tag, db["id"], True)
    require(digest == job["manifest"], "backup-changed")
    return dict(tag=tag, tree=tree, ids=job["pin"]["ids"], db=db["id"], manifest=digest)


def idle_window():
    require(os.getloadavg()[0] < max(2, (os.cpu_count() or 1)*.85), "load")
    require(not (ROOT/"edge/state/receipts/intent.json").exists() and
            not (ROOT/"material/feed/paused").exists(), "publish-active")
    e = obj(ROOT/"edge/status/continuity.json")
    require(e.get("personal") and e["status"] == "ok" and 0 <= time.time()-e["now"]/1000 < 30, "channel")


def inventory():
    idle_window()
    rows = containers()
    protected = protections(rows)
    now = time.time()
    items = []
    for d in sorted((ROOT/"rehearsal").iterdir()):
        if not d.is_dir() or not IDENT.fullmatch(d.name):
            continue
        item = {"tag": d.name, "bytes": 0, "reason": "unmanaged"}
        try:
            tree = footprint(d)
            item.update(bytes=tree["bytes"], age=int((now-tree["latest"])//3600))
            if (STATE/(d.name+".json")).exists():
                candidate(d.name, rows, protected, now, tree)
                item["reason"] = "candidate"
            elif d.name in protected[0]:
                item["reason"] = "protected"
            elif any(x["tag"] == d.name and x["state"] != "exited" for x in rows):
                item["reason"] = "unmanaged-running"
        except Exception as exc:
            item["reason"] = code(exc)
        items.append(item)
    usage = subprocess.check_output(["/usr/bin/du", "-sx", "-B1", str(ROOT/"backups")],
                                    timeout=120, stderr=subprocess.DEVNULL).split()[0]
    return items, int(usage)


def fmt(n):
    return f"{n/GIB:.2f} GiB"


def report(preview):
    now = dt.datetime.now(ZONE)
    day = now.date()
    dest = REPORTS/(day.isoformat()+".md")
    if not preview:
        first = dt.date.fromisoformat(read(HERE/"first-day").decode().strip())
        if not 0 <= (day-first).days < 7 or now.time() < dt.time(3,30) or dest.exists():
            return
    free = shutil.disk_usage(ROOT).free
    flag = next((s for n,s in [(50,"接收保护线"),(64,"备份门槛"),(80,"严重"),(100,"预警")]
                 if free <= n*GIB), "正常")
    lines = [f"# 恢复演练试报 · {day}", "", f"可用 {fmt(free)}，{flag}。仅报告，删除 0 项。"]
    try:
        with lock(ROOT/"checks/release213.lock", shared=True):
            items, size = inventory()
            total = sum(x["bytes"] for x in items)
            possible = [x for x in items if x["reason"] == "candidate"]
            lines += [f"正式备份 {fmt(size)}，演练 {len(items)} 组共 {fmt(total)}。",
                      f"拟清理 {len(possible)} 组共 {fmt(sum(x['bytes'] for x in possible))}。",
                      "未登记、异常与保护项保留。年龄按最后变更估算，实际资格还需结束回执和完整校验。"]
            stats = dict(free=free, backup=size, drill=total)
            previous = []
            for i in range(1,8):
                p = REPORTS/((day-dt.timedelta(days=i)).isoformat()+".stats")
                if p.is_file():
                    previous.append((i,obj(p)))
            if previous:
                days, old = previous[-1]
                rate = (old["free"]-free)/days
                forecast = f"距备份门槛约 {max(0, (free-64*GIB)/rate):.1f} 天" if rate>0 else "无净增长"
                lines += [f"过去 {days} 天备份净增 {fmt(size-old['backup'])}，演练净增 {fmt(total-old['drill'])}，{forecast}。"]
            else:
                lines.append("首日采样，尚无增长趋势。")
            lines += ["", "| 演练 | 占用 | 年龄（小时） | 判定 |", "| --- | ---: | ---: | --- |"]
            for x in sorted(items, key=lambda a: -a.get("age",0)):
                lines.append(f"| {x['tag']} | {fmt(x['bytes'])} | {x.get('age','?')} | {x['reason']} |")
            if not preview:
                atomic(dest.with_suffix(".stats"), json.dumps(stats))
    except Exception as exc:
        lines.append("未完成检查，全部保留。原因 "+code(exc))
    result = "\n".join(lines)+"\n"
    if preview:
        print(result, end="")
    else:
        atomic(dest, result)


def main():
    parser = argparse.ArgumentParser()
    cmds = parser.add_subparsers(dest="action", required=True)
    for op in ("sweep","report","preview"):
        cmds.add_parser(op)
    run = cmds.add_parser("run")
    run.add_argument("mode", choices=("restore","validation","release"))
    run.add_argument("tag")
    run.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    require(os.geteuid() == 0, "root")
    for path in (ROOT, ROOT/"checks", ROOT/"rehearsal", ROOT/"backups", STATE):
        private(path)
    if args.action == "run":
        return supervise(args.tag, args.command, args.mode)
    if args.action == "sweep":
        return sweep()
    report(args.action == "preview")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as ex:
        sys.exit(code(ex))
