"""Synthetic, network-free tests of the deferred 6087051 read and its limits."""
from collections import Counter
from copy import deepcopy
import json
import os
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from ainuoke_bridge.ainuoke_client import AuthExpiredError, NetworkAinuokeError
from ainuoke_bridge.contracts import build_report_request
from ainuoke_bridge.next_issues import DOMESTIC, EXPORT, definition, filters, permitted
from ainuoke_bridge.next_ledger import read_ledger
from ainuoke_bridge.next_issue_stage import finish, MAX_BYTES, PAGE_BYTES
from ainuoke_bridge.session_worker import NextWindow


class TestDeferred(unittest.TestCase):
    def setUp(self):
        self.clock = 0
        self.owner = SimpleNamespace(stopped=False, valid=lambda: True,
                                     session=SimpleNamespace(jwt_token="fake-session-token"))
        self.owner.stop = lambda: setattr(self.owner, "stopped", True)
        self.data = dict(baseUrl="https://example.invalid", password="fake-secret")
        self.window = NextWindow(str(uuid4()))
        self.window.owner, self.window.expires = self.owner, 600
        self.request_id = str(uuid4())
        self.calls = Counter()
        self.lines = {}
        self.issues = {}
        self.change = lambda report, terms, rows: None
        self.delay = 0
        self.enterContext(patch.dict(os.environ, {"WEAVEOPS_NEXT_DOMESTIC_ISSUES": "1"}))
        for module in ("next_ledger", "next_issues", "next_issue_stage"):
            self.enterContext(patch(f"ainuoke_bridge.{module}.monotonic", lambda: self.clock))

    def add(self, i, kind="面料", count=2):
        bill, factory, style = f"B{i:04}", f"F{i:04}", f"S{i:04}"
        self.window.lookup[bill] = dict(id=str(i), inside=factory, style=style)
        self.window.numbers[bill] = bill
        self.lines[bill] = lines = []
        self.issues[factory if kind == "面料" else style] = details = []
        for j in range(count):
            key = i * 10000 + j
            lines.append(dict(ExpContractNo=bill, ExpContractID=i, insideorderno=factory, styleno=style,
                              lx=kind, id=key, CnName="fabric", CnColor="red", QtyUnit="m", ckmxid=key,
                              cgmxid=21, rkmxid=22, ckdh=f"O{key}", ckrq="2026-01-02", cgdh="P",
                              rkdh="R", OutStoreNum=10, ckhdyc=11, cymxid=key if j else None))
            details.append(dict(id=key, InsideOrderNo=factory, StyleNo=style, BillNo=f"O{key}",
                                FDate="2026-01-02", InStoreNo="R", PurContractNo="P", Status="生效",
                                CnName="fabric", CnColor="red", QtyUnit="m", Num=10, num_dyc=1,
                                TotalNum=11, CKType=EXPORT if j else DOMESTIC))

    def request(self, **args):
        body = args["body"]
        report, sql = body["reportId"], body["sqlCdtn"]
        self.calls[report] += 1
        terms = sql["conditionList"]
        self.assertLessEqual(len(terms), 48)
        if report == 6087051:
            rows = [row for t in terms for row in self.lines[t["compareValue"]]]
            self.clock += 1
        else:
            self.assertTrue(permitted(body))
            self.clock += self.delay
            field = "InsideOrderNo" if report == 6086913 else "StyleNo"
            keys = [t["compareValue"] for t in terms if t["fieldName"] == field]
            picks = [t["compareValue"] for t in terms if t["fieldName"] == "CKType"]
            if picks:
                self.assertEqual(report, 6086913)
                self.assertEqual(len(set(picks)), 1)
                self.assertEqual(len(picks), len(keys))
            rows = [r.copy() for key in keys for r in self.issues[key]
                    if not picks or r["CKType"] == picks[0]]
            self.change(report, terms, rows)
            if report == 6086913:
                for row in rows:
                    row.pop("CKType", None)
        start = (sql["pageIndex"] - 1) * 750
        return dict(reObj=dict(isOk=True), reportId=report, dataCount=len(rows),
                    pageIndex=sql["pageIndex"], pageSize=750, dataList=json.dumps({"rows": rows[start:start+750]}))

    def primary(self):
        spec = dict(report="6087051", contracts=list(self.lines), issueRequest=self.request_id)
        table = read_ledger(spec, self.lines, self.data, self.owner, self.clock, self,
                            numbers=self.window.numbers, lookup=self.window.lookup, window=self.window)
        self.assertNotIn("issues", table)
        self.assertEqual(len(table["rows"]), sum(map(len, self.lines.values())))
        return self.window.pending_issues

    def complete(self):
        return finish(self.window, self.owner, self.request_id, self.data, self)

    def test_scale_and_other_reports_do_not_use_the_material_time_budget(self):
        for i in range(1, 1009):
            self.add(i, "面料" if i <= 216 else "辅料", 30)
            if i > 360:
                self.lines[f"B{i:04}"][0]["cymxid"] = i
        pending = self.primary()
        self.assertEqual(self.calls, {6087051: 84})
        self.assertEqual(pending.elapsed, 84)
        self.clock += 300  # independent required ledgers still consume directory wall time
        self.delay = 2
        result = self.complete()
        self.assertIsNone(result["reason"])
        self.assertEqual(self.calls, {6087051: 84, 6086913: 54, 6086356: 12})
        self.assertEqual(result["requests"], 150)
        self.assertEqual(result["activeMs"], 216000)
        self.assertLess(self.clock, self.window.expires - 12)
        self.assertEqual(len(result["issues"]["rows"]), 360)
        self.assertEqual(len({r[1] for r in result["issues"]["rows"]}), 360)
        self.assertLess(result["bytes"], MAX_BYTES)

    def test_bad_partition_is_local_and_hidden_volume_splits_by_keys(self):
        for i in range(1, 4):
            self.add(i)
        def incomplete(report, terms, rows):
            if terms[1]["compareValue"] == DOMESTIC:
                rows.pop(0)
        self.change = incomplete
        self.primary()
        self.assertEqual([r[1] for r in self.complete()["issues"]["rows"]], ["B0002", "B0003"])
        self.change = lambda *a: None
        for i in range(1, 4):
            self.issues[f"F{i:04}"].extend([self.issues[f"F{i:04}"][1]] * 300)
        self.primary()
        self.assertEqual(len(self.complete()["issues"]["rows"]), 3)

    def test_no_replay_across_attempts_sessions_windows_or_switches(self):
        self.add(1)
        self.primary()
        self.complete()
        with self.assertRaisesRegex(ValueError, "ledger_scope"):
            self.complete()
        self.primary()
        self.request_id = str(uuid4())
        with self.assertRaisesRegex(ValueError, "ledger_scope"):
            self.complete()
        self.primary()
        self.owner.session = deepcopy(self.owner.session)
        with self.assertRaisesRegex(ValueError, "ledger_scope"):
            self.complete()
        self.primary()
        with patch.dict(os.environ, {"WEAVEOPS_NEXT_DOMESTIC_ISSUES": "0"}):
            with self.assertRaisesRegex(ValueError, "ledger_scope"):
                self.complete()
        self.primary()
        self.window.reset()
        with self.assertRaisesRegex(ValueError, "ledger_scope"):
            self.complete()

    def test_limits_include_retries_and_discard_unfinished_proof(self):
        self.add(1)
        self.add(2, "辅料")
        for attr, value, reason in (("requests", 413, "requests"), ("traffic", MAX_BYTES-PAGE_BYTES+1, "bytes"),
                                    ("elapsed", 289, "timeout")):
            pending = self.primary()
            setattr(pending, attr, value)
            result = self.complete()
            self.assertEqual(result["reason"], reason)
            self.assertEqual(result["issues"], dict(version=1, requestId=self.request_id, rows=[]))
            self.assertLessEqual(result["requests"], 420)
        self.primary()
        self.clock = self.window.expires - 13
        self.delay = 2
        self.assertEqual(self.complete()["reason"], "timeout")

    def test_timeout_bad_rows_and_scope_leak_never_reuse_old_matches(self):
        self.add(1)
        self.primary()
        self.assertEqual(len(self.complete()["issues"]["rows"]), 1)
        def timeout(*a):
            raise TimeoutError()
        for change, reason in ((timeout, "timeout"), (lambda r, t, rows: rows[0].update(InsideOrderNo="X"), "identity")):
            self.change = change
            self.primary()
            result = self.complete()
            self.assertEqual(result["reason"], reason)
            self.assertEqual(result["issues"]["rows"], [])

    def test_retry_keeps_query_and_spends_both_attempts_and_unknown_bytes(self):
        self.add(1)
        pending = self.primary()
        attempts = []
        def reset(report, terms, rows):
            attempts.append(terms)
            if len(attempts) == 1:
                raise NetworkAinuokeError("reset")
        self.change = reset
        pending.traffic = MAX_BYTES - 2 * PAGE_BYTES
        result = self.complete()
        self.assertEqual(result["requests"], 4)
        self.assertEqual(len(attempts), 2)
        self.assertEqual(attempts[0], attempts[1])
        self.assertEqual(result["reason"], "bytes")
        self.assertEqual(result["issues"]["rows"], [])

    def test_parent_split_must_not_lose_an_observed_reversal(self):
        self.add(1)
        self.add(2)
        for key in self.issues:
            self.issues[key].extend([self.issues[key][1]] * 380)
        def disappearing(report, terms, rows):
            if len(terms) == 2 and terms[1]["fieldName"] == "InsideOrderNo":
                rows[1] = dict(rows[1], Num=-10, TotalNum=-11, FDate="2026-01-03")
        self.change = disappearing
        self.primary()
        self.assertEqual(self.complete()["issues"]["rows"], [])

    def test_nonfinite_optional_values_are_never_evidence(self):
        self.add(1)
        self.issues["F0001"][0]["Num"] = float("nan")
        self.primary()
        result = self.complete()
        self.assertEqual(result["reason"], "page")
        self.assertEqual(result["issues"]["rows"], [])

    def test_auth_and_lease_cannot_degrade_to_success(self):
        self.add(1)
        self.primary()
        def revoked(*args):
            raise ValueError("edge_lease")
        self.change = revoked
        with self.assertRaisesRegex(ValueError, "edge_lease"):
            self.complete()
        self.primary()
        def expired(*args):
            raise AuthExpiredError("auth_expired")
        self.change = expired
        self.assertEqual(self.complete(), {"problem": "auth_expired"})
        self.assertTrue(self.owner.stopped)

    def test_exact_shape_rejects_mixed_and_trailing_conditions(self):
        body = build_report_request(definition("6086913"), page=1, page_size=750,
                                    query_context={"insideOrderNo": "F1"})
        valid = filters(body, DOMESTIC, "", ["F1", "F2"])
        self.assertTrue(permitted(valid))
        for index, mutation in ((0, dict(compareType="contains")), (1, dict(conditionRelation="or")),
                                (2, dict(conditionRelation="and")), (3, dict(compareValue=EXPORT))):
            invalid = deepcopy(valid)
            invalid["sqlCdtn"]["conditionList"][index].update(mutation)
            self.assertFalse(permitted(invalid))
        invalid = deepcopy(valid)
        del invalid["sqlCdtn"]["conditionList"][1]
        self.assertFalse(permitted(invalid))
        for scopes in (["F1", ""], ["F1", "F1"], [f"F{i}" for i in range(25)]):
            self.assertFalse(permitted(filters(body, "", "", scopes)))
        self.assertFalse(permitted(filters(body, DOMESTIC, "2026-01-02", ["F1", "F2"])))
