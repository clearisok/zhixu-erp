"""Synthetic-only safety tests. No real Docker socket, database or deployment tree."""
from contextlib import nullcontext
import datetime as dt
from pathlib import Path
import json
import os
import runpy
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import drill as dr
import retire


class Checks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.tag = "fixture-371"
        self.dbid = "a"*64
        self.cid = "b"*64
        self.now = 1000000
        self.job = dict(schema=1, tag=self.tag, started=10, ended=15, finished=20, last_exit=18,
                        mode="restore", passed=True, status="closed", pin=dict(inode=5))
        self.tree = dict(latest=20, unsafe=False, inode=5, bytes=512)
        self.mock(dr, "ROOT", self.root)
        self.mock(dr, "STATE", self.root/"journal")
        self.mock(dr, "REPORTS", self.root/"output")
        self.mock(dr, "HERE", self.root)
        self.mock(dr, "docker", Mock(side_effect=AssertionError("no external commands")))
        self.mock(dr, "private", lambda p: dr.require(p.is_dir() and p.resolve()==p, "untrusted"))
        self.d,self.b,self.c = dr.identity(self.tag)
        for p in (dr.STATE,dr.REPORTS,self.d,self.b,self.c):
            p.mkdir(parents=True)
        self.db = dict(id=self.dbid, name="/fixture-371-db", tag=self.tag, project="", compose_number="",
                       state="exited", rc=0, privileged=False, auto=False, oom=False, net="none",
                       restart="no", restarts=0, ports=None, user="70:70",
                       start="2027-01-01T00:00:00Z",end="2027-01-01T01:00:00Z",
                       mounts=[dict(Type="bind", Source=str(self.d/n), Destination=t, RW=True)
                               for n,t in [("pgdata","/pgdata"),("socket","/run/next-pg")]])
        self.worker = dict(self.db, id=self.cid, name="/fixture-371-test-personal",
                           user="10002:65534", project="contract-invoice",
                           mounts=[dict(Type="bind",Source=str(self.d/"personal"),Destination="/personal-state",RW=True)])
        self.data = {}
        for name in ["images.tar","weaveops.dump","snapshot.json","target.json","globals.sql"]:
            p=self.b/name
            p.write_text('{"app":"'+'3'*40+'"}')
            s=p.stat()
            self.data[name]=[s.st_uid,s.st_gid,s.st_mode,["sha256",dr.checksum(p)]]
        manifest = self.b/"manifest.json"
        manifest.write_text(json.dumps(self.data))
        self.digest = dr.checksum(manifest)
        (self.c/"manifest.sha256").write_text(self.digest)
        (self.c/"restore-pass.json").write_text(json.dumps(dict(id=self.dbid, manifest=self.digest)))
        (self.c/"isolated-123.json").write_text(json.dumps(dr.ZERO))

    def mock(self, target, key, value):
        p=patch.object(target,key,value)
        self.addCleanup(p.stop)
        return p.start()

    def test_strict_ttl(self):
        for duration in (0,259199,259200):
            with self.assertRaises(dr.Blocked):
                dr.eligible(self.job,self.tree,[18],20+duration)
        dr.eligible(self.job,self.tree,[18],20+259201)
        with self.assertRaises(dr.Blocked):
            dr.eligible(self.job,self.tree,[1000],20+259201)

    def test_retention(self):
        for j,t in [(dict(status="retained"),{}),(dict(passed=False),{}),(dict(started=22),{}),
                    ({},dict(latest=self.now+1)),({},dict(unsafe=True)),({},dict(inode=9))]:
            with self.assertRaises(dr.Blocked):
                dr.eligible({**self.job,**j},{**self.tree,**t},[15],self.now)

    def test_receipt_and_manifest(self):
        self.assertEqual(dr.backup(self.tag,self.dbid,True),self.digest)
        with self.assertRaises(dr.Blocked):
            dr.backup(self.tag,self.cid,True)
        (self.b/"weaveops.dump").write_bytes(b"bad")
        with self.assertRaises(dr.Blocked):
            dr.backup(self.tag,self.dbid,True)

    def test_missing_and_extra_files(self):
        (self.b/"extra").touch()
        with self.assertRaises(dr.Blocked):
            dr.backup(self.tag,self.dbid,True)
        (self.b/"extra").unlink()
        (self.b/"images.tar").unlink()
        with self.assertRaises(dr.Blocked):
            dr.backup(self.tag,self.dbid,True)

    def test_plans_and_differences(self):
        dr.evidence(self.job)
        for kind in ["validation","release"]:
            with self.assertRaises((dr.Blocked, OSError)):
                dr.evidence(dict(self.job,mode=kind))
        (self.c/"recheck-123.json").write_text(json.dumps(dict(dr.ZERO,rows=1)))
        with self.assertRaises(dr.Blocked):
            dr.evidence(self.job)
        (self.c/"recheck-123.json").write_text(json.dumps(dr.ZERO))
        (self.c/"verified.json").write_text("{}")
        (self.c/"switched.json").write_text(json.dumps(dict(revision="c"*40)))
        dr.evidence(dict(self.job,mode="release"))
        (self.c/"fallback-used.json").touch()
        with self.assertRaises(dr.Blocked):
            dr.evidence(dict(self.job,mode="release"))

    def test_identity_and_shared_references(self):
        dr.members(self.tag,[self.worker,self.db])
        for changes in (dict(user="postgres"),dict(auto=True),dict(net="bridge"),dict(privileged=True),
                        dict(project="weaveops-next"),dict(tag="other"),dict(restart="always"),
                        dict(mounts=[dict(Type="bind",Source=str(self.root),Destination="/other",RW=False)])):
            with self.assertRaises(dr.Blocked):
                dr.members(self.tag,[dict(self.db,**changes)])
        with self.assertRaises(dr.Blocked):
            dr.members(self.tag,[self.db],dict(ids=[self.cid],db=self.cid,inode=self.d.stat().st_ino))
        with self.assertRaises(dr.Blocked):
            dr.members(self.tag,[self.db,dict(self.worker,compose_number="1")])
        self.worker["mounts"].append(dict(Type="bind",Source=str(self.b),Destination="/else",RW=True))
        with self.assertRaises(dr.Blocked):
            dr.members(self.tag,[self.db,self.worker])

    def test_links_and_holds(self):
        (self.d/"state").symlink_to(self.b)
        self.assertTrue(dr.footprint(self.d)["unsafe"])
        (self.d/"state").unlink()
        os.link(self.b/"weaveops.dump", self.d/"test")
        self.assertTrue(dr.footprint(self.d)["unsafe"])
        (self.c/"keep").touch()
        with self.assertRaises(dr.Blocked):
            dr.marker(self.tag)
        for bad in ["../pgdata", "pgdata","/","foo/../state","socket"]:
            with self.assertRaises(dr.Blocked):
                dr.identity(bad)

    def test_busy_database_and_no_kill(self):
        running = dict(self.db,state="running")
        f=self.mock(dr,"docker",Mock(return_value="on|/pgdata|t|t|1|0|0|0|0"))
        with self.assertRaises(dr.Blocked):
            dr.graceful(running,running)
        self.assertEqual(f.call_count,1)
        f.side_effect=["on|/pgdata|t|t|0|0|0|0|0",self.dbid]
        dr.graceful(running,running)
        self.assertIn("-1",f.call_args.args)
        self.assertIn("SIGTERM",f.call_args.args)
        self.assertEqual(f.call_args.kwargs["timeout"],120)
        f.side_effect=TimeoutError
        with self.assertRaises(TimeoutError):
            dr.graceful(dict(self.worker,state="running"),running)
        self.assertEqual(f.call_count,4)
        self.assertEqual(f.call_args.kwargs["timeout"],60)

    def test_adapter_and_lock(self):
        adapt=runpy.run_path(str(Path(__file__).parent/"bin/docker"))["adapt"]
        old=["run","--name",self.tag+"-test-personal","--label","weaveops.drill="+self.tag,
             "--network","none","--entrypoint","flock","image","-n","/personal-state/owner.lock","node","--personal-next"]
        result=adapt(old[:],self.tag)
        self.assertEqual(result[result.index("image")+1:][:3],["-F","-n","/personal-state/owner.lock"])
        self.assertEqual(adapt(result[:],self.tag),result)
        self.assertEqual(adapt(old[:],"different"),old)
        self.assertEqual(adapt(["compose","config"],self.tag),["compose","config"])
        with self.assertRaises(dr.Blocked):
            adapt([("host" if a=="none" else a) for a in old],self.tag)

    def mock_finish(self):
        for name, val in [("lock",lambda *_: nullcontext()),("live",lambda _:({},set())),
                          ("containers",lambda: [self.db]),("pin_job",lambda *_:(self.db,[self.db])),
                          ("shutdown_tree",lambda _:None),("no_users",lambda _:None)]:
            self.mock(dr,name,val)

    def test_orphan_needs_two_observations_and_is_held(self):
        self.mock_finish()
        self.job.update(status="running")
        f=self.mock(dr.time,"time",Mock(return_value=self.now))
        self.assertEqual(dr.finish(self.job,True),"observing")
        f.return_value+=120
        self.assertEqual(dr.finish(self.job,True),"observing")
        f.return_value+=780
        self.assertEqual(dr.finish(self.job,True),"retained")
        self.assertEqual(dr.load_job(self.tag)["status"],"retained")

    def test_lock_owner_and_restart(self):
        self.mock(dr,"birth",lambda _: "boot-A:100")
        self.assertTrue(dr.owner_running(dict(owner=11,birth="boot-A:100")))
        self.assertFalse(dr.owner_running(dict(owner=11,birth="boot-B:100")))
        self.assertFalse(dr.owner_running(dict(owner=11,birth="boot-A:42")))
        self.assertTrue(dr.owner_running(dict(child=20,child_birth="boot-A:100")))

    @unittest.skipUnless(sys.platform.startswith("linux"), "requires procfs")
    def test_surviving_nested_worker_prevents_both_shutdown_paths(self):
        ready = self.root/"ready"
        release = self.root/"release"
        worker = ("import pathlib,time\n"
                  f"pathlib.Path({str(ready)!r}).touch()\n"
                  "for _ in range(200):\n"
                  f" if pathlib.Path({str(release)!r}).exists(): break\n"
                  " time.sleep(.05)\n")
        parent = "import subprocess,sys; subprocess.Popen([sys.executable,'-I','-c',"+repr(worker)+"])"
        leader = subprocess.Popen([sys.executable,"-I","-c",parent],start_new_session=True)
        job = dict(self.job,child=leader.pid,session=leader.pid,
                   boot=dr.birth(os.getpid()).split(":")[0],status="pending",idle=100)
        self.mock(dr,"lock",lambda *a,**kw:nullcontext())
        try:
            self.assertEqual(leader.wait(timeout=5),0)
            for _ in range(60):
                if ready.exists():
                    break
                time.sleep(.05)
            self.assertTrue(ready.exists())
            self.assertTrue(dr.owner_running(job,child_only=True))
            with self.assertRaisesRegex(dr.Blocked,"worker-active"):
                dr.finish(job)
            dr.write_job(job)
            self.assertEqual(dr.sweep(),0)
            self.assertNotIn("idle",dr.load_job(self.tag))
            self.assertFalse(dr.docker.called)
        finally:
            release.touch()
        for _ in range(60):
            if not dr.runner_session_active(job):
                break
            time.sleep(.05)
        self.assertFalse(dr.runner_session_active(job))

    def test_cancel_failure_abnormal(self):
        self.mock_finish()
        for k in [1,137,143]:
            self.db["rc"]=k
            with self.assertRaises(dr.Blocked):
                dr.finish(self.job)
        self.db["rc"]=0
        self.job.update(passed=False)
        self.assertEqual(dr.finish(self.job),"retained")

    def test_dry_run_and_seven_days(self):
        self.mock(dr,"lock",lambda *a,**kw:nullcontext())
        self.mock(dr,"inventory",lambda:([{"reason":"unmanaged","bytes":500,"tag":self.tag}],3))
        clock=self.mock(dr.dt,"datetime",Mock())
        date=dt.date(2027,1,3)
        (self.root/"first-day").write_text(date.isoformat())
        from datetime import time
        for offset in range(-1,10):
            day=date+dt.timedelta(days=offset)
            clock.now.return_value=Mock(date=lambda:day,time=lambda:time(4))
            dr.report(False)
            dr.report(False)
        self.assertEqual(len(list(dr.REPORTS.glob("*.md"))),7)
        self.assertEqual(dr.checksum(self.b/"manifest.json"),self.digest)
        self.assertTrue(self.d.is_dir())
        self.assertFalse(dr.docker.called)

    def test_limit_batches(self):
        items=[dict(tree=dict(bytes=3*dr.GIB,latest=i)) for i in range(13)]
        self.assertEqual([len(b) for b in retire.batches(items)],[1,5,5,2])
        with self.assertRaises(dr.Blocked):
            list(retire.batches([dict(tree=dict(bytes=18*dr.GIB,latest=0))]))

    def test_no_approval_no_removal(self):
        with self.assertRaises(dr.Blocked):
            retire.retire([],approval=None,broker=None,log=None,check_service=None)
        self.assertTrue(self.d.exists())

    def test_schedule_requires_explicit_approval_and_only_retries_busy(self):
        def run(hour, prior=None, approval=None):
            now = dt.datetime(2027,1,10,hour,45,tzinfo=dr.ZONE)
            return retire.scheduled(now, prior=prior, approval=approval, broker=None,
                                    log=Mock(),check_service=Mock())
        self.assertEqual(run(3),"disabled")
        self.assertEqual(run(4,"busy"),"disabled")
        self.assertEqual(run(5,"busy"),"disabled")
        self.assertEqual(run(6,"busy"),"outside-window")
        self.assertEqual(run(4,"executing"),"no-replay")
        self.assertEqual(run(5,"done"),"no-replay")
        self.assertEqual(run(3,"busy"),"no-replay")
        self.assertFalse(dr.docker.called)

    @unittest.skipUnless(sys.version_info >= (3,11) and __import__('shutil').rmtree.avoids_symlink_attacks,
                         "requires fd-relative deletion on Linux")
    def test_full_synthetic_batch_and_revocation(self):
        self.mock(dr,"lock",lambda *a,**kw: nullcontext())
        self.mock(dr,"idle_window",lambda:None)
        self.mock(dr,"live",lambda rows:({"app":"same"},set()))
        self.mock(dr,"protections",lambda rows:(set(),set()))
        self.mock(dr,"no_users",lambda d:None)
        self.mock(dr,"shutdown_tree",lambda d:None)
        self.mock(dr.time,"time",lambda:2000000000)
        self.job.update(pin=dict(inode=self.d.stat().st_ino,db=self.dbid,ids=[self.dbid]),manifest=self.digest)
        dr.write_job(self.job)
        items=[self.db]
        self.mock(dr,"containers",lambda:items[:])
        chosen=dr.candidate(self.tag,items,(set(),set()),dr.time.time())
        broker=Mock()
        broker.detach.side_effect=lambda tag,ids:items.clear()
        auth=Mock()
        auth.valid.side_effect=[True,True,False]
        log=Mock()
        def run():
            retire.retire([chosen],approval=auth,broker=broker,log=log,check_service=lambda:True)
        with self.assertRaises(dr.Blocked):
            run()
        broker.detach.assert_not_called()
        auth.valid.side_effect=None
        auth.valid.return_value=True
        run()
        broker.detach.assert_called_once_with(self.tag,[self.dbid])
        self.assertFalse(self.d.exists())
        self.assertEqual(dr.backup(self.tag,self.dbid,True),self.digest)
        self.assertEqual(log.call_args.args[0],"verified")

    @unittest.skipUnless(sys.version_info >= (3,11) and __import__('shutil').rmtree.avoids_symlink_attacks,
                         "requires fd-relative deletion on Linux")
    def test_fd_scoped_synthetic_removal(self):
        (self.d/"x").write_text("only test data")
        record=dict(tag=self.tag,tree=dr.footprint(self.d))
        (self.d/"y").touch()
        with self.assertRaises(dr.Blocked):
            retire.clear_path(record,self.d.parent,lambda *a:None)
        record["tree"]=dr.footprint(self.d)
        retire.clear_path(record,self.d.parent,lambda *a:None)
        self.assertFalse(self.d.exists())
        self.assertEqual(dr.backup(self.tag,self.dbid,True),self.digest)


if __name__ == "__main__":
    unittest.main()
