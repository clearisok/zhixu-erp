import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock

from ainuoke_bridge import edge_guard as guard
from ainuoke_bridge.server_source import validate_input, APPROVED_HTTP_ORIGIN, APPROVED_HTTP_POLICY
from ainuoke_bridge.ainuoke_client import AinuokeClient


class EdgeGuardTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.base = "http://example.invalid"
        self.lease = self.folder / "lease"
        for context in [mock.patch.dict(os.environ, {guard.ROLE: "public", "WEAVEOPS_EDGE_GRANT": "e"*64}),
                        mock.patch.object(guard, "AUDIT", self.folder),
                        mock.patch.object(guard, "LEASE", self.lease), mock.patch.object(guard, "BUDGET", self.folder),
                        mock.patch.object(guard, "PIN", hashlib.sha256(self.base.encode()).hexdigest()),
                        mock.patch.object(guard, "origin", return_value=self.base),
                        mock.patch.object(guard.time, "time_ns", return_value=100_000_000_000)]:
            context.start()
            self.addCleanup(context.stop)
        self.issue()

    def issue(self, role="public", until=180000, issued=95000):
        os.environ[guard.ROLE] = role
        self.lease.write_text(json.dumps(dict(grant="e"*64, publicUser=guard.account("pub"),
                                              role=role, issued=issued, until=until)))

    def test_exact_origin_policy(self):
        data = dict(baseUrl=self.base, transportPolicy=guard.POLICY, mode="catalog-discovery",
                    username="pub", password="example", contracts=[])
        validate_input(data)
        for delta in [dict(baseUrl=self.base+"/"), dict(mode="probe"), dict(transportPolicy=APPROVED_HTTP_POLICY),
                      dict(baseUrl=APPROVED_HTTP_ORIGIN, transportPolicy=APPROVED_HTTP_POLICY)]:
            with self.assertRaises(ValueError):
                validate_input({**data, **delta})
        del os.environ[guard.ROLE]
        with self.assertRaises(ValueError):
            validate_input(data)

    @mock.patch.dict(os.environ, {"WEAVEOPS_NEXT_DOMESTIC_ISSUES": "0"})
    def test_domestic_issues_need_public_role_opt_in_and_exact_query(self):
        from ainuoke_bridge.contracts import build_report_request
        from ainuoke_bridge.next_issues import definition, filters, DOMESTIC
        request = self.base + AinuokeClient.REPORT_PATH
        for report in ("6086913", "6086356"):
            self.issue()
            body = build_report_request(definition(report), page=1, page_size=750,
                                        query_context={"insideOrderNo": "TEST"})
            os.environ["WEAVEOPS_NEXT_DOMESTIC_ISSUES"] = "0"
            with self.assertRaisesRegex(ValueError, "edge_operation"):
                guard.check(request, "POST", body, 12)
            os.environ["WEAVEOPS_NEXT_DOMESTIC_ISSUES"] = "1"
            self.assertEqual(guard.check(request, "POST", body, 12), 12)
            self.assertEqual(guard.check(request, "POST", filters(body, "", "2026-01-02"), 12), 12)
            if report == "6086913":
                self.assertEqual(guard.check(request, "POST", filters(body, DOMESTIC, ""), 12), 12)
            for invalid in (filters(body, "unknown", ""), dict(body, extra=True), {"reportId": int(report)}):
                with self.assertRaisesRegex(ValueError, "edge_operation"):
                    guard.check(request, "POST", invalid, 12)
            self.issue("verify")
            with self.assertRaisesRegex(ValueError, "edge_operation"):
                guard.check(request, "POST", body, 12)

    def test_lease_endpoint_and_separation(self):
        login = self.base + AinuokeClient.LOGIN_PATH
        request = self.base + AinuokeClient.REPORT_PATH
        args = dict(userName="PUB", isCoverLogin="false")
        self.assertEqual(guard.check(login, "GET", args, 12), 12)
        self.assertEqual(guard.check(request, "POST", {"reportId":6086103}, 42), 42)
        for url, method, body in [(login, "POST", args), (login+"?x", "GET", args),
                                  (login,"GET",{**args,"isCoverLogin":"true"}),
                                  (request,"POST",{"reportId":"other"}), (login,"GET",{**args,"userName":"other"})]:
            with self.assertRaises(ValueError):
                guard.check(url, method, body, 12)
        self.issue("personal")
        self.assertEqual(guard.check(login, "GET", args, 12), 12)
        self.assertEqual(guard.check(login,"GET",{**args,"userName":"other"},12),12)
        self.assertEqual((self.folder / "0.attempts").read_text().splitlines(), [
            "100000 public login", "100000 public directory",
            "100000 personal login", "100000 personal login"])
        for params in [dict(until=99000),dict(issued=69999),dict(until=200000)]:
            self.issue(**params)
            with self.assertRaises(ValueError):
                guard.check(login,"GET",args,12)

    def test_personal_username_overlap_does_not_relax_login_guards(self):
        login = self.base + AinuokeClient.LOGIN_PATH
        args = dict(userName="ＰＵＢ", isCoverLogin="false")
        self.issue("personal")
        self.assertEqual(guard.check(login, "GET", args, 12), 12)
        for delta in [dict(isCoverLogin="true"), dict(userName=""), dict(userName=1)]:
            with self.subTest(delta=delta), self.assertRaises(ValueError):
                guard.check(login, "GET", {**args, **delta}, 12)
        for role in ["public", "cost", "verify", "verify-cost"]:
            self.issue(role)
            with self.subTest(role=role), self.assertRaisesRegex(ValueError, "edge_login"):
                guard.check(login, "GET", {**args, "userName": "other"}, 12)
        self.issue("personal", until=99000)
        with self.assertRaisesRegex(ValueError, "edge_lease"):
            guard.check(login, "GET", args, 12)
        self.issue("personal")
        lease = json.loads(self.lease.read_text())
        del lease["publicUser"]
        self.lease.write_text(json.dumps(lease))
        with self.assertRaisesRegex(ValueError, "edge_lease"):
            guard.check(login, "GET", args, 12)
        self.assertEqual((self.folder / "0.attempts").read_text(), "100000 personal login\n")

    def test_persistent_probe_budget(self):
        self.issue("verify")
        (self.folder/"start").write_text("91000")
        for key, count in [("login",2),("directory",56),("detail",8),("cost",8)]:
            for _ in range(count):
                guard.charge(self.folder,key,100000)
            with self.assertRaisesRegex(ValueError,"budget"):
                guard.charge(self.folder,key,100000)
        with self.assertRaisesRegex(ValueError,"expired"):
            guard.charge(self.folder,"login",991000)
