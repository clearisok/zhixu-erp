"""Offline only: pinned synthetic PDFs, private queue and last-hop write guard."""
from contextvars import ContextVar
import hashlib
import io
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch
from urllib.parse import parse_qsl, urlsplit
from uuid import uuid4


def offline(event, args):
    if event in ("socket.connect", "socket.getaddrinfo"):
        raise AssertionError("network disabled")


sys.addaudithook(offline)
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools" / "ainuoke-bridge"))
from ainuoke_bridge import edge_guard, edge_personal, edge_sessions, edge_upload, removed_contract
from ainuoke_bridge.edge_plan import _engine


class UploadCheck(TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        source = os.environ["WO_ASSIST_ROOT"]
        self.enterContext(patch.dict(os.environ, TOOL_SOURCE=source, DATA_DIR=str(root),
                                     WEAVEOPS_EDGE_ROLE="personal", WEAVEOPS_EDGE_UPLOADS="1",
                                     WEAVEOPS_EDGE_ONLY="1", TOOL_EDGE_UPLOADS="1", TOOL_EDGE_AUTO_UPLOADS="1",
                                     WEAVEOPS_EDGE_GRANT="e"*64))
        self.erp = _engine()
        sys.path.insert(0, str(Path(source) / "tests"))
        self.addCleanup(sys.path.pop, 0)
        import delivery
        import test_batch
        self.samples = test_batch
        self.client = test_batch.Desk()
        self.addCleanup(self.client.doCleanups)
        self.client.setUp()
        self.base = "http://example.invalid"
        now = int(time.time()*1000)
        (root / "lease").write_text(json.dumps(dict(grant="e"*64, publicUser=edge_guard.account("pub"),
                                                    role="personal", issued=now, until=now+80000)))
        self.file = root / "allowed"
        self.file.write_text("e"*64)
        self.enterContext(patch.multiple(edge_guard, PIN=hashlib.sha256(self.base.encode()).hexdigest(),
                                        AUDIT=root, LEASE=root / "lease", UPLOAD_GRANT=self.file,
                                        origin=lambda: self.base))
        self.enterContext(patch.object(edge_upload, "CLAIMS", root / "claims"))
        self.enterContext(patch.object(edge_personal, "origin", return_value=self.base))
        self.enterContext(patch.object(edge_personal, "build_opener", return_value=self))
        self.enterContext(patch.object(edge_sessions, "call", self.forward))
        self.steps, self.sent = [], []
        self.actor, self.key = str(uuid4()), str(uuid4())
        self.owner = SimpleNamespace(valid=lambda: True, identity=(self.base, "", "private-test-value"),
                                     session=SimpleNamespace(jwt_token="synthetic-session", session_id="offline-session"))
        self.site = edge_personal.Intranet(authorize=self.steps.append)
        self.site.sessions.owners[self.actor] = self.owner
        self.site.bindings[self.actor] = self.key, "test"
        remote = edge_sessions.RemoteSessions()
        remote.active[self.actor] = self.key
        self.desk = SimpleNamespace(remote=True, sessions=remote, generation=self.key, actor=self.actor,
                                    lock=threading.RLock(), session=lambda: test_batch.SESSION)
        context = ContextVar("connection", default=(test_batch.SESSION, self.key))
        self.enterContext(patch.object(delivery, "deliver", delivery.deliver))
        self.enterContext(patch.dict(test_batch.app.app.view_functions))
        edge_upload.install(self.desk, context)

    def forward(self, msg, seconds):
        self.sent.append(msg)
        if msg["action"] == "cancel-upload":
            assert seconds == 3
            return {"ok": True}
        if getattr(self, "relay", False):
            print(json.dumps(msg, separators=(",", ":")), flush=True)
            request = json.loads(sys.stdin.readline())
            assert request == msg
            self.site.authorize = edge_personal.permit
        # The real workers are separate processes. Restore the fixture's read
        # adapter and origin after running the intranet owner in this process.
        with patch.object(self.erp, "_exchange", self.erp._exchange), patch.object(self.erp, "ORIGIN", self.base):
            result = self.site.handle(msg, seconds)
            if getattr(self, "relay", False):
                print(json.dumps(result), flush=True)
                return json.loads(sys.stdin.readline())
            return result

    def open(self, req, timeout):
        target = urlsplit(req.full_url)
        assert target.netloc == "example.invalid" and 0 < timeout <= 20
        assert req.get_header("Authorization") == "synthetic-session"
        params = dict(parse_qsl(target.query))
        if req.get_header("Content-type", "").startswith("multipart/form-data;"):
            assert params == {"token": "synthetic-session"}
        headers = {"Content-Type": req.get_header("Content-type")}
        reply = self.client.fake.exchange(req.get_method(), target.path, headers,
                                          params=params, data=req.data, decode=lambda raw: raw)
        packet = io.BytesIO(reply if type(reply) is bytes else json.dumps(reply).encode())
        packet.status = 200
        return packet

    def invoice(self):
        self.client.prepare([("sample.pdf", self.samples.sample_invoice())], "auto", proof=True)
        self.client.run_one()
        self.assertTrue(self.client.report()["has_grants"])

    def check_buyer(self, pdf, conflict=False):
        self.client.prepare([("buyer.pdf", pdf)], "auto", proof=True)
        self.client.run_one()
        item = self.client.get_doc()
        self.assertIn("购方", item["note"])
        self.assertFalse(self.client.report()["has_grants"])
        self.assertEqual(self.client.grant(docs=[item]).status_code, 409)
        self.assertEqual(item["can_review"], not conflict)
        self.assertEqual(self.client.grant(review=True, docs=[item]).status_code, 409 if conflict else 200)
        self.assertFalse(self.sent or self.client.fake.writes)
        if not conflict:
            self.client.run_one()
            self.assertIs(self.sent[0]["payload"]["singleReview"], True)
            self.assertEqual(self.client.get_doc()["state"], "done")

    def test_missing_record_buyer(self):
        self.client.fake.invoice_rows[0].update(CompanyName="")
        self.check_buyer(self.samples.sample_invoice())

    def test_missing_invoice_buyer(self):
        import pymupdf
        with pymupdf.open(stream=self.samples.sample_invoice(), filetype="pdf") as pdf:
            page = pdf[0]
            page.add_redact_annot(page.search_for("TestBuyer")[0])
            page.apply_redactions()
            self.check_buyer(pdf.tobytes())
        self.assertEqual(self.sent[0]["payload"]["buyer"], "")

    def test_buyer_conflict(self):
        self.client.fake.invoice_rows[0].update(CompanyName="OtherBuyer")
        self.check_buyer(self.samples.sample_invoice(), conflict=True)

    def test_missing_record_buyer_excludes_group(self):
        from test_invoice_groups import seed
        self.client.fake.invoice_rows[0].update(CompanyName="")
        path = seed(self.client, ("total", "total"))
        self.assertFalse(self.client.read(path)["groups"])
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_previously_signed_auto_upload_never_runs_under_manual_only_access(self):
        for kind in ("contract", "invoice"):
            with self.subTest(kind=kind):
                if kind == "contract":
                    self.client.prepare([("one.pdf", self.samples.source(["M2600102"]))], "auto", proof=True)
                    self.client.run_one()
                else:
                    self.invoice()
                self.assertTrue(self.client.report()["has_grants"])
                with patch.dict(os.environ, TOOL_EDGE_AUTO_UPLOADS="0"):
                    stopped = self.client.run_one(ok=False)
                self.assertIn("只允许手动上传", stopped["error"])
                self.assertFalse(stopped["expired"])
                self.assertFalse(self.sent or self.client.fake.writes)
                self.assertNotIn("file", self.steps)

    def test_invoice_auto(self):
        self.invoice()
        self.client.run_one()
        self.assertEqual([s for s in self.steps if s != "read"], ["file", "save", "finish"])
        self.assertEqual(self.client.get_doc()["state"], "done")
        self.assertTrue(self.client.fake.last_save["isOnlySave"])
        self.assertFalse(self.client.fake.last_save["isFlow"])
        self.assertNotIn("/dfc/", json.dumps(self.sent))

    def queued_contract(self):
        import queue_db as q
        self.client.prepare([("one.pdf", self.samples.source(["F26000012"]))])
        self.client.run_one()
        doc = self.client.get_doc()
        self.assertEqual(self.client.grant(True, [{k: doc[k] for k in ("id", "revision", "number")}]).status_code, 200)
        with q.db() as c:
            identity = c.execute("SELECT epoch, revision, granted FROM delivery WHERE job=?", (doc["id"],)).fetchone()
        self.desk.upload_grants = {doc["id"]: (tuple(identity), str(uuid4()))}

    def removed(self, *, seals=True, mixed=False):
        import batch
        import delivery
        import queue_db as q
        number = "M2600102"
        numbers = [number]
        if mixed:
            numbers += ["M2600103", "F26000011", "F26000012", "F26000013"]
        pages = [number, "", *numbers[1:]] if mixed else numbers
        for i, code in enumerate(numbers):
            self.client.fake.main[code] = str(94+i)
            self.client.fake.confirmed.add(str(94+i))
        self.client.prepare([("sample.pdf", self.samples.source(pages))], proof=seals)
        for _ in numbers:
            self.client.run_one()
        item = self.client.get_doc()
        self.assertEqual(item["state"], "failed")
        with q.db() as c:
            job = q.get(c, item["id"])
        api = json.loads(job["info"])["api"]
        self.assertEqual(api["attachment_status"], "conflict")
        self.assertFalse(api["matched"])
        now = int(time.time())
        self.scope = dict(actor=self.actor, operator=self.client.fake.actor["userId"],
                          batch=self.client.bid, job=job["id"], first=job["start"], last=job["end"],
                          source=job["sha"], pdf=delivery.artifact(job)[1],
                          records=edge_upload._hash(api["records"]), issued=now, expires=now+600)
        self.permit = self.file.with_name("private-review")
        self.permit.write_text(json.dumps(self.scope))
        self.permit.chmod(0o600)
        self.enterContext(patch.multiple(removed_contract, PERMIT=self.permit,
                          CASE=removed_contract.digest([self.client.bid, number, "94"])))
        self.enterContext(patch.multiple(batch, checked=batch.checked, blocked=batch.blocked,
                                         grant_issue=batch.grant_issue))
        removed_contract.install(self.desk)
        self.assertFalse(self.client.get_doc()["can_review"])
        self.assertEqual(self.client.send("batches/" + self.client.bid + "/recheck").json["queued"], len(numbers))
        for _ in numbers:
            self.client.run_one()
        return self.client.get_doc()

    def authorize_removed(self, *, mixed=False):
        import queue_db as q
        doc = self.removed(mixed=mixed)
        self.assertTrue(doc["can_review"], doc["note"])
        self.assertEqual(self.client.read("batches/" + self.client.bid + "/selection")["jobs"], [])
        self.assertEqual(self.client.grant(False, [doc]).status_code, 409)
        self.assertFalse(self.sent or self.client.fake.writes)
        self.assertEqual(self.client.grant(True, [doc]).status_code, 200)
        with q.db() as c:
            identity = c.execute("SELECT epoch,revision,granted FROM delivery WHERE job=?", (doc["id"],)).fetchone()
            api = json.loads(q.get(c, doc["id"])["info"])["api"]
            self.assertEqual(api["records"][0]["报表附件标记"], "已上传")
            self.assertFalse(api["matched"])
        self.enterContext(patch.dict(os.environ, TOOL_GRANT_SOCKET="private"))
        self.enterContext(patch.object(edge_upload, "permitted", return_value=True))
        self.desk.upload_grants = {doc["id"]: (tuple(identity), str(uuid4()))}

    def test_removed_only_the_sealed_split_in_a_mixed_batch(self):
        self.authorize_removed(mixed=True)
        self.assertEqual((self.scope["first"], self.scope["last"]), (1, 2))
        self.assertNotEqual(self.scope["source"], self.scope["pdf"])
        self.client.run_one()
        rows = self.client.report()["documents"]
        self.assertEqual([row["state"] for row in rows], ["done"] + ["failed"]*4)
        self.assertFalse(any(row["can_review"] for row in rows[1:]))
        self.assertEqual(self.sent[0]["payload"]["sha"], self.scope["pdf"])
        self.assertEqual(len(self.client.fake.writes), 1)

    def test_removed_single_review_and_no_replay(self):
        self.authorize_removed()
        self.client.run_one()
        self.assertEqual([s for s in self.steps if s != "read"], ["file"])
        self.assertEqual(self.client.get_doc()["state"], "done")
        self.assertEqual(self.sent[0]["payload"]["removedReview"], removed_contract.digest(self.scope))
        self.assertEqual(self.forward(self.sent[0], 180)["state"], "uncertain")
        self.assertEqual(len(self.client.fake.writes), 1)

    def test_removed_stale_or_different_scope(self):
        doc = self.removed()
        self.assertTrue(doc["can_review"])
        for key, new in (("job", "0"*32), ("batch", "1"*32), ("first", 2), ("last", 4),
                         ("actor", str(uuid4())), ("source", "a"*64), ("pdf", "b"*64),
                         ("records", "c"*64), ("expires", 1), ("operator", "100")):
            with self.subTest(field=key):
                self.permit.write_text(json.dumps({**self.scope, key:new}))
                self.assertFalse(self.client.get_doc()["can_review"])
                self.assertEqual(self.client.grant(True, [doc]).status_code, 409)
        self.permit.write_text(json.dumps(self.scope))
        self.permit.chmod(0o644)
        self.assertEqual(self.client.grant(True, [doc]).status_code, 409)
        self.permit.unlink()
        self.assertEqual(self.client.grant(True, [doc]).status_code, 409)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_removed_no_seal(self):
        doc = self.removed(seals=False)
        self.assertFalse(doc["can_review"])
        self.assertEqual(self.client.grant(True, [doc]).status_code, 409)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_removed_prior_attempt_blocks_manual(self):
        import queue_db as q
        doc = self.removed()
        with q.db(True) as c:
            c.execute("INSERT INTO fabric_attempts(number,job,main_id,sha,started) VALUES(?,?,?,?,?)",
                      (doc["number"], doc["id"], "94", self.scope["pdf"], q.now()))
        self.assertFalse(self.client.get_doc()["can_review"])
        self.assertEqual(self.client.grant(True, [doc]).status_code, 409)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_removed_cannot_retarget_even_with_matching_permit(self):
        import queue_db as q
        doc = self.removed()
        with q.db() as c:
            api = json.loads(q.get(c, doc["id"])["info"])["api"]
        for changes in ({"合同编号": "M2600103"}, {"主单 ID": "95"}, {"业务状态": "草拟"},
                        {"附件数量": "1"}, {"报表附件标记": "未上传"}):
            row = {**api["records"][0], **changes}
            self.permit.write_text(json.dumps({**self.scope, "records": edge_upload._hash([row])}))
            self.assertIsNone(removed_contract.approval(
                self.actor, row["合同编号"], dict(api, records=[row])))
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_removed_wrong_operator(self):
        self.authorize_removed()
        self.client.fake.actor["userId"] = "6"
        self.client.run_one(ok=False)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_removed_pdf_changed(self):
        import delivery
        self.authorize_removed()
        with patch.object(delivery, "artifact", return_value=(b"%PDF-other", "b"*64)):
            self.client.run_one(ok=False)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_removed_lost_response_no_retry(self):
        self.authorize_removed()
        self.client.fake.fault = "timeout"
        self.client.run_one()
        doc = self.client.get_doc()
        self.assertEqual(doc["state"], "uncertain")
        self.assertEqual(self.client.grant(True, [doc]).status_code, 409)
        self.assertEqual(len(self.client.fake.writes), 1)

    def test_removed_incomplete_file_list(self):
        self.authorize_removed()
        exchange = self.client.fake.exchange
        def incomplete(method, path, *args, **kwargs):
            if path == self.erp.FILES_PATH:
                return dict(isOk=True, fileInfoList=[], total=1)
            return exchange(method, path, *args, **kwargs)
        def change(msg, seconds):
            with patch.object(self.client.fake, "exchange", incomplete):
                return self.forward(msg, seconds)
        with patch.object(edge_sessions, "call", change):
            self.client.run_one()
        self.assertTrue(self.sent)
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.client.get_doc()["state"], "failed")

    def test_removed_recheck_after_consent(self):
        self.authorize_removed()
        self.client.fake.files["94"] = [dict(self.erp.fabric_binding("94", "M"),
                                      fileName="other.pdf", systemId=6080183, id=92)]
        self.client.run_one(ok=False)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_removed_intranet_requires_own_permit(self):
        self.authorize_removed()
        def revoke(msg, seconds):
            self.permit.unlink()
            return self.forward(msg, seconds)
        with patch.object(edge_sessions, "call", revoke):
            self.client.run_one()
        self.assertTrue(self.sent)
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.client.get_doc()["state"], "failed")

    def test_removed_intranet_sees_new_file(self):
        self.authorize_removed()
        def change(msg, seconds):
            self.client.fake.files["94"] = [dict(self.erp.fabric_binding("94", "M"),
                                          fileName="other.pdf", systemId=6080183, id=92)]
            return self.forward(msg, seconds)
        with patch.object(edge_sessions, "call", change):
            self.client.run_one()
        self.assertTrue(self.sent)
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.client.get_doc()["state"], "failed")

    def test_revocation_after_reservation_blocks_dispatch(self):
        self.queued_contract()
        with patch.dict(os.environ, TOOL_GRANT_SOCKET="private"), \
                patch.object(edge_upload, "permitted", side_effect=[True, True, False]) as permission:
            self.client.run_one()
        self.assertEqual(permission.call_count, 3)
        self.assertFalse(self.desk.upload_grants)
        self.assertEqual(self.client.get_doc()["state"], "failed")
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_worker_restart_cannot_replay_queued_consent(self):
        self.queued_contract()
        self.desk.upload_grants.clear()
        with patch.dict(os.environ, TOOL_GRANT_SOCKET="private"):
            stop = self.client.run_one(ok=False)
        self.assertIn("授权已过期", stop["error"])
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_contract_manual_and_replay(self):
        self.client.prepare([("one.pdf", self.samples.source(["F26000012"]))])
        self.client.run_one()
        doc = self.client.get_doc()
        self.assertEqual(self.client.grant(True, [{k: doc[k] for k in ("id", "revision", "number")}]).status_code, 200)
        self.client.run_one()
        self.assertEqual([s for s in self.steps if s != "read"], ["file", "confirm"])
        self.assertEqual(self.client.get_doc()["state"], "done")
        replay = self.sent[0]
        self.assertEqual(self.forward(replay, 180)["state"], "uncertain")
        self.assertEqual(self.forward(dict(replay, requestId=str(uuid4())), 180)["state"], "uncertain")
        self.assertEqual(len(self.client.fake.writes), 2)
        with self.assertRaises(ValueError):
            self.forward(dict(replay, payload=dict(replay["payload"], url=self.base)), 180)

    def test_difference_requires_confirmed_choice(self):
        from test_invoice_review import InvoiceReview
        case = InvoiceReview()
        case.d = self.client
        case.fake = self.client.fake
        case.row = case.fake.invoice_rows[0]
        case.start(KPAmount="300.00")
        self.assertFalse(self.sent)
        rec = case.expect_saved(["name", "qty"], 12144, 300)
        self.assertEqual(rec["匹配依据"], "品名＋数量")

    def test_group_difference(self):
        from test_invoice_groups import controls, seed
        path = seed(self.client, ("total", "total"))
        items = self.client.read(path)["groups"][0]
        self.assertEqual(self.client.send(path + "/check", **controls(items)).status_code, 200)
        self.client.run_one()
        self.client.run_one()
        self.assertFalse(self.sent)
        group = self.client.read(path)["groups"][0]
        self.assertEqual(self.client.send(path + "/submit", **controls(group), confirmed=True,
                                          exclusive=True).status_code, 200)
        self.client.run_one()
        self.client.run_one()
        self.assertEqual([d["state"] for d in self.client.report()["documents"]], ["done", "done"])

    def test_batch(self):
        self.client.prepare([("split.pdf", self.samples.source(["M2600011", "F26000012"]))], proof=True)
        self.client.run_one()
        self.client.run_one()
        self.assertFalse(self.sent)
        self.assertEqual(self.client.grant().status_code, 200)
        self.client.run_one()
        self.client.run_one()
        self.assertEqual([d["state"] for d in self.client.report()["documents"]], ["done", "done"])
        self.assertEqual(len(self.sent), 2)
        self.assertNotEqual(self.sent[0]["payload"]["sha"], self.sent[1]["payload"]["sha"])

    def test_invoice_save_timeout_no_retry(self):
        self.invoice()
        self.client.fake.fault = "save_timeout"
        self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "uncertain")
        self.assertEqual([s for s in self.steps if s != "read"], ["file", "save"])
        self.assertEqual(self.forward(self.sent[0], 180)["state"], "uncertain")
        self.assertEqual(len(self.client.fake.writes), 2)

    def recheck_then_approve(self):
        self.assertEqual(self.client.get_doc()["state"], "failed")
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.client.send("batches/" + self.client.bid + "/recheck").json["queued"], 1)
        self.client.run_one()
        self.assertFalse(self.client.report()["has_grants"])
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.client.grant().status_code, 200)
        self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "done")

    def test_contract_rejected_before_dispatch_can_recheck(self):
        self.client.prepare([("one.pdf", self.samples.source(["M2600102"]))], "auto", proof=True)
        self.client.run_one()
        self.file.unlink()
        self.client.run_one()
        self.assertNotIn("file", self.steps)
        self.file.write_text("e"*64)
        self.recheck_then_approve()

    def test_invoice_rejected_before_dispatch_can_recheck(self):
        self.client.multiline()
        self.file.unlink()
        self.client.run_one()
        self.assertNotIn("file", self.steps)
        self.file.write_text("e"*64)
        self.recheck_then_approve()

    def test_ambiguous_rejection_cannot_release_reservation(self):
        self.invoice()
        with patch.object(self.desk.sessions, "tool_write",
                          return_value=dict(state="rejected", proofs=[], attachment="", confirmed=0)):
            self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "uncertain")
        with self.samples.q.db() as c:
            self.assertEqual(c.execute("SELECT count(*) FROM invoice_attempts").fetchone()[0], 1)

    def test_late_rejection_keeps_reservation(self):
        self.invoice()
        def late(*args, **kwargs):
            self.enterContext(patch.object(self.samples.q, "now", return_value=self.samples.q.now() + 181_000))
            return dict(state="rejected", proofs=[], attachment="", confirmed=False)
        with patch.object(self.desk.sessions, "tool_write", side_effect=late):
            self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "uncertain")
        with self.samples.q.db() as c:
            self.assertEqual(c.execute("SELECT count(*) FROM invoice_attempts").fetchone()[0], 1)

    def test_changed_invoice_claim_rolls_back_every_release(self):
        self.client.multiline()
        def changed(*args, **kwargs):
            with self.samples.q.db(True) as c:
                c.execute("UPDATE invoice_attempts SET stage='upload' WHERE business_id='33'")
            return dict(state="rejected", proofs=[], attachment="", confirmed=False)
        with patch.object(self.desk.sessions, "tool_write", side_effect=changed):
            self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "uncertain")
        with self.samples.q.db() as c:
            self.assertEqual(c.execute("SELECT count(*) FROM invoice_attempts").fetchone()[0], 2)

    def test_revoke_before_file(self):
        self.invoice()
        self.site.authorize = lambda step: self.file.unlink() if step == "file" else None
        self.client.run_one()
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.client.get_doc()["state"], "uncertain")

    def test_pause_revokes_only_active_upload(self):
        self.invoice()
        def permit(step):
            if step == "save":
                self.client.send("pause", paused=True)
                if self.sent[-1]["action"] == "cancel-upload":
                    raise ValueError("cancelled")
        self.site.authorize = permit
        self.client.run_one()
        command, cancel = self.sent
        self.assertEqual(cancel, dict(actor=self.actor, generation=self.key, action="cancel-upload",
                                      requestId=command["requestId"]))
        self.assertEqual(self.desk.sessions.active[self.actor], self.key)
        self.assertEqual(len(self.client.fake.writes), 1)
        self.assertEqual(self.client.get_doc()["state"], "uncertain")

    def test_batch_stop_targets_matching_batch_only(self):
        self.invoice()
        current = self.client.bid
        other = self.client.new([("b.pdf", self.samples.source(["M2600103"]))])["id"]
        def permit(step):
            if step == "file":
                self.client.send("batches/" + other + "/stop")
                self.assertEqual(len(self.sent), 1)
                self.client.send("batches/" + current + "/stop")
                if self.sent[-1]["action"] == "cancel-upload":
                    raise ValueError("cancelled")
        self.site.authorize = permit
        self.client.run_one()
        self.assertEqual([m["action"] for m in self.sent], ["upload", "cancel-upload"])
        self.assertEqual(self.sent[0]["requestId"], self.sent[1]["requestId"])
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.desk.sessions.active[self.actor], self.key)

    def test_wrong_generation(self):
        self.invoice()
        self.desk.generation = str(uuid4())
        self.client.run_one(ok=False)
        self.assertFalse(self.sent)

    def test_multiline(self):
        self.client.multiline()
        self.client.run_one()
        self.assertEqual([s for s in self.steps if s != "read"], ["file", "save", "finish"] * 2)
        self.assertEqual(self.client.get_doc()["state"], "done")


if __name__ == "__main__":
    if sys.argv[1:] == ["--worker"]:
        case = UploadCheck()
        try:
            case.setUp()
            case.relay = True
            case.invoice()
            case.client.run_one()
            assert case.client.get_doc()["state"] == "done"
        finally:
            case.doCleanups()
    else:
        main()
