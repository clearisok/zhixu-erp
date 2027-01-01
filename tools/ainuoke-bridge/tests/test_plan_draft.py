"""Synthetic plans only. The optional private engine tests block all network access."""

from copy import deepcopy
from decimal import Decimal as D
from pathlib import Path
import os
import socket
import sys
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from ainuoke_bridge.plan_draft import (
    PlanError, make_plan, payment_header, pp_declared_matches, process_plan_draft, shares,
    valid_request_id, validate_plan,
)


def fixture():
    rows = [dict(id=str(key), row=key - 37, contract="F0000011", declaration="A1",
                 item="1" if key < 43 else "2", name="Fabric", unit="kg", quantity=D(qty),
                 invoice_quantity=D(qty), declared=D(25), base=D(qty * 5),
                 fee=False, sample=False, issue="")
            for key, qty in ((41, 1), (42, 1), (43, 4))]
    lines = [dict(source="4、5", original="10.00", value="9.99"),
             dict(source="6", original="20.00", value="19.98")]
    selected = dict(selected=True, lines=lines, sum="29.97", purpose="退税候选")
    result = dict(ruleVersion=8, target="29.97", supplier="Vendor", difference="0.00",
                  groups=[selected, dict(selected=False)], net="-0.03")
    return rows, result


def mixed_fixture():
    rows, data = fixture()
    for row in rows[:2]:
        row.update(declaration="样衣", item="", declared=D(0), quantity=D(0), sample=True)
    first, second = data["groups"]
    second.update(selected=True, lines=[first["lines"].pop()], sum="19.98", purpose="退税候选")
    first.update(sum="9.99", purpose="内销")
    return rows, data


