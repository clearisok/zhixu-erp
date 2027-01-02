import base64
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from ainuoke_bridge.edge_personal import Intranet, Expired
from ainuoke_bridge.edge_sessions import RemoteSessions
from ainuoke_bridge.edge_reads import build, describe
from ainuoke_bridge.personal_session import PersonalSessions


class Offline:
    def __init__(self):
        self.logins = 0

    def request(self, **kwargs):
        self.logins += 1
        assert kwargs["body"]["isCoverLogin"] == "false"
        return {"data": {"isOk": True, "sessionId": "dummy-session", "jwtToken": "dummy-token"}}


class PersonalTests(unittest.TestCase):
    def setUp(self):
        transport = self.transport = Offline()
        self.reader = lambda owner, op, args, seconds: {"body": base64.b64encode(b'{"price":1.002}').decode()}
        self.site = Intranet(PersonalSessions(transport=lambda: transport), self.reader)
        self.remote = RemoteSessions()
        def call(msg, timeout):
            response = self.site.handle(msg, timeout)
            self.assertNotIn("dummy-token", json.dumps(response))
            self.assertNotIn("dummy-session", json.dumps(response))
            self.assertNotIn("dummy-password", json.dumps(response))
            return response
        rpc = patch("ainuoke_bridge.edge_sessions.call", side_effect=call)
        rpc.start()
        self.addCleanup(rpc.stop)
        self.a, self.b = str(uuid4()), str(uuid4())

    def login(self, who, name):
        key = str(uuid4())
        status = self.remote.dispatch(dict(actor=who, generation=key, username=name,
                                           password="dummy-password", action="login"))
        return status, key

    def test_physical_sessions_isolated_and_revoked(self):
        result, key = self.login(self.a, "Alpha")
        self.assertEqual(result, "connected")
        self.assertEqual(self.login(self.b, "ａlpha")[0], "rejected")
        self.assertEqual(self.login(self.b, "Beta")[0], "connected")
        self.assertEqual(self.transport.logins, 2)
        self.assertEqual(self.site.handle(dict(actor=self.b, generation=key, action="view"), 2)["status"], "idle")
        self.assertEqual(self.remote.dispatch(dict(actor=self.a, action="view")), "connected")
        self.remote.drop(self.a)
        self.assertNotIn(self.a, self.site.sessions.owners)
        self.site.purge([])
        self.assertNotIn(self.b, self.site.sessions.owners)
        self.assertEqual(self.remote.dispatch(dict(actor=self.b, action="view")), "idle")

    def test_idle_time_alone_does_not_drop_or_renew_a_session(self):
        with patch("ainuoke_bridge.edge_personal.time.monotonic", return_value=0) as clock:
            status, key = self.login(self.a, "Alpha")
            self.assertEqual(status, "connected")
            owner = self.site.sessions.owners[self.a]
            for elapsed in (3599, 3600, 8 * 3600):
                clock.return_value = elapsed
                self.site.purge([key])
                self.assertIs(self.site.sessions.owners.get(self.a), owner)
            self.assertEqual(self.remote.dispatch(dict(actor=self.a, action="view")), "connected")
            self.assertEqual(self.transport.logins, 1)

    def test_real_expiry_still_drops_the_session_without_relogin(self):
        self.site.sessions.clock = lambda: 100
        status, key = self.login(self.a, "Alpha")
        self.assertEqual(status, "connected")
        owner = self.site.sessions.owners[self.a]
        owner.expires = 100
        self.site.purge([key])
        self.assertTrue(owner.stopped)
        self.assertNotIn(self.a, self.site.bindings)
        self.assertEqual(self.remote.dispatch(dict(actor=self.a, action="view")), "idle")
        self.assertEqual(self.transport.logins, 1)

    def test_only_a_confirmed_local_busy_response_can_defer_login(self):
        for response, expected in (({"error": "login_busy"}, "busy"),
                                   ({"status": "busy"}, "unavailable"),
                                   ({"error": "unavailable"}, "unavailable")):
            with patch("ainuoke_bridge.edge_sessions.call", return_value=response) as rpc:
                self.assertEqual(self.login(self.a, "Alpha")[0], expected)
                self.assertEqual(rpc.call_count, 1)
                self.assertNotIn(self.a, self.remote.active)

    def test_unconfirmed_view_never_drops_or_replaces_the_owner(self):
        status, key = self.login(self.a, "Alpha")
        self.assertEqual(status, "connected")
        view = dict(actor=self.a, action="view")
        for reply in ({"error": "unavailable"}, {}, {"status": "idle"}, {"error": "expired"}):
            with patch("ainuoke_bridge.edge_sessions.call", return_value=reply) as rpc:
                self.assertEqual(self.remote.dispatch(view), "unavailable")
                self.assertEqual(self.remote.active[self.a], key)
                self.assertEqual(rpc.call_count, 1)
        self.assertEqual(self.remote.dispatch(view), "connected")
        self.assertEqual(self.transport.logins, 1)

    def test_response_cannot_reach_replacement_login(self):
        class Stopped(Exception):
            pass
        class ExpiredSession(Stopped):
            pass
        erp = SimpleNamespace(Expired=ExpiredSession, Stop=Stopped, loads=json.loads)
        with patch.dict("sys.modules", erp=erp):
            _, key = self.login(self.a, "Alpha")
            method, path, params = build("profile", {})
            def read():
                return self.remote.exchange(self.a, key, method, path, {"Token": key, "Authorization": key}, params=params)
            self.assertEqual(read(), {"price": 1.002})
            def switch(*args):
                self.login(self.a, "Beta")
                return self.reader(*args)
            self.site.reader = switch
            with self.assertRaises(ExpiredSession):
                read()
            with self.assertRaises(Stopped):
                read()
            def expired(*_):
                raise Expired()
            self.site.reader = expired
            key = self.remote.active[self.a]
            with self.assertRaises(ExpiredSession):
                read()
            self.assertFalse(self.site.bindings)

    def test_canonical_read_templates_only(self):
        cases = [("profile", {}), ("department", {"deptId": "1"}),
                 ("attachments", {"form": "6087102", "id": "1"}),
                 ("form", {"form": "6087488", "id": 1}), ("form", {"form": "6087824", "id": 2})]
        for report, field, terms in [(6086029, "BillNo", ["M1"]), (6086023, "BillNo", ["F1"]),
                                     (6086970, "SupplierName", ["SYN"]), (6086970, "fpno", ["12345678", "99887766"]),
                                     (6086934, "SupplierName", ["SYN"]), (6086359, "SupplierShortName", ["SYN"]),
                                     (6086359, "BillNo", ["PP1234567"]), (6086970, "BillNo", ["PP1234567"])]:
            cases.append(("report", dict(report=report, field=field, terms=terms, page=1)))
        for op, args in cases:
            method, path, body = build(op, args)
            self.assertEqual(describe(method, path, body), (op, args))
            for mutation in ("save", "fileUpload", "submit", "getReportsDatas"):
                with self.assertRaises(ValueError):
                    describe("POST", "/kaijin/" + mutation, body)
            with self.assertRaises(ValueError):
                describe(method, path, {**body, "url": "invalid"})
            with self.assertRaises(ValueError):
                build(op, {**args, "command": "invalid"})
        with self.assertRaises(ValueError):
            build("report", dict(report=6086359, field="BillNo", terms=["%"], page=1))
        with self.assertRaises(ValueError):
            build("form", dict(form="6087488", id=True))
        with self.assertRaises(ValueError):
            build("upload", {})
