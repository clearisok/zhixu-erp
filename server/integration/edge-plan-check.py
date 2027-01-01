"""Run the actual pinned PP engine through the private relay and last hop offline."""
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from decimal import Decimal
from unittest import TestCase, main
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4


def offline(event, args):
    if event in ("socket.connect", "socket.getaddrinfo"):
        raise AssertionError("network disabled")


sys.addaudithook(offline)
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools" / "ainuoke-bridge"))
from ainuoke_bridge import edge_guard, edge_personal, edge_plan, edge_sessions, server_source
from ainuoke_bridge.ainuoke_client import AinuokeClient
from toolbox_offline_erp import OfflineERP


def example():
    rows = [dict(id=str(i), ticket=1, contract="F0000011", declaration="A1",
                 item="2" if i == 43 else "1", name="Fabric", unit="kg",
                 qty=str(n), bgQty=str(n), declared="25", base=f"{n*5}.00",
                 adjustment="-1.00", pay=f"{n*5-1}.00") for i, n in [(41, 1), (42, 1), (43, 4)]]
    return dict(count=3, version=0, reason="", expected="27.00", domestic=True, supplier="Vendor",
                ids=[r["id"] for r in rows], scope=rows)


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
        self.enterContext(patch.object(server_source, "build_opener", return_value=self))
        edge_plan._engine()
        from flask import Flask
        self.enterContext(Flask("offline").test_request_context("/api/plan-draft", method="POST"))
        self.upstream = OfflineERP()
        self.upstream.start(plan_only=True)
        self.steps = []
        self.logins = []
        self.login_reply = {"data": {"isOk": True, "sessionId": "test-session", "jwtToken": "test-sample-one"}}
        self.site = edge_personal.Intranet(authorize=self.steps.append)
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
        if target.path == AinuokeClient.LOGIN_PATH:
            # Exercise LoginTransport and the same last-hop guard as production.
            params = parse_qs(target.query)
            self.assertEqual(req.get_method(), "GET")
            self.assertEqual(params["isCoverLogin"], ["false"])
            self.assertEqual(params["password"], ["fake-pass"])
            self.logins.append(params["userName"][0])
            reply = self.login_reply
        else:
            self.assertEqual(req.get_header("Authorization"), "test-sample-one")
            reply = self.upstream.exchange(req.get_method(), target.path, req.headers, data=req.data)
        packet = BytesIO(json.dumps(reply).encode())
        packet.status = 200
        return packet

    def draft(self):
        return self.remote.plan_draft(self.actor, self.key, self.request, example())

    def test_independent_draft_reuses_payable_reads_without_existing_pp(self):
        from ainuoke_bridge.edge_reads import build

        # Other draft commands validate their own payload and reuse the PP transport.
        class SeparateDraft(edge_plan.Draft):
            def __init__(self):
                self.plan = {"supplier": "Vendor"}

        draft = SeparateDraft()
        query = dict(report=6086934, field="SupplierName", terms=["Vendor"], page=1)
        request = build("report", query)
        self.assertEqual(draft._command(*request), ("read", request[2]))
        with self.assertRaises(ValueError):
            draft._command(*build("report", dict(query, terms=["Another"])))
        self.assertFalse(self.upstream.draft.writes)

    def test_personal_login_and_draft_with_collector_username(self):
        self.key = str(uuid4())
        self.assertEqual(self.remote.dispatch(dict(actor=self.actor, action="login", username="ＰＵＢ",
                                                   password="fake-pass", generation=self.key)), "connected")
        self.assertEqual(self.logins, ["Example", "ＰＵＢ"])
        self.assertEqual(self.draft()["state"], "draft")
        self.assertEqual(self.draft()["state"], "uncertain")
        self.assertEqual([s for s in self.steps if s != "read"], ["generate", "save", "finish"])
        self.assertEqual(len(self.logins), 2)

    def test_same_username_seat_refusal_never_borrows_a_session(self):
        self.login_reply = {"data": {"isOk": False, "message": "席位已满"}}
        self.key = str(uuid4())
        self.assertEqual(self.remote.dispatch(dict(actor=self.actor, action="login", username="pub",
                                                   password="fake-pass", generation=self.key)), "seats")
        self.assertEqual(self.remote.dispatch(dict(actor=self.actor, action="view")), "idle")
        self.assertEqual(self.draft()["state"], "rejected")
        self.assertEqual(self.logins, ["Example", "pub"])
        self.assertFalse(self.upstream.draft.writes)

    def test_replaced_personal_session_cannot_save(self):
        def replace(step):
            self.steps.append(step)
            if step == "save":
                owner = self.site.sessions.owners[self.actor]
                owner.accept(type(owner.session)(jwt_token=owner.session.jwt_token, session_id="replacement"))
        self.site.authorize = replace
        self.assertEqual(self.draft()["state"], "uncertain")
        self.assertIn("save", self.steps)
        self.assertEqual(self.upstream.draft.writes, [6086198])
        self.assertNotIn("finish", self.steps)

    def test_filtered_payable_with_claim_still_rejected(self):
        (self.root / "offline-scenario").write_text("filtered claimed")
        self.assertEqual(self.draft()["state"], "rejected")
        self.assertFalse(self.upstream.draft.writes)
        self.assertNotIn("generate", self.steps)

    def test_only_one_draft_and_replay_refused(self):
        (self.root / "offline-scenario").write_text("filtered statuses")
        self.assertEqual(self.draft()["state"], "draft")
        self.assertEqual(self.draft()["state"], "uncertain")
        self.assertEqual([v for v in self.steps if v != "read"], ["generate", "save", "finish"])
        self.assertEqual(self.upstream.draft.load_count, 2)
        self.assertEqual(len(list((self.root / "claims").iterdir())), 1)

    def test_first_save_with_rounded_declarations_and_reordered_lines(self):
        """Synthetic 67-row PP. Only the generated form uses two-place declarations."""
        import confirmation
        import invoice
        from test_draft_action import receipt

        up = self.upstream.draft
        up.main.update(Remark="", PaymentType=None)
        up.head.update(up.main)
        source, detail = up.payable[0], up.details[-1]
        up.payable, up.details = [], []
        plan = example()
        scope = []
        for i in range(67):
            doc = 101 + i
            ticket = 1 + i // 10
            number = f"SYN-{ticket}"
            change = Decimal("-0.03" if ticket % 2 else "0.02")
            declared, form_amount = ("10.01", "10.01")
            if i < 63:
                declared, form_amount = ("10.004999", "10.00") if i % 2 else ("10.005000", "10.01")
            up.payable.append(dict(source, id=doc, DocumentID=doc, InvoiceNo=number, BGAmount=declared))
            up.details.insert(0, dict(detail, id=1001+i, DocumentID=doc, InvoiceNo=number,
                                      BGAmount=form_amount))
            scope.append(dict(plan["scope"][0], id=str(doc), declaration=number, ticket=ticket,
                              declared=declared, adjustment=str(change), pay=str(5 + change)))
        total = sum(Decimal(line["pay"]) for line in scope)
        plan.update(scope=scope, ids=[line["id"] for line in scope], count=len(scope),
                    expected=str(total), domestic=False)
        # The installed three-line fixture hard-codes its three IDs at generation.
        # Adapt only that synthetic ERP response, keeping the actual save and readback.
        original = up.exchange

        def respond(method, path, headers, **kwargs):
            if path == confirmation.PATH:
                action = json.loads(kwargs["data"])["sqlCdtnList"][0]
                if action["targetId"] == 6086198:
                    self.assertEqual(action["urlParmList"][0]["value"], ",".join(plan["ids"]))
                    self.assertFalse(up.created)
                    up.created = True
                    up.writes.append(6086198)
                    return receipt({"id": 0, "newId": 77, "TTableID": 6087488})
            return original(method, path, headers, **kwargs)

        with patch.object(up, "exchange", respond):
            result = self.remote.plan_draft(self.actor, self.key, self.request, plan)
            self.assertEqual((result["state"], result["pp"]), ("draft", "PP9900001"), result)
            self.assertEqual(self.remote.plan_draft(self.actor, self.key, self.request, plan)["state"],
                             "uncertain")
        self.assertEqual(up.writes, [6086198, invoice.SAVE, 6086414])
        self.assertEqual(self.steps[-4:], ["save", "finish", "read", "read"])
        self.assertEqual(up.load_count, 2)
        self.assertEqual((up.main["Status"], up.main["PaymentType"]), ("草拟", "电汇"))
        self.assertEqual(Decimal(str(up.main["TotalMoney"])), total)
        for row, line in zip(reversed(up.details), scope, strict=True):
            self.assertEqual(str(row["DocumentID"]), line["id"])
            self.assertEqual(Decimal(str(row["tzamount"])), Decimal(line["adjustment"]))
            for key in ("PayAmount", "GoodsAmount", "kpamount"):
                self.assertEqual(Decimal(str(row[key])), Decimal(line["pay"]))

    def test_readback_rejects_shifted_allocations_despite_same_total(self):
        def on_step(step):
            self.steps.append(step)
            if self.steps[-2:] == ["finish", "read"]:
                for row in self.upstream.draft.details:
                    if row["DocumentID"] in (41, 42):
                        change = "-0.99" if row["DocumentID"] == 41 else "-1.01"
                        amount = str(5 + Decimal(change))
                        row.update(tzamount=change, PayAmount=amount, GoodsAmount=amount, kpamount=amount)

        self.site.authorize = on_step
        result = self.draft()
        self.assertEqual((result["state"], result["pp"]), ("uncertain", "PP9900001"))
        self.assertEqual(self.upstream.draft.load_count, 2)
        self.assertEqual(self.steps[-4:], ["save", "finish", "read", "read"])
        self.assertEqual(self.draft()["state"], "uncertain")
        self.assertEqual(self.steps.count("save"), 1)

    def test_lost_save_never_reissued(self):
        (self.root / "offline-scenario").write_text("lost response")
        reply = self.draft()
        self.assertEqual((reply["state"], reply["pp"]), ("uncertain", "PP9900001"))
        self.assertEqual(self.draft()["state"], "uncertain")
        self.assertEqual(self.steps.count("save"), 1)
        self.assertNotIn("finish", self.steps)

    def test_readback_uses_existing_read_channel_no_write_permit(self):
        from ainuoke_bridge.plan_readback import readback
        import erp
        from flask import Flask

        (self.root / "offline-scenario").write_text("")
        self.upstream.draft.created = True
        def exchange(*args, **kwargs):
            return self.remote.exchange(self.actor, self.key, *args, **kwargs)

        with Flask("readback").test_request_context("/api/plan-readback", method="POST",
                                                    headers={"X-Plan-Readback": "1"}), patch.object(erp, "_exchange", exchange):
            result = readback({"token": self.key}, example(), "PP9900001")
        self.assertEqual((result["rows"], result["linked"], result["header"]), (3, 3, None))
        self.assertEqual(self.steps, [])
        self.assertFalse(self.upstream.draft.writes)
        self.assertFalse(edge_plan.CLAIMS.exists())
        self.assertEqual(self.logins, ["Example"])

    def manual(self, adjusted=False):
        from ainuoke_bridge.plan_existing import _stamp
        up = self.upstream.draft
        up.created = True
        if adjusted:
            for row in up.details:
                row.update(tzamount="-1.00", PayAmount="4.00" if row["DocumentID"] != 43 else "19.00")
                row.update(GoodsAmount=row["PayAmount"], kpamount=row["PayAmount"], UnPaidAmount=row["PayAmount"])
            up.main.update(PaymentType="电汇", TotalMoney="27.00")
            up.head.update(up.main)
        plan = example()
        # Use the ERP decoder just as the private reader does.
        import erp
        stamp = _stamp(erp.loads(json.dumps(up.main, default=str)), erp.loads(json.dumps({"rows": up.details}, default=str))["rows"])
        plan["existing"] = dict(pp=up.main["BillNo"], stamp=stamp)
        return plan

    def test_manual_only_save_once(self):
        import invoice
        plan = self.manual()
        old = self.upstream.draft.main["Remark"]
        self.upstream.draft.details.reverse()
        submit = lambda: self.remote.plan_draft(self.actor, self.key, self.request, plan)
        result = submit()
        self.assertEqual(result["state"], "draft", result)
        self.assertEqual(self.upstream.draft.main["Remark"], old)
        self.assertEqual(submit()["state"], "uncertain")
        self.assertEqual(self.upstream.draft.writes, [invoice.SAVE, 6086414])
        self.assertEqual([s for s in self.steps if s != "read"], ["save", "finish"])
        self.assertEqual(self.steps[-2:], ["read", "read"])

    def test_manual_balanced_no_write(self):
        result = self.remote.plan_draft(self.actor, self.key, self.request, self.manual(True))
        self.assertEqual(result["state"], "draft", result)
        self.assertEqual(set(self.steps), {"read"})
        self.assertFalse(self.upstream.draft.writes)

    def test_manual_replaces_existing_adjustment_once(self):
        import invoice
        plan = self.manual(True)
        plan["scope"][2].update(adjustment="0.00", pay="20.00")
        plan["expected"] = "28.00"
        result = self.remote.plan_draft(self.actor, self.key, self.request, plan)
        self.assertEqual(result["state"], "draft", result)
        self.assertEqual(self.upstream.draft.writes, [invoice.SAVE, 6086414])
        self.assertEqual(self.upstream.draft.main["TotalMoney"], 28)
        self.assertEqual(sum(Decimal(str(row["tzamount"])) for row in self.upstream.draft.details), -2)

    def test_manual_untrusted_source_stops_before_save(self):
        plan = self.manual()
        for changes in ({"DocumentID": 99}, {"fpNo": "VAT"}, {"AdditionalPrice": 1},
                        {"SourceID": 999}, {"MainID": 15}, {"PayAmount": 19}):
            with patch.dict(self.upstream.draft.details[0], changes):
                result = self.remote.plan_draft(self.actor, self.key, str(uuid4()), plan)
                self.assertEqual(result["state"], "rejected")
        self.assertEqual(self.upstream.draft.writes, [])

    def test_manual_lost_save(self):
        import invoice
        plan = self.manual()
        (self.root / "offline-scenario").write_text("lost response")
        result = self.remote.plan_draft(self.actor, self.key, self.request, plan)
        self.assertEqual((result["state"], result["pp"]), ("uncertain", "PP9900001"), result)
        self.assertEqual(self.steps[-2:], ["read", "read"])
        self.assertEqual(self.upstream.draft.writes, [invoice.SAVE])

    def test_manual_stale_or_mismatched_refused(self):
        for k, v in [("creatorId", 13), ("Status", "已提交"), ("wfIsStart", 1),
                     ("Remark", "changed"), ("PaymentType", "支票")]:
            plan = self.manual()
            with patch.dict(self.upstream.draft.main, {k: v}):
                result = self.remote.plan_draft(self.actor, self.key, str(uuid4()), plan)
                self.assertEqual(result["state"], "rejected", result)
        plan["existing"]["pp"] = "PP9900002"
        self.assertEqual(self.remote.plan_draft(self.actor, self.key, self.request, plan)["state"], "rejected")
        self.assertFalse(self.upstream.draft.writes)
        self.assertNotIn("generate", self.steps)
        self.assertNotIn("save", self.steps)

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
