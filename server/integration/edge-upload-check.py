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
from zoneinfo import ZoneInfoNotFoundError


def offline(event, args):
    if event in ("socket.connect", "socket.getaddrinfo"):
        raise AssertionError("network disabled")


sys.addaudithook(offline)
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools" / "ainuoke-bridge"))
from ainuoke_bridge import edge_guard, edge_personal, edge_sessions, edge_upload, contract_files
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
        import batch
        import fabric
        self.enterContext(patch.object(self.erp, "contract_lookup", self.erp.contract_lookup))
        self.enterContext(patch.multiple(batch, blocked=batch.blocked, result_state=batch.result_state))
        self.enterContext(patch.object(fabric, "reconcile", fabric.reconcile))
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

    def flagged(self, number="M2600102", *, consent=True):
        import queue_db as q
        self.client.fake.confirmed.add("94")
        self.client.prepare([("sample.pdf", self.samples.source([number]))])
        self.client.run_one()
        doc = self.client.get_doc()
        self.assertTrue(doc["can_review"], doc["note"])
        self.assertFalse(self.sent or self.client.fake.writes)
        with q.db() as c:
            api = json.loads(q.get(c, doc["id"])["info"])["api"]
            self.assertEqual(api["records"][0]["报表附件标记"], "已上传")
            self.assertEqual(api["records"][0]["附件数量"], "0")
            self.assertEqual(api["attachment_status"], "empty")
        if not consent:
            return doc
        self.assertEqual(self.client.grant(True, [doc]).status_code, 200)
        with q.db() as c:
            identity = c.execute("SELECT epoch,revision,granted FROM delivery WHERE job=?", (doc["id"],)).fetchone()
        self.enterContext(patch.dict(os.environ, TOOL_GRANT_SOCKET="private"))
        self.enterContext(patch.object(edge_upload, "permitted", return_value=True))
        self.desk.upload_grants = {doc["id"]: (tuple(identity), str(uuid4()))}
        return doc

    def test_mixed_contract_batch_only_empty_files_can_be_selected(self):
        import queue_db as q
        numbers = ["M2600102", "M2600103", "F26000011", "F26000012", "F26000013"]
        for i, number in enumerate(numbers):
            rid = str(i+94)
            self.client.fake.main[number] = rid
            if i != 4:
                self.client.fake.confirmed.add(rid)
            if i >= 3:
                self.client.fake.files[rid] = [dict(self.erp.fabric_binding(rid, "F"),
                    fileName="other.jpg", systemId=6080183, id=93)]
        pages = [numbers[0], "", *numbers[1:]]
        self.client.prepare([("sample.pdf", self.samples.source(pages))], proof=True)
        for _ in numbers:
            self.client.run_one()
        rows = self.client.report()["documents"]
        self.assertEqual((rows[0]["start"], rows[0]["end"]), (1, 2))
        self.assertEqual([r["state"] for r in rows], ["ready"]*3 + ["exists"]*2)
        selected = self.client.read("batches/" + self.client.bid + "/selection")["jobs"]
        self.assertCountEqual([r["number"] for r in selected], numbers[:3])
        self.assertFalse(self.sent or self.client.fake.writes)
        self.assertEqual(self.client.grant(False, selected).status_code, 200)
        for _ in selected:
            self.client.run_one()
        self.assertEqual([r["state"] for r in self.client.report()["documents"]], ["done"]*3 + ["exists"]*2)
        self.assertEqual(len(self.client.fake.writes), 3)
        with q.db() as c:
            source = q.get(c, rows[0]["id"])["sha"]
        self.assertNotEqual(next(r["payload"]["sha"] for r in self.sent if r["payload"]["number"] == numbers[0]), source)

    def test_flagged_empty_single_review_and_no_replay(self):
        self.flagged()
        self.client.run_one()
        self.assertEqual([s for s in self.steps if s != "read"], ["file"])
        self.assertEqual(self.client.get_doc()["state"], "done")
        self.assertNotIn("removedReview", self.sent[0]["payload"])
        self.assertEqual(self.forward(self.sent[0], 180)["state"], "uncertain")
        self.assertEqual(len(self.client.fake.writes), 1)

    def test_flagged_empty_previous_attempt_blocks_manual(self):
        import queue_db as q
        doc = self.flagged(consent=False)
        with q.db(True) as c:
            c.execute("INSERT INTO fabric_attempts(number,job,main_id,sha,started) VALUES(?,?,?,?,?)",
                      (doc["number"], doc["id"], "94", "a"*64, q.now()))
        self.assertFalse(self.client.get_doc()["can_review"])
        self.assertEqual(self.client.grant(True, [doc]).status_code, 409)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_flag_changes_alone_do_not_invalidate_consent(self):
        self.flagged("F26000012")
        self.client.fake.confirmed.clear()
        self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "done")
        self.assertEqual([s for s in self.steps if s != "read"], ["file", "confirm"])

    def test_amount_change_still_blocks(self):
        self.flagged()
        self.client.fake.before = "844.00"
        self.client.run_one(ok=False)
        self.assertFalse(self.sent or self.client.fake.writes)

    def negative_flag(self):
        # Keep the report flag negative even when a write has produced a file.
        # The fixture binds the desk exchange on setup. The inner worker uses
        # the fake directly, so cover both reads independently.
        exchange = self.client.fake.exchange

        def report(method, path, *args, **kwargs):
            result = exchange(method, path, *args, **kwargs)
            if path == self.erp.REPORT_PATH:
                body = json.loads(result["dataList"])
                body["rows"][0]["filezt"] = "未上传"
                result["dataList"] = json.dumps(body)
            return result

        self.enterContext(patch.object(self.client.fake, "exchange", report))
        self.enterContext(patch.object(self.erp, "_exchange", report))

    def test_negative_flag_with_an_unrelated_image_blocks_both_modes(self):
        self.negative_flag()
        self.client.fake.files["94"] = [dict(self.erp.fabric_binding("94", "F"),
            fileName="photo.jpg", systemId=6080183, id=92)]
        self.client.prepare([("scan.pdf", self.samples.source(["F26000018"]))], proof=True)
        self.client.run_one()
        doc = self.client.get_doc()
        self.assertEqual(doc["state"], "exists")
        self.assertEqual(self.client.read("batches/" + self.client.bid + "/selection")["jobs"], [])
        for review in (True, False):
            self.assertEqual(self.client.grant(review, [doc]).status_code, 409)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_readback_relies_on_the_file_receipt_when_flag_lags(self):
        import queue_db as q
        doc = self.flagged()
        self.negative_flag()
        self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "done")
        with q.db() as c:
            info = json.loads(q.get(c, doc["id"])["info"])
            self.assertEqual(info["api"]["records"][0]["报表附件标记"], "未上传")
            self.assertEqual(info["api"]["records"][0]["附件数量"], "1")
            self.assertTrue(info["receipt_proof"])
            self.assertNotIn("报表已确认", info["api"]["summary"])
        self.assertEqual(len(self.client.fake.writes), 1)

    def test_readback_rejects_wrong_receipt_even_when_flag_is_positive(self):
        self.flagged()
        self.client.fake.fault = "receipt"
        self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "uncertain")
        self.assertEqual(len(self.client.fake.writes), 1)

    def test_present_with_negative_flag_or_multiple_files(self):
        for names in (["photo.jpg"], ["scan.pdf", "other.pdf"]):
            raw = dict(report=self.erp.CONTRACT["F"], matched=False, attachment_status="conflict",
                       records=[{"合同编号":"F26000012","附件数量":str(len(names)), "报表附件标记":"未上传"}],
                       attachments=names)
            result = contract_files.facts("F26000012", raw)
            self.assertEqual(result["attachment_status"], "present")
            self.assertFalse(contract_files.empty(result))
            self.assertEqual(result["records"][0]["报表附件标记"], "未上传")

    def test_unverified_list_is_not_empty(self):
        raw = dict(report=self.erp.CONTRACT["M"], matched=False, attachment_status="conflict",
                   records=[{"合同编号":"M2600102","附件数量":"0","报表附件标记":"已上传"}])
        for change in ({}, {"attachments":None}, {"attachments":["other.pdf"]},
                       {"attachments":[], "attachment_status":"unknown"}, {"attachments":[], "records":[]}):
            with self.assertRaises(self.erp.Stop):
                contract_files.facts("M2600102", {**raw, **change})

    def test_flagged_lost_response_no_retry(self):
        self.flagged()
        self.client.fake.fault = "timeout"
        self.client.run_one()
        doc = self.client.get_doc()
        self.assertEqual(doc["state"], "uncertain")
        self.assertEqual(self.client.grant(True, [doc]).status_code, 409)
        self.assertEqual(len(self.client.fake.writes), 1)

    def test_flagged_incomplete_file_list(self):
        self.flagged()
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

    def test_flagged_recheck_after_consent(self):
        self.flagged()
        self.client.fake.files["94"] = [dict(self.erp.fabric_binding("94", "M"),
                                      fileName="other.pdf", systemId=6080183, id=92)]
        self.client.run_one(ok=False)
        self.assertFalse(self.sent or self.client.fake.writes)

    def test_flagged_intranet_sees_new_file(self):
        self.flagged()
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

    def test_contract_comparison_does_not_guess_missing_money_or_round(self):
        from ainuoke_bridge.contract_queue import compare_amounts, amount_note

        def evaluate(scan, master, matched=True):
            return compare_amounts(dict(scan=dict(amount=scan), api=dict(
                matched=matched, records=[{"合同总额": master, "币种": "RMB"}])))

        for scan, master, expected in [
            ("1,234.55", "1234.56", "-0.01"), ("7.01", "7.00", "+0.01"),
            ("7.2300", "7.23", "0.00"), ("7.2301", "7.23", "+0.0001"),
            ("9,999,999,999,999,999.11", "9999999999999999.12", "-0.01"),
            ("", "12", None), ("1e3", "12", None), ("12", None, None),
        ]:
            self.assertEqual(evaluate(scan, master)["delta"], expected)
        missing = evaluate("", "12345.6000")
        self.assertEqual(missing["master"], "12,345.60")
        self.assertIn("未识别", amount_note(missing))
        self.assertIn("不符", amount_note(evaluate("10", "12")))
        self.assertIsNone(evaluate("6", "6", False)["master"])
        self.assertIsNone(compare_amounts({"api": {"matched": True, "records": [{}, {}]}})["delta"])

    def test_pending_contract_cannot_authorize_a_changed_or_expired_snapshot(self):
        import queue_db as q
        from ainuoke_bridge.contract_queue import ContractQueue, Decision, snapshot
        choices = ContractQueue()
        job = dict(id="job", revision=4, source="source", number="M2600102",
                   sha="original", start=1, end=2, info='{"amount":"24.90"}')
        choices.pending["job"] = Decision("key", "batch", 4, "session", "permission",
                                          snapshot(job), time.monotonic() + 10)
        def mode(row=job, bid="batch", generation="session", grant="permission", key="key"):
            return choices.submission_mode(row, bid, generation, grant, "batch", {"job": key})

        self.assertEqual(mode(), "review")
        for change in [dict(start=2), dict(sha="changed"), dict(revision=5),
                       dict(number="F2600011"), dict(info='{"amount":"24.91"}')]:
            with self.assertRaises(q.Problem):
                mode(row=dict(job, **change))
        for change in [dict(bid="other"), dict(generation="another"), dict(grant="reissued"),
                       dict(key="canceled"), dict(key=None)]:
            with self.assertRaises(q.Problem):
                mode(**change)
        with patch("ainuoke_bridge.contract_queue.monotonic", return_value=time.monotonic()+11):
            with self.assertRaises(q.Problem):
                mode()

    def test_missing_shanghai_zone_needs_new_consent_after_recovery(self):
        import fabric
        self.queued_contract()
        with patch.object(fabric, "ZoneInfo", side_effect=ZoneInfoNotFoundError) as zone:
            self.client.run_one()
        zone.assert_called_once_with("Asia/Shanghai")
        self.assertEqual(self.steps, ["read"] * 4)
        self.assertIn("内网未受理", self.client.get_doc()["note"])
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.client.send("batches/" + self.client.bid + "/recheck").json["queued"], 1)
        self.client.run_one()
        self.assertFalse(self.client.report()["has_grants"])
        doc = self.client.get_doc()
        self.assertTrue(doc["can_review"])
        self.assertEqual(self.client.grant().status_code, 409)  # This sample requires individual review.
        self.assertFalse(self.client.fake.writes)
        self.assertEqual(self.client.grant(True, [doc]).status_code, 200)
        self.client.run_one()
        self.assertEqual(self.client.get_doc()["state"], "done")
        self.assertEqual(self.steps.count("file"), 1)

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
