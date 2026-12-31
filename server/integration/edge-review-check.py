"""Synthetic electronic invoice, pinned PP engine and private last hop. No network."""
import json
import os
from pathlib import Path
from runpy import run_path
import sys
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch

# Installs the existing network-denial audit hook before importing the engine.
fixture = run_path(str(Path(__file__).with_name("edge-plan-check.py")))
from ainuoke_bridge import edge_guard, edge_personal, edge_review


class ReviewTests(TestCase):
    def setUp(self):
        f = self.f = fixture["DraftTests"]()
        self.addCleanup(f.doCleanups)
        f.setUp()
        from flask import Flask
        from test_draft_action import ACTOR
        import review_remote
        self.enterContext(Flask("review").test_request_context("/api/review/draft", method="POST"))
        self.enterContext(patch.dict(os.environ, TOOL_EDGE_REVIEW_DRAFTS="1",
                                     WEAVEOPS_EDGE_REVIEW_DRAFTS="1", WEAVEOPS_PLAN_DRAFTS="0"))
        self.enterContext(patch.object(edge_guard, "REVIEW_GRANT", f.root / "allowed"))
        self.enterContext(patch.object(edge_review, "CLAIMS", f.root / "review-claims"))
        self.desk = SimpleNamespace(actor=f.actor, generation=f.key, sessions=f.remote)
        self.progress = []
        self.engine = f.upstream.draft
        rows = [review_remote._line(raw) for raw in self.engine.payable]
        self.plan = dict(supplier="Vendor", numbers=["11111111"], domestic=True,
                         expected="27.00", operator=review_remote.operator_key(ACTOR), selected={
                             row["id"]: dict(row=row, adjustment="-1.00", pay="19.00" if row["id"] == "43" else "4.00")
                             for row in reversed(rows)
                         })

    def submit(self, fault=""):
        if fault:
            (self.f.root / "offline-scenario").write_text(fault)
        return edge_review.submit(self.desk, self.f.key, self.plan, self.progress.append)

    def test_managed_permission_must_still_be_valid_before_dispatch(self):
        with patch.dict(os.environ, TOOL_GRANT_SOCKET="private"), \
                patch("ainuoke_bridge.tool_grants.permitted", return_value=False) as permission, \
                patch.object(self.desk.sessions, "tool_write") as send:
            self.assertEqual(self.submit()["state"], "blocked")
            permission.assert_called_once_with(self.desk.actor, "review", None)
            send.assert_not_called()
        self.assertFalse(self.progress)

    def test_verified_ordinary_save_and_readback(self):
        import invoice
        result = self.submit()
        self.assertEqual(result["state"], "verified", (result, self.f.steps))
        self.assertEqual(self.progress, ["PP9900001"])
        self.assertEqual(result["pp"], self.progress[0])
        self.assertEqual(result["header"], "27.00")
        self.assertEqual(result["rows"], 3)
        self.assertEqual(self.engine.load_count, 2)
        self.assertEqual([s for s in self.f.steps if s != "read"], ["generate", "save", "finish"])
        self.assertEqual(len(list(edge_review.CLAIMS.iterdir())), 1)
        self.assertEqual(self.engine.writes, [6086198, invoice.SAVE, 6086414])

    def command(self):
        return dict(actor=self.f.actor, generation=self.f.key, action="review-draft",
                    requestId=self.f.request, payload=edge_review._payload(self.plan))

    def test_duplicate_request_id_is_not_dispatched_twice(self):
        msg = self.command()
        self.assertEqual(self.f.site.handle(msg, 180)["state"], "verified")
        self.assertEqual(self.f.site.handle(msg, 180)["state"], "uncertain")
        self.assertEqual(self.f.steps.count("generate"), 1)

    def test_real_invoice_and_permission_preflight(self):
        for fault in ("existing VAT", "no grant", "absent payable", "already claimed", "changed payable"):
            with self.subTest(fault=fault):
                self.assertEqual(self.submit(fault)["state"], "blocked")
        self.assertFalse(self.engine.writes)
        self.assertFalse(self.progress)
        self.assertFalse(edge_review.CLAIMS.exists())
        (self.f.root / "offline-scenario").unlink()
        self.assertEqual(self.submit()["state"], "verified")

    def test_head_difference_is_not_a_verified_receipt(self):
        result = self.submit("wrong total")
        self.assertEqual(result["state"], "uncertain")
        self.assertEqual(result["pp"], "PP9900001")
        self.assertEqual(self.f.steps.count("save"), 1)
        self.assertEqual(self.engine.load_count, 2)

    def test_session_replaced_after_generation_cannot_save(self):
        def replace(step):
            if step == "save":
                owner = self.f.site.sessions.owners[self.f.actor]
                owner.accept(type(owner.session)(jwt_token=owner.session.jwt_token, session_id="other"))
        self.f.site.authorize = replace
        self.assertEqual(self.submit()["state"], "uncertain")
        self.assertEqual(self.engine.writes, [6086198])
        self.assertEqual(self.progress, ["PP9900001"])

    def test_no_fallback_to_other_write_permissions(self):
        with patch.dict(os.environ, TOOL_EDGE_REVIEW_DRAFTS="0", TOOL_PLAN_DRAFTS="1", TOOL_EDGE_UPLOADS="1"):
            self.assertEqual(self.submit()["state"], "blocked")
        with patch.dict(os.environ, WEAVEOPS_EDGE_REVIEW_DRAFTS="0", WEAVEOPS_PLAN_DRAFTS="1"):
            with self.assertRaises(ValueError):
                self.f.site.handle(self.command(), 180)
        self.assertFalse(self.engine.writes)
        self.assertFalse(self.f.steps)

    def test_operator_and_amount_changed(self):
        with patch.dict(self.plan, operator="0" * 64):
            self.assertEqual(self.submit()["state"], "blocked")
        with patch.dict(self.plan["selected"]["41"]["row"], base="200.00"):
            self.assertEqual(self.submit()["state"], "blocked")
        with patch.dict(self.plan["selected"]["41"], adjustment="-2.00"):
            self.assertEqual(self.submit()["state"], "blocked")
        self.assertFalse(self.engine.writes)

    def test_no_raw_command_or_form(self):
        for extra in ({"url": "http://example.invalid"}, {"dataList": []}, {"actor": self.f.actor},
                      {"purposes": ["内销"]}, {"numbers": ["11111111"] * 2}):
            with self.assertRaises(ValueError):
                edge_review._validate({**edge_review._payload(self.plan), **extra})
        payload = edge_review._payload(self.plan)
        payload["scope"][0]["formId"] = 6087488
        with self.assertRaises(ValueError):
            edge_review._validate(payload)
        self.assertFalse(self.engine.writes)

    def test_lost_generation_does_not_retry(self):
        self.assertEqual(self.submit("generation timeout")["state"], "uncertain")
        self.assertEqual(self.engine.writes, [6086198])
        self.assertEqual(self.progress, ["PP9900001"])

    def test_unverified_save_retains_generated_number(self):
        result = self.submit("lost response")
        self.assertEqual(result["state"], "uncertain")
        self.assertEqual(self.progress, ["PP9900001"])
        self.assertEqual(self.f.steps.count("save"), 1)
        self.assertNotIn("finish", self.f.steps)

    def test_revoke_after_generation(self):
        def revoke(step):
            if step == "save":
                (self.f.root / "allowed").write_text("revoked")
        self.f.site.authorize = revoke
        self.assertEqual(self.submit()["state"], "uncertain")
        self.assertEqual(self.engine.writes, [6086198])
        self.assertEqual(self.progress, ["PP9900001"])

    def test_independent_location_required(self):
        forged = dict(state="verified", pp="PP9900001", header="27.00", expected="27.00",
                      status="草拟", payment="电汇", rows=3)
        with patch.object(self.f.remote, "tool_write", return_value=forged):
            self.assertEqual(self.submit()["state"], "uncertain")
            self.assertFalse(self.progress)
            forged["located"] = "PP9900002"
            self.assertEqual(self.submit()["state"], "uncertain")
            self.assertEqual(self.progress, ["PP9900002"])
        self.assertFalse(self.engine.writes)


def worker():
    case = ReviewTests()
    try:
        case.setUp()
        case.f.site.authorize = edge_personal.permit
        print(json.dumps(case.command()), flush=True)
        with patch.object(os, "getuid", return_value=10002), patch.object(
                edge_personal, "Intranet", return_value=case.f.site):
            edge_personal.main()
    finally:
        case.doCleanups()


if __name__ == "__main__":
    if sys.argv[1:] == ["--worker"]:
        worker()
    else:
        main()
