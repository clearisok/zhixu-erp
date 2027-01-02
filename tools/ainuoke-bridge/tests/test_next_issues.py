import json
import os
from time import monotonic
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from ainuoke_bridge.next_ledger import read_ledger
from ainuoke_bridge.next_issue_stage import finish
from ainuoke_bridge.next_issues import DOMESTIC, EXPORT, permitted

FLAG = "WEAVEOPS_NEXT_DOMESTIC_ISSUES"


class TestIssueReads(unittest.TestCase):
    def setUp(self):
        self.requests = []
        self.owner = SimpleNamespace(valid=lambda: True, stopped=False,
                                     session=SimpleNamespace(jwt_token="synthetic-session"))
        self.window = SimpleNamespace(owner=self.owner, numbers={"TEST": "TEST"}, expires=monotonic()+30,
                                      lookup={"TEST": dict(id="1", inside="F", style="S")})
        self.request_id = str(uuid4())
        self.lines = [dict(ExpContractNo="TEST", insideorderno="F", styleno="S", lx=kind, id=i,
                           CnName="N", CnColor="red", QtyUnit="m", cgmxid=21, rkmxid=22, ckmxid=i, ckdh="O", ckrq="2026-01-02",
                           cgdh="P", rkdh="R", OutStoreNum=10, ckhdyc=11)
                      for kind, i in (("面料", 31), ("辅料", 32))]
        self.detail = dict(id=32, MainID=999, InsideOrderNo="F", StyleNo="S", BillNo="O", FDate="2026-01-02",
                           InStoreNo="R", PurContractNo="P", Status="生效", CnName="N", CnColor="red",
                           Num=10, num_dyc=1, TotalNum=11, QtyUnit="m", cgprice="DO-NOT-KEEP")
        self.fabric = [self.detail]
        self.export = [dict(self.detail, BillNo="E")]
        self.trim = [dict(self.detail, CKType=DOMESTIC), dict(self.detail, id=33, CKType=EXPORT)]
        self.change = lambda report, query, rows: None
        ctx = patch.dict(os.environ, {FLAG: "1"})
        ctx.start()
        self.addCleanup(ctx.stop)

    def request(self, **args):
        body = args["body"]
        report = body["reportId"]
        query = {c["fieldName"]: c["compareValue"] for c in body["sqlCdtn"]["conditionList"]}
        self.requests.append((report, query))
        if report == 6087051:
            rows = self.lines
        else:
            self.assertTrue(permitted(body))
            if report == 6086913:
                self.assertEqual(query["InsideOrderNo"], "F")
                rows = {None: self.fabric + self.export, DOMESTIC: self.fabric,
                        EXPORT: self.export}[query.get("CKType")]
            else:
                self.assertEqual(report, 6086356)
                self.assertEqual(query["StyleNo"], "S")
                self.assertNotIn("CKType", query)
                rows = self.trim
        rows = [dict(r) for r in rows]
        self.change(report, query, rows)
        if "FDate" in query:
            rows = [r for r in rows if r["FDate"] == query["FDate"]]
        return dict(reObj={"isOk": True}, reportId=report, dataCount=len(rows),
                    pageIndex=1, pageSize=750, dataList=json.dumps({"rows": rows[:750]}))

    def run_pair(self, legacy=False):
        spec = dict(report="6087051", contracts=["TEST"])
        if not legacy:
            spec["issueRequest"] = self.request_id
        data = dict(baseUrl="https://example.invalid", password="fake-password")
        table = read_ledger(spec, {"TEST": set()}, data, self.owner, monotonic(), self,
                            numbers=self.window.numbers, lookup=self.window.lookup, window=self.window)
        self.assertNotIn("issues", table)
        if not legacy and "problem" not in table:
            self.tail = finish(self.window, self.owner, self.request_id, data, self)
            table["issues"] = self.tail["issues"]
        return table

    def found(self):
        return [r[2] for r in self.run_pair()["issues"]["rows"]]

    def test_limited_scope_and_projection(self):
        self.lines.append(dict(self.lines[1], ckmxid=33))
        result = self.run_pair()
        self.assertEqual(len(self.requests), 10)
        self.assertEqual(result["issues"]["requestId"], self.request_id)
        self.assertEqual([(r[:5], r[-1], len(r)) for r in result["issues"]["rows"]],
                         [([0, "TEST", "31", "6086913", "32"], DOMESTIC, 22),
                          ([1, "TEST", "32", "6086356", "32"], DOMESTIC, 22)])
        self.assertNotIn("DO-NOT-KEEP", json.dumps(result))
        self.assertNotIn("999", json.dumps(result["issues"]["rows"]))

    def test_legacy_opt_in_and_directory(self):
        os.environ[FLAG] = "0"
        self.assertNotIn("issues", self.run_pair(True))
        self.assertIn("problem", self.run_pair())
        os.environ[FLAG] = "1"
        self.window.lookup["TEST"]["inside"] = "OTHER"
        self.assertEqual(self.found(), [])
        self.window.expires = 0
        self.assertEqual(self.found(), [])
        self.assertEqual(self.tail["reason"], "timeout")
        self.assertEqual({r for r, _ in self.requests}, {6087051})

    def test_conflicting_duplicate_unknown_and_reversal(self):
        self.export = [dict(self.detail)]
        self.assertEqual(self.found(), ["32"])
        self.export = []
        self.fabric *= 2
        self.assertEqual(self.found(), ["32"])
        for delta in (dict(id=1, MainID=32), dict(CKType=""), dict(Status="草拟"), dict(Num=-10),
                      dict(num_dyc=0), dict(QtyUnit=""), dict(InStoreNo="X"), dict(CnColor="blue")):
            self.trim = [{**self.detail, "CKType": DOMESTIC, **delta}]
            self.assertEqual(self.found(), [])
        self.trim = [dict(self.detail, CKType=DOMESTIC), dict(self.detail, CKType=EXPORT)]
        self.assertEqual(self.found(), [])

    def test_reversals_hold_only_the_affected_receipt_and_invalid_keys_are_not_queried(self):
        self.fabric.append(dict(self.detail, id=801, Num=-1, TotalNum=-1, num_dyc=0))
        self.assertEqual(self.found(), ["32"])
        self.fabric[-1]["InStoreNo"] = "other"
        self.assertEqual(self.found(), ["31", "32"])
        self.requests.clear()
        self.lines[0]["ckdh"] = ""
        self.lines[1]["ckmxid"] = "0"
        self.assertEqual(self.found(), [])
        self.assertEqual(len(self.requests), 2)

    def test_same_count_and_total_but_different_rows_rejects_whole_generation(self):
        def change(report, query, rows):
            if report == 6086356 and len(self.requests) % 2 == 0:
                rows[0]["id"] += 1
        self.change = change
        self.assertEqual(self.found(), [])
        self.assertEqual(self.tail["reason"], "changed")

    def test_bad_partition(self):
        def change(report, query, rows):
            if report == 6086913 and query.get("CKType") == EXPORT:
                rows.clear()
        self.change = change
        self.assertEqual(self.found(), ["32"])

    def fill_first_day(self):
        for i in range(748):
            filler = dict(self.detail, id=1000+i, BillNo=f"E{i}")
            self.export.append(filler)
            self.trim.append(dict(filler, CKType=EXPORT))

    def test_oversize_does_not_hide_reversal_outside_candidate_dates(self):
        reversal = dict(self.detail, id=801, FDate="2026-01-03", Num=-1, TotalNum=-1, num_dyc=0)
        self.fabric.append(reversal)
        self.trim.append(dict(reversal, CKType=DOMESTIC))
        self.assertEqual(self.found(), [])
        self.fill_first_day()
        self.assertEqual(self.found(), [])

    def prepare_split(self):
        self.fill_first_day()
        other = dict(self.detail, id=66, BillNo="X", InStoreNo="R2", FDate="2026-01-04")
        self.fabric.append(other)
        self.trim.append(dict(other, CKType=DOMESTIC))
        self.lines.extend([dict(line, id=66, ckmxid=66, ckdh="X", rkdh="R2", ckrq=other["FDate"])
                           for line in self.lines])
        return other["FDate"]

    def test_split_dates_must_cover_every_row_before_classification(self):
        second_day = self.prepare_split()
        self.assertEqual(self.found(), ["31", "66", "32", "66"])
        reversal = dict(self.detail, id=801, FDate="2026-01-03", Num=-1, TotalNum=-1, num_dyc=0)
        self.fabric.append(reversal)
        self.trim.append(dict(reversal, CKType=DOMESTIC))
        self.assertEqual(self.found(), [])
        reversal["FDate"] = self.trim[-1]["FDate"] = second_day
        self.assertEqual(self.found(), ["66", "66"])
        reversal["FDate"] = self.trim[-1]["FDate"] = self.detail["FDate"]
        self.assertEqual(self.found(), [])  # Even one oversized day invalidates the scope.

    def test_split_rejects_changed_total_or_substituted_rows(self):
        self.prepare_split()

        def changed_total(report, query, rows):
            if report == 6086356 and not query.get("FDate") and len(self.requests) % 2 == 0:
                rows.append(dict(self.detail, id=888))
        self.change = changed_total
        self.assertEqual(self.found(), [])
        self.assertEqual(self.tail["reason"], "changed")

        def substituted(report, query, rows):
            if report == 6086356 and query.get("FDate"):
                rows[1]["BillNo"] = "changed"
        self.change = substituted
        self.assertEqual(self.found(), ["31", "66"])

    def test_unproven_fabric_day_cannot_clear_other_dates(self):
        second_day = self.prepare_split()

        def incomplete(report, query, rows):
            if report == 6086913 and query.get("FDate") == second_day and query.get("CKType") == DOMESTIC:
                rows.clear()
        self.change = incomplete
        self.assertEqual(self.found(), ["32", "66"])
