"""Opt-in Linux Docker smoke test. Only generated payloads and disposable bind mounts."""
import json
import os
from pathlib import Path
import shutil
import subprocess as sp
import sys
import tempfile
import time
import uuid

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import drill as dr


def child(tag, pg, node, runtime, fail):
    root = Path.cwd()
    d=root/"rehearsal"/tag
    c=root/"checks"/tag
    b=root/"backups"/tag
    d.mkdir(mode=0o700)
    for p in (d/"socket",d/"pgdata"):
        p.mkdir(mode=0o700)
        os.chown(p,70,70)
    def call(*args):
        return sp.check_output(["docker",*args],timeout=50,text=True).strip()
    flags=["--pull","never","--network","none","--read-only","--security-opt","no-new-privileges:true",
           "--cap-drop","ALL","--pids-limit","48","--memory","256m","--cpus","0.5",
           "--tmpfs","/tmp:size=16m,mode=1777,noexec,nosuid","--label","weaveops.drill="+tag]
    db_flags=[*flags,"--user","70:70","--tmpfs","/var/lib/postgresql/data:size=1m",
              "-v",str(d/"socket")+":/run/next-pg","-v",str(d/"pgdata")+":/pgdata"]
    call("run","--rm","--name",tag+"-init",*db_flags,"--entrypoint","initdb",pg,
         "-D","/pgdata","-k","-U","postgres","--auth-local=peer","--auth-host=reject")
    uid=call("run","-d","--name",tag+"-db",*db_flags,"--entrypoint","postgres",pg,"-D","/pgdata",
             "-c","listen_addresses=","-c","unix_socket_directories=/run/next-pg")
    (c/"drill.json").write_text(json.dumps(dict(id=uid)))
    sql=["exec","-u","postgres","-e","PGHOST=/run/next-pg",uid]
    for _ in range(50):
        if sp.run(["docker",*sql,"pg_isready","-d","postgres"],capture_output=True).returncode==0:
            break
        time.sleep(.25)
    call(*sql,"createdb","weaveops")
    # A real active client must prevent smart shutdown even in a private network.
    sleep=sp.Popen(["docker",*sql,"psql","-Xw","-d","weaveops","-c","select pg_sleep(3)"],stdout=sp.DEVNULL)
    try:
        time.sleep(.65)
        try:
            dr.pg_idle(uid)
        except dr.Blocked as error:
            assert str(error)=="db-busy"
        else:
            raise AssertionError("accepted active client")
    finally:
        assert sleep.wait(timeout=8)==0
    dr.pg_idle(uid)
    (d/"personal").mkdir()
    os.chown(d/"personal",10002,65534)
    prog="""const net=require('node:net');const s=net.createServer(c=>c.end());
    s.listen('/tmp/test.sock',()=>console.log('ready',process.pid));
    process.once('SIGTERM',()=>s.close(()=>{console.log('closed');process.exit(0)}));
    setTimeout(()=>process.exit(8),45000)"""
    cid=call("run","-d","--name",tag+"-test-personal",*flags,"--user","10002:65534",
             "-v",str(d/"personal")+":/personal-state","-v",runtime+":/tool-runtime:ro",
             "--entrypoint","flock",node,"-n","/personal-state/owner.lock",
             "/tool-runtime/bin/ld-musl-x86_64.so.1","--library-path","/tool-runtime/lib",
             "/tool-runtime/bin/node","-e",prog,"--","--personal-next")
    for _ in range(40):
        if "ready 1" in call("logs",cid):
            break
        time.sleep(.25)
    else:
        raise AssertionError("personal signal target")
    assert sp.run(["docker","exec",cid,"flock","-n","/personal-state/owner.lock","true"],
                  capture_output=True).returncode==1
    if fail=="yes":
        return 42
    start=time.monotonic()
    call("stop","-t","15",cid)
    assert "closed" in call("logs",cid)
    print("personal TERM, lock contention, busy database rejected",round(time.monotonic()-start,3),flush=True)
    f=b/"manifest.json"
    f.write_text(json.dumps({p:{} for p in ["weaveops.dump","images.tar","snapshot.json","globals.sql","target.json"]}))
    (b/"target.json").write_text(json.dumps({"app":"1"*40}))
    m=dr.checksum(f)
    (c/"manifest.sha256").write_text(m)
    (c/"restore-pass.json").write_text(json.dumps(dict(id=uid,manifest=m)))
    (c/"isolated-123.json").write_text(json.dumps(dr.ZERO))
    return 0


def exercise(pg, node, runtime):
    assert os.geteuid()==0 and Path(runtime).is_absolute()
    assert dr.SHA.fullmatch(pg.removeprefix("sha256:")) and dr.SHA.fullmatch(node.removeprefix("sha256:"))
    assert "backups" not in Path(runtime).resolve().parts
    base=Path(tempfile.mkdtemp(prefix="next-drill-fixture-",dir="/var/tmp"))
    os.chdir(base)
    dr.ROOT=base
    dr.STATE=base/"state"
    # Replace only production identity checks in the fixture. All drill Docker operations are real.
    dr.live=lambda rows:({},set())
    for folder in ["state","checks","backups","rehearsal","bin"]:
        (base/folder).mkdir(mode=0o700)
    (base/"checks/release213.lock").touch()
    dr.HERE=base
    shutil.copy2(HERE/"bin/docker",base/"bin/docker")
    (base/"drill.py").write_text(
        "import runpy,sys\nfrom pathlib import Path\n"
        f"sys.path.insert(0,{str(HERE)!r})\nsys.modules.pop('drill')\n"
        "import drill as real\nreal.ROOT=Path.cwd()\nreal.STATE=Path.cwd()/'state'\n"
        "sys.modules['drill']=real\n")
    for fail in ("no","yes"):
        tag="fixture-371-"+uuid.uuid4().hex[:12]
        d,b,c=dr.identity(tag)
        b.mkdir(mode=0o700)
        c.mkdir(mode=0o700)
        try:
            rc=dr.supervise(tag,[sys.executable,"-IB",str(Path(__file__).resolve()),"child",
                                 tag,pg,node,runtime,fail],"restore")
            job=dr.load_job(tag)
            assert (rc,job["status"]) == ((0,"closed") if fail=="no" else (42,"retained"))
            db,group=dr.members(tag,dr.containers(),job["pin"])
            assert dr.stopped(group) and len(group)==2
            dr.shutdown_tree(d)
            print("real postgres and personal",job["status"],"exit",db["rc"],flush=True)
        finally:
            # Only synthetic containers with this unique label and a writable fixture bind.
            for x in dr.containers():
                if x["tag"] != tag:
                    continue
                assert x["name"].startswith("/"+tag+"-") and x["net"]=="none"
                assert all(d in Path(m["Source"]).parents for m in x["mounts"] if m["RW"])
                if x["state"]=="running":
                    dr.docker("container","stop","--signal","SIGTERM","--timeout","-1",x["id"],timeout=70)
                dr.docker("container","rm",x["id"])
    os.chdir("/var/tmp")
    shutil.rmtree(base)


if __name__=="__main__":
    if sys.argv[1]=="child":
        sys.exit(child(*sys.argv[2:]))
    assert sys.argv[1]=="synthetic"
    exercise(*sys.argv[2:])