class PlanTests(unittest.TestCase):
    def test_only_exact_or_decimal_half_up_pp_declaration(self):
        for source, rounded in (("25.004999", "25.00"), ("25.005000", "25.01"),
                                ("9.999998", "10.00"), ("25.010000", "25.01")):
            self.assertTrue(pp_declared_matches(D(source), D(source)))
            self.assertTrue(pp_declared_matches(D(rounded), D(source)))
            for drift in ("-.01", ".01", ".000001", "-.000001"):
                self.assertFalse(pp_declared_matches(D(rounded) + D(drift), D(source)))
        # A different high-precision number in the same cent bucket is not equivalent.
        self.assertFalse(pp_declared_matches(D("25.004998"), D("25.004999")))
        self.assertFalse(pp_declared_matches(D("25.004999"), D("25.00")))

    def test_cap_uses_original_declaration_before_pp_rounding(self):
        rows, data = fixture()
        rows[-1]["declared"] = D("19.975")
        plan = make_plan(rows, data)
        self.assertTrue(pp_declared_matches(D("19.98"), D(plan["scope"][-1]["declared"])))
        with self.assertRaisesRegex(PlanError, "上限"):
            validate_plan(plan, D("1"))

    def test_stable_proportional_shares_and_genuine_ids(self):
        rows, result = fixture()
        plan = make_plan(rows, result)
        self.assertEqual(plan["reason"], "")
        self.assertEqual(plan["count"], 3)
        self.assertNotIn("purposes", plan)
        self.assertEqual(plan["ids"], ["41", "42", "43"])
        self.assertEqual([r["pay"] for r in plan["scope"]], ["5.00", "4.99", "19.98"])
        self.assertEqual([r["adjustment"] for r in plan["scope"]], ["0.00", "-0.01", "-0.02"])
        self.assertEqual(shares([D(1), D(5), D(2)], D("1.25")), [D(".16"), D(".78"), D(".31")])
        with self.assertRaisesRegex(PlanError, "不足一分"):
            shares([D(1), D(2)], D(".01"))

    def test_multiple_tickets_one_pp_by_purpose(self):
        rows, data = fixture()
        first, second = data["groups"]
        rows[2]["declaration"] = "B2"
        second.update(selected=True, lines=[first["lines"].pop()], sum="19.98", purpose=first["purpose"])
        first["sum"] = "9.99"
        plan = make_plan(rows, data)
        validate_plan(plan, D("7.72"))
        self.assertEqual([r["ticket"] for r in plan["scope"]], [1, 1, 2])
        second["purpose"] = "内销"
        mixed = make_plan(rows, data)
        validate_plan(mixed, D("0.2"))  # First cap 10.00, second domestic.
        self.assertFalse(mixed["domestic"])
        self.assertEqual(mixed["purposes"], ["退税候选", "内销"])
        self.assertEqual(payment_header({"Remark": "保留"}, mixed)["Remark"],
                         "保留 内销 19.98 元，退税候选 9.99 元")
        with self.assertRaises(PlanError):
            payment_header({"Remark": "字" * 990}, mixed)
        with self.assertRaises(PlanError):
            validate_plan(mixed, D("0.19"))
        legacy = {k: v for k, v in plan.items() if k != "purposes"}
        validate_plan(legacy, D("7.72"))
        for labels in (None, [], ["内销"], ["退税候选", "其他"], ["内销", "内销"]):
            with self.assertRaises(PlanError):
                validate_plan(dict(mixed, purposes=labels))
        first["purpose"] = "内销"
        self.assertTrue(make_plan(rows, data)["domestic"])
        second["sum"] = "19.99"
        self.assertTrue(make_plan(rows, data)["reason"])

    def test_mixed_sample_policy(self):
        valid = make_plan(*mixed_fixture())
        validate_plan(valid, D("0.8"))
        with self.assertRaisesRegex(PlanError, "上限"):
            validate_plan(valid, D("0.79"))
        with self.assertRaises(PlanError):
            validate_plan(dict(valid, purposes=["退税候选", "内销"]))
        for delta in (dict(declaration="A1"), dict(item="1"), dict(bgQty="1"), dict(declared="0.01")):
            bad = deepcopy(valid)
            bad["scope"][0].update(delta)
            with self.assertRaises(PlanError):
                validate_plan(bad)
        del valid["purposes"]
        with self.assertRaises(PlanError):
            validate_plan(valid)
        rows, data = mixed_fixture()
        data["groups"][0]["lines"] = [dict(source="4", original="5.00", value="5.00"),
                                      dict(source="5", original="5.00", value="4.99")]
        self.assertTrue(make_plan(rows, data)["reason"])
        first = data["groups"][0]
        second = dict(selected=True, lines=[first["lines"].pop()], sum="4.99", purpose="内销")
        first["sum"] = "5.00"
        data["groups"].append(second)
        split = make_plan(rows, data)
        validate_plan(split, D("0.8"))
        self.assertEqual(split["purposes"], ["内销", "退税候选", "内销"])

    def test_invalid_excel_evidence_can_only_be_saved_without_submission(self):
        for delta in (dict(id=""), dict(id="42"), dict(id="00123"), dict(id=str(2**53)),
                      dict(fee=True), dict(sample=True), dict(contract=""), dict(row=5)):
            rows, result = fixture()
            rows[0].update(delta)
            plan = make_plan(rows, result)
            self.assertTrue(plan["reason"], delta)
            self.assertEqual(plan["scope"], [])
            with self.assertRaises(PlanError):
                validate_plan(plan)

    def test_reject_untrusted_shape_amounts_and_cent_redistribution(self):
        valid = make_plan(*fixture())
        self.assertTrue(valid_request_id(str(uuid4())))
        self.assertFalse(valid_request_id("123"))
        for delta in (dict(endpoint="test"), dict(count=True), dict(version="8"),
                      dict(scope=[]), dict(reason="已占用"), dict(expected="30.00")):
            with self.assertRaises(PlanError):
                validate_plan({**valid, **delta})
        with self.assertRaisesRegex(PlanError, "上限"):
            validate_plan(valid, D(".25"))
        tampered = deepcopy(valid)
        tampered["scope"][0].update(pay="4.99", adjustment="-0.01")
        tampered["scope"][1].update(pay="5.00", adjustment="0.00")
        with self.assertRaises(PlanError):
            validate_plan(tampered)
        for delta in (dict(id=41), dict(item=""), dict(declared="1e99"), dict(qty="NaN"),
                      dict(form="test"), dict(adjustment="0.01"), dict(unit="a\n")):
            tampered = deepcopy(valid)
            tampered["scope"][0].update(delta)
            with self.assertRaises(PlanError):
                validate_plan(tampered)


@unittest.skipUnless(os.getenv("WO_ASSIST_ROOT") and os.getenv("WO_ASSIST_PYTHON") == sys.executable,
                     "run with the optional read-only tool runtime")
class OfflineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(os.environ["WO_ASSIST_ROOT"])
        folder = cls.enterClassContext(tempfile.TemporaryDirectory())
        cls.enterClassContext(patch.object(socket.socket, "connect", side_effect=AssertionError("offline")))
        cls.enterClassContext(patch.dict(os.environ, {"TOOL_SOURCE": str(root), "DATA_DIR": folder}, clear=True))
        cls.enterClassContext(patch.dict(sys.modules))
        cls.enterClassContext(patch.object(sys, "path", list(sys.path)))
        from ainuoke_bridge.personal_tools import check_engine
        check_engine(root)
        sys.path[:0] = [str(root), str(Path(__file__).resolve().parents[3] / "server" / "integration")]
        from flask import Flask
        cls.enterClassContext(Flask("test").test_request_context("/api/plan-draft", method="POST"))

    def submit(self, fault="", change=None, change_draft=None, mixed=False):
        import erp
        from toolbox_offline_erp import OfflineERP
        upstream = OfflineERP()
        upstream.start(plan_only=True)
        plan = make_plan(*(mixed_fixture() if mixed else fixture()))
        if mixed:
            for row in upstream.draft.payable + upstream.draft.details:
                if row["DocumentID"] in (41, 42):
                    row.update(InvoiceNo="样衣", itemno=None, bgNum="", BGAmount=None)
        if change:
            change(upstream.draft.payable)
        if change_draft:
            change_draft(upstream.draft.details)
        if fault == "same total":
            for r in plan["scope"]:
                r.update(adjustment="0.00", pay=r["base"])
            plan["expected"] = "30.00"
        (upstream.root / "offline-scenario").write_text(fault)
        with patch.object(erp, "_exchange", upstream.exchange):
            receipt = process_plan_draft(dict(token="test-sample-one"), plan, str(uuid4()))
        self.assertEqual(set(receipt), {"state", "pp", "message"})
        self.last_main = upstream.draft.main
        return receipt, upstream.draft.writes

    def test_check_never_clears_incomplete_history(self):
        import billing_remote as bill
        from ainuoke_bridge.plan_draft import _check_heads

        plan = make_plan(*fixture())
        row = dict(id="23", SupplierShortName=plan["supplier"], CompanyName=bill.COMPANY,
                   CurrencyName="RMB", TotalMoney=plan["expected"])
        for key in ("CompanyName", "CurrencyName", "TotalMoney"):
            bad = dict(row, id="22")
            del bad[key]
            self.assertEqual(_check_heads([bad], plan)[1], "unknown")
            self.assertEqual(_check_heads([bad, row], plan)[1], "found")
        self.assertEqual(_check_heads([dict(row, CurrencyName="USD")], plan)[1], "clear")

    def test_field_reasons_never_turn_a_failed_match_into_success(self):
        import erp
        from ainuoke_bridge.plan_draft import _line_reasons, _match_line
        from toolbox_offline_erp import OfflineERP

        up = OfflineERP()
        up.start(plan_only=True)
        plan = make_plan(*fixture())
        expected = plan["scope"][0]
        row = next(r for r in up.draft.payable if str(r["id"]) == expected["id"])
        args = (expected, plan["supplier"])
        _match_line(row, *args)
        for edits, codes in [
            (dict(xzzt="", DZType=None), {"reconciliation.blank"}),
            (dict(xzzt=True), {"restriction.invalid"}),
            (dict(SourceID=0, OutStoreNum=0), {"source", "outQty"}),
            (dict(tzamount=1, fpNo="private"), {"tzamount", "invoice"}),
            (dict(itemno=5, kpamount="bad", bgNum=7), {"item", "invoiced.invalid", "bgQty"}),
            (dict(xzzt="已限制", DZType="已对账"), {"restriction", "reconciliation"}),
        ]:
            changed = {**row, **edits}
            with self.assertRaises((ValueError, erp.Stop)):
                _match_line(changed, *args)
            self.assertEqual(_line_reasons(changed, *args), codes)
        absent = {k: v for k, v in row.items() if k not in ("xzzt", "DZType")}
        self.assertEqual(_line_reasons(absent, *args), {"restriction.missing"})
        self.assertEqual(up.draft.writes, [])

    def test_filtered_status_exception_is_narrow(self):
        from ainuoke_bridge.plan_draft import _status_issues
        for reconciliation in ({}, {"DZType": "未对账"}):
            for value in (None, "", "  ", "未限制", "否"):
                self.assertEqual(_status_issues(dict(reconciliation, xzzt=value)), set())
        for status in ("", None, "已对账", "部分对账", "未知", True):
            self.assertTrue(_status_issues(dict(DZType=status, xzzt="")))
        for limit in ("已限制", "未知", "是", False, []):
            self.assertTrue(_status_issues(dict(xzzt=limit)))
        self.assertEqual(_status_issues({}), {"restriction.missing"})
        self.assertEqual(_status_issues(dict(xzzt="", XZZT="否")), {"restriction.invalid"})
        self.assertEqual(_status_issues(dict(DZType="未对账", dztype="已对账", xzzt="")), {"reconciliation.invalid"})

    def test_filtered_draft_keeps_other_guards(self):
        def compatible(rows):
            for row in rows:
                del row["DZType"]
                row["xzzt"] = ""

        result, calls = self.submit(change=compatible)
        self.assertEqual((result["state"], len(calls)), ("draft", 3))
        for delta in (dict(DZType="已对账"), dict(xzzt="已限制"), dict(xzzt="未知"), dict(BillNo="PP9900022"),
                      dict(fpNo="vat"), dict(PrePayAmount=1), dict(tzamount=1), dict(SourceID=""),
                      dict(kpamount=7), dict(GoodsAmount=7), dict(PurContractNo="B2"), dict(kpNum=0)):
            def alter(rows):
                compatible(rows)
                rows[0].update(delta)
            result, calls = self.submit(change=alter)
            self.assertEqual((result["state"], calls), ("rejected", []), delta)
        for fault in ("same total", "no grant", "absent payable"):
            result, calls = self.submit(fault, change=compatible)
            self.assertEqual((result["state"], calls), ("rejected", []), fault)

    def test_check_uses_only_known_edge_reads(self):
        import erp
        import json
        from flask import Flask
        from ainuoke_bridge.plan_draft import check_plan
        from ainuoke_bridge.edge_reads import describe, build
        from toolbox_offline_erp import OfflineERP
        for fault in ("", "filtered statuses", "already claimed", "same total", "no grant", "absent payable", "changed payable", "partial"):
            up = OfflineERP()
            up.start(plan_only=True)
            plan = make_plan(*fixture())
            if fault == "same total":
                for r in plan["scope"]:
                    r.update(adjustment="0.00", pay=r["base"])
                plan["expected"] = "30.00"
            (up.root / "offline-scenario").write_text(fault)
            seen = []

            def only_read(method, path, headers, **kw):
                body = kw["params"] if method == "GET" else json.loads(kw["data"])
                op, args = describe(method, path, body)
                self.assertEqual(build(op, args), (method, path, body))
                self.assertIn(op, ("profile", "department", "report", "form"))
                if args.get("report") == 6086934:
                    filters = body["sqlCdtn"]["conditionList"]
                    self.assertEqual([(c["fieldName"], c["compareType"], c["compareValue"]) for c in filters],
                                     [("SupplierName", "is", plan["supplier"]),
                                      ("DZType", "contains", "未对账"), ("xzzt", "is not", "已限制")])
                    for index in (1, 2):
                        incomplete = deepcopy(body)
                        incomplete["sqlCdtn"]["conditionList"].pop(index)
                        with self.assertRaises(ValueError):
                            describe(method, path, incomplete)
                seen.append(args.get("report", op))
                if fault == "partial" and seen[-1] == 6086359:
                    raise erp.Stop("internal error")
                return up.exchange(method, path, headers, **kw)

            with Flask("test").test_request_context("/api/plan-check", method="POST"), \
                    patch.object(erp, "_exchange", only_read):
                result = check_plan(dict(token="test-sample-one"), plan)
            self.assertEqual(up.draft.writes, [])
            self.assertIn(6086934, seen)
            self.assertIn(6086359, seen)
            self.assertEqual(result, dict(
                available=2 if fault in ("already claimed", "absent payable", "changed payable") else 3,
                missing=int(fault == "absent payable"), changed=int(fault == "changed payable"),
                occupied=int(fault == "already claimed"), extra=False, payables="checked",
                **({"reasons": {"invoiced": 1}} if fault == "changed payable" else {}),
                sameAmount={"same total": "found", "partial": "unknown"}.get(fault, "clear"),
                permission={"no grant": "denied", "partial": "unknown", "same total": "unknown"}.get(fault, "allowed"),
            ), fault)

    def test_readback_uses_only_target_report_and_form(self):
        import json
        import erp
        from ainuoke_bridge.edge_reads import describe
        from ainuoke_bridge.plan_readback import readback
        from toolbox_offline_erp import OfflineERP

        up = OfflineERP()
        up.start(plan_only=True)
        (up.root / "offline-scenario").write_text("")
        draft = up.draft
        draft.created = True
        plan = make_plan(*fixture())
        seen = []

        def only_read(method, path, headers, **kw):
            body = kw["params"] if method == "GET" else json.loads(kw["data"])
            op, args = describe(method, path, body)
            self.assertIn(op, ("profile", "department", "report", "form"))
            if op == "report":
                self.assertEqual(args, dict(report=6086359, field="BillNo", terms=["PP9900001"], page=1))
            if op == "form":
                self.assertEqual(args, dict(form="6087488", id=77))
            seen.append(op)
            return up.exchange(method, path, headers, **kw)

        def check(pp="PP9900001"):
            with patch.object(erp, "_exchange", only_read):
                return readback(dict(token="test-sample-one"), plan, pp)

        for bad in ("", "PP9900001\n", "PP99", None):
            with self.assertRaises(ValueError):
                check(bad)
        self.assertEqual(seen, [])
        self.assertEqual(check(), dict(draft=True, rows=3, linked=3, mismatched=2,
                                       header=None, payment="empty", total="30.00", adjustment="0.00"))
        self.assertEqual(seen, ["profile", "department", "report", "form"])
        # Rows are in reverse order. Link to payable DocumentID, not SourceID.
        for row in draft.details:
            part = next(p for p in plan["scope"] if p["id"] == str(row["DocumentID"]))
            row.update(PayAmount=part["pay"], GoodsAmount=part["pay"], kpamount=part["pay"],
                       tzamount=part["adjustment"])
        draft.main.update(TotalMoney="29.97", PaymentType="电汇")
        draft.head.update(TotalMoney="29.97")
        self.assertEqual(check(), dict(draft=True, rows=3, linked=3, mismatched=0,
                                       header="29.97", payment="wire", total="29.97", adjustment="-0.03"))
        with patch.dict(draft.head, wfIsStart=True):
            self.assertFalse(check()["draft"])
        for flags in (dict(wfrunid=5), dict(fkdate="2026-12-01"), dict(PaidAmount="1.00")):
            with patch.dict(draft.main, flags):
                self.assertFalse(check()["draft"])
        with patch.dict(draft.main, PrepaymentID=0, PayableID="0"):
            self.assertTrue(check()["draft"])
        with patch.dict(draft.main, PaymentType="现金"):
            self.assertEqual(check()["payment"], "other")
        row = draft.details[0]
        with patch.dict(plan["scope"][-1], declared="25.004999"):
            self.assertEqual(check()["mismatched"], 0)
            for change in (dict(BGAmount="25.004998"), dict(BGAmount="25.01"),
                           dict(tzamount="-0.03"), dict(PayAmount="19.99"),
                           dict(kpamount="19.979999"), dict(bgNum="4.001")):
                with patch.dict(row, change):
                    self.assertEqual(check()["mismatched"], 1)
            # Sub-cent totals are rejected even before a result can be returned.
            for change in (dict(tzamount="-0.020001"), dict(PayAmount="19.980001")):
                with patch.dict(row, change), self.assertRaises(PlanError):
                    check()
        with patch.dict(row, DocumentID=999):
            self.assertEqual(check()["linked"], 2)
        for delta in (dict(kpNum=44), dict(tzamount="0.00"), dict(GoodsAmount=9),
                      dict(cgGoodsAmount=5), dict(PurContractNo="other"), dict(PaidAmount=5)):
            with patch.dict(row, delta):
                self.assertEqual(check()["mismatched"], 1)
        for obj, delta in ((row, dict(DocumentID=41)), (row, dict(DocumentID=None)),
                           (row, dict(MainID=1)), (row, dict(SupplierName="other")),
                           (draft.main, dict(creatorId=1)), (draft.head, dict(SupplierShortName="other"))):
            with patch.dict(obj, delta), self.assertRaises(ValueError):
                check()
        self.assertEqual(draft.writes, [])

    def test_one_mixed_draft_and_sample_drift(self):
        receipt, calls = self.submit(mixed=True, change=lambda rows: rows.append(
            dict(rows[0], id=44, PurContractNo="Other", bgname="Different")))
        self.assertEqual(receipt["state"], "draft", receipt)
        self.assertEqual(calls, [6086198, "/kaijin/form/formdata/saveFormData", 6086414])
        self.assertEqual(self.last_main["Remark"], "保留原文 内销 9.99 元，退税候选 19.98 元")
        for delta in (dict(itemno=2), dict(bgNum=1), dict(BGAmount=1), dict(bgname="other")):
            receipt, calls = self.submit(mixed=True, change=lambda rows: rows[0].update(delta))
            self.assertEqual((receipt["state"], calls), ("rejected", []))
            receipt, calls = self.submit(mixed=True, change_draft=lambda rows: rows[-1].update(delta))
            self.assertEqual((receipt["state"], calls), ("uncertain", [6086198]))
        for fault in ("generation timeout", "wrong line", "changed note", "lost response"):
            receipt, calls = self.submit(fault, mixed=True)
            self.assertEqual(receipt["state"], "uncertain", fault)
            self.assertEqual(calls.count(6086198), 1)

    def test_one_draft_and_read_back(self):
        receipt, calls = self.submit()
        self.assertEqual(receipt["state"], "draft", receipt)
        self.assertEqual(receipt["pp"], "PP9900001")
        self.assertEqual(calls, [6086198, "/kaijin/form/formdata/saveFormData", 6086414])

    def test_no_attempt_when_prior_claims_permission_or_identity_drift(self):
        for fault in ("already claimed", "same total", "no grant"):
            receipt, calls = self.submit(fault)
            self.assertEqual((receipt["state"], calls), ("rejected", []), fault)
        for delta in (dict(xzzt="已限制"), dict(DZType="已对账"), dict(id=90), dict(id=42),
                      dict(SourceID=""), dict(lx="面料"), dict(CurrencyName="CNY"), dict(kpNum=2),
                      dict(OutStoreNum=0), dict(BGAmount=26), dict(PurContractNo="B2"),
                      dict(GoodsAmount=6), dict(PrePayAmount=1), dict(InvoiceNo="B1")):
            receipt, calls = self.submit(change=lambda items: items[0].update(delta))
            self.assertEqual((receipt["state"], calls), ("rejected", []), delta)
        receipt, calls = self.submit(change=lambda items: items.append(dict(items[0], id=44)))
        self.assertEqual((receipt["state"], calls), ("rejected", []))

    def test_new_draft_must_match_selected_payables_and_declaration_limits(self):
        for delta in (dict(DocumentID=44), dict(SourceID=56), dict(BGAmount=24),
                      dict(BGAmount="25.000001"), dict(PrePayAmount="0.01"),
                      dict(bgNum=12), dict(fpNo="12345678")):
            receipt, calls = self.submit(change_draft=lambda rows: rows[0].update(delta))
            self.assertEqual((receipt["state"], receipt["pp"]), ("uncertain", "PP9900001"))
            self.assertEqual(calls, [6086198])

    def test_preflight_never_rounds_payable_report(self):
        receipt, calls = self.submit(change=lambda rows: rows[0].update(BGAmount="25.000001"))
        self.assertEqual((receipt["state"], calls), ("rejected", []))

    def test_uncertain_after_dispatch_never_replayed(self):
        for fault in ("generation timeout", "two new bills", "lost response", "after failed",
                      "wrong total", "wrong receipt", "workflow", "wrong line", "bad method"):
            receipt, calls = self.submit(fault)
            self.assertEqual(receipt["state"], "uncertain", fault)
            self.assertEqual(receipt["pp"], "" if fault == "two new bills" else "PP9900001")
            self.assertEqual(calls.count(6086198), 1)
            self.assertLessEqual(calls.count("/kaijin/form/formdata/saveFormData"), 1)
            if fault in ("generation timeout", "two new bills"):
                self.assertEqual(calls, [6086198])
