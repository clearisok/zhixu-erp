"""Run the actual pinned PP engine through the private relay and last hop offline."""
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from unittest import TestCase, main
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4


def offline(event, args):
    if event in ("socket.connect", "socket.getaddrinfo"):
        raise AssertionError("network disabled")


sys.addaudithook(offline)
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools" / "ainuoke-bridge"))
from ainuoke_bridge import edge_guard, edge_personal, edge_plan, edge_sessions
from ainuoke_bridge.personal_session import PersonalSessions
from toolbox_offline_erp import OfflineERP


def example():
    rows = [dict(id=str(i), ticket=1, contract="F0000011", declaration="A1",
                 item="2" if i == 43 else "1", name="Fabric", unit="kg",
                 qty=str(n), bgQty=str(n), declared="25", base=f"{n*5}.00",
                 adjustment="-1.00", pay=f"{n*5-1}.00") for i, n in [(41, 1), (42, 1), (43, 4)]]
    return dict(count=3, version=0, reason="", expected="27.00", domestic=True, supplier="Vendor",
                ids=[r["id"] for r in rows], scope=rows)


class Offline:
    def request(self, **kwargs):
        return {"data": {"isOk": True, "sessionId": "test-session", "jwtToken": "test-sample-one"}}


class DraftTests(TestCase):
    def setUp(self):
        self.root = root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.base = "http://example.invalid"
        self.enterContext(patch.dict(os.environ, WEAVEOPS_PLAN_DRAFTS="1", WEAVEOPS_EDGE_ONLY="1",
                                     TOOL_PLAN_DRAFTS="1", WEAVEOPS_EDGE_ROLE="personal",
                                     WEAVEOPS_EDGE_GRANT="e"*64, TOOL_SOURCE=os.environ["WO_ASSIST_ROOT"],
                                     DATA_DIR=str(root)))
        now = int(time.time()*1000)
        (root / "lease").write_text(json.dumps(dict(grant="e"*64, publicUser=edge_guard.account("pub"),
                                                    role="personal", issued=now, until=now+80000)))
        (root / "allowed").write_text("e"*64)
        self.enterContext(patch.multiple(edge_guard, PIN=hashlib.sha256(self.base.encode()).hexdigest(),
                                        AUDIT=root, LEASE=root / "lease", DRAFT_GRANT=root / "allowed",
                                        origin=lambda: self.base))
        self.enterContext(patch.object(edge_plan, "CLAIMS", root / "claims"))
        self.enterContext(patch.object(edge_personal, "origin", return_value=self.base))
        self.enterContext(patch.object(edge_personal, "build_opener", return_value=self))
        edge_plan._engine()
        from flask import Flask
        self.enterContext(Flask("offline").test_request_context("/api/plan-draft", method="POST"))
        self.upstream = OfflineERP()
        self.upstream.start(plan_only=True)
        self.steps = []
        self.site = edge_personal.Intranet(PersonalSessions(transport=Offline), authorize=self.steps.append)
        self.remote = edge_sessions.RemoteSessions()
        self.enterContext(patch.object(edge_sessions, "call", side_effect=self.site.handle))
        self.actor, self.key, self.request = (str(uuid4()) for _ in range(3))
        self.assertEqual(self.remote.dispatch(dict(actor=self.actor, action="login", username="Example",
                                                  password="fake-pass", generation=self.key)), "connected")

    def open(self, req, timeout):
        from io import BytesIO
        target = urlsplit(req.full_url)
        assert target.netloc == "example.invalid" and req.get_header("Referer").startswith(self.base + "/")
        assert 0 < timeout <= 20
        reply = self.upstream.exchange(req.get_method(), target.path, req.headers, data=req.data)
        packet = BytesIO(json.dumps(reply).encode())
        packet.status = 200
        return packet

    def draft(self):
        return self.remote.plan_draft(self.actor, self.key, self.request, example())

    def test_only_one_draft_and_replay_refused(self):
        self.assertEqual(self.draft()["state"], "draft")
        self.assertEqual(self.draft()["state"], "uncertain")
        self.assertEqual([v for v in self.steps if v != "read"], ["generate", "save", "finish"])
        self.assertEqual(self.upstream.draft.load_count, 2)
        self.assertEqual(len(list((self.root / "claims").iterdir())), 1)

    def test_lost_save_never_reissued(self):
        (self.root / "offline-scenario").write_text("lost response")
        reply = self.draft()
        self.assertEqual((reply["state"], reply["pp"]), ("uncertain", "PP9900001"))
        self.assertEqual(self.draft()["state"], "uncertain")
        self.assertEqual(self.steps.count("save"), 1)
        self.assertNotIn("finish", self.steps)

    def test_no_generate_permission_or_expired_lease(self):
        (self.root / "offline-scenario").write_text("no grant")
        self.assertEqual(self.draft()["state"], "rejected")
        (self.root / "lease").write_text("{}")
        self.assertEqual(self.draft()["state"], "rejected")
        self.assertFalse(self.upstream.draft.writes)

    def test_revoke_before_save(self):
        def revoke(step):
            if step == "save":
                (self.root / "allowed").write_text("x")
        self.site.authorize = revoke
        reply = self.draft()
        self.assertEqual((reply["state"], reply["pp"]), ("uncertain", "PP9900001"))
        self.assertEqual(self.upstream.draft.writes, [6086198])

    def test_generation_origin_and_switch(self):
        with patch.dict(os.environ, TOOL_PLAN_DRAFTS="0"):
            self.assertEqual(self.draft()["state"], "rejected")
        with patch.object(edge_guard, "PIN", "0"*64):
            self.assertEqual(self.draft()["state"], "rejected")
        with patch.dict(self.remote.active, {self.actor: str(uuid4())}):
            self.assertEqual(self.draft()["state"], "rejected")
        self.assertFalse(self.upstream.draft.writes)

    def test_no_caller_selected_action_or_form(self):
        for extra in [{"path": "/kaijin/"}, {"formId": "6087488"}, {"url": "http://example.invalid"}]:
            with self.assertRaises(ValueError):
                self.remote.plan_draft(self.actor, self.key, self.request, {**example(), **extra})
        self.assertFalse(self.steps)


def worker():
    """Used by the TypeScript relay test. Only the fixture supplies a session."""
    case = DraftTests()
    try:
        case.setUp()
        case.site.authorize = edge_personal.permit
        plan = dict(example(), domestic=False, purposes=["退税候选", "内销"])
        plan["scope"][-1].update(ticket=2, declaration="样衣", item="", bgQty="0", declared="0")
        for row in case.upstream.draft.payable + case.upstream.draft.details:
            if row["DocumentID"] == 43:
                row.update(InvoiceNo="样衣", itemno=None, bgNum="", BGAmount=None)
        print(json.dumps(dict(action="plan-draft", actor=case.actor, generation=case.key,
                              requestId=case.request, plan=plan)), flush=True)
        with patch.object(os, "getuid", return_value=10002), patch.object(
                edge_personal, "Intranet", return_value=case.site):
            edge_personal.main()
    finally:
        case.doCleanups()


if __name__ == "__main__":
    if sys.argv[1:] == ["--worker"]:
        worker()
    else:
        main()
