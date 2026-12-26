import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import read_style as reader


class FakeSource:
    def __init__(self):
        self.reports = {
            "order_discovery": [
                {"id": 1, "BillNo": "T1", "GoodsDesc": "A/1", "InsideOrderNo": "A/1-1（红）"},
                {"id": 2, "BillNo": "T2", "GoodsDesc": "A/1", "InsideOrderNo": "A/1-2"},
                {"id": 3, "BillNo": "T3", "GoodsDesc": "A/12", "InsideOrderNo": "A/12-1"},
            ],
            "material_contract_statistics": [],
            "ship": [],
            "garment_color_size_details": [],
        }

    def pair(self, kind, key=""):
        return self.reports[kind]


class StyleTest(unittest.TestCase):
    def test_literal_backslash_keeps_business_keys_distinct(self):
        src = FakeSource()
        src.reports["order_discovery"][0]["GoodsDesc"] = r"A\1"
        src.reports["order_discovery"][2]["GoodsDesc"] = "A1"
        for query, bill in [(r"A\1", "T1"), ("A/1-1", "T1"), ("A/1", "T2"), ("A1", "T3")]:
            self.assertEqual([o["BillNo"] for o in reader.directory(src, query)], [bill])

    def test_exact_business_and_factory_scope(self):
        src = FakeSource()
        src.reports["order_discovery"][0].update(factory=" 生产厂甲 ", OtherName="unrelated")
        first, second = reader.directory(src, "A/1")
        self.assertEqual(first["factory"], "生产厂甲")
        self.assertNotIn("OtherName", first)
        self.assertNotIn("factory", second)
        for term in ("A/1", "A/1-1", "A/1-1(红)"):
            self.assertEqual([x["BillNo"] for x in reader.directory(src, term)], ["T1", "T2"])
        with self.assertRaises(reader.Refusal):
            reader.directory(src, "A/")
        src.reports["order_discovery"][2]["InsideOrderNo"] = "A/1-1"
        with self.assertRaisesRegex(reader.Refusal, "ambiguous"):
            reader.directory(src, "A/1-1")

    def test_bad_identity_and_mixed_report_do_not_publish(self):
        for kind in ("ship", "material_contract_statistics"):
            src = FakeSource()
            src.reports[kind] = [{"ExpContractNo": "T10"}]
            with self.assertRaisesRegex(reader.Refusal, "identity"):
                reader.collect(src, "A/1", lambda *_: None)
        src = FakeSource()
        src.reports["order_discovery"][0]["id"] = 2
        with self.assertRaisesRegex(reader.Refusal, "identity"):
            reader.directory(src, "A/1")

    def test_exact_fee_and_two_pass_contract(self):
        with TemporaryDirectory() as base, patch.object(reader.ExactTransport.__bases__[0], "request") as call:
            for name in ("username", "password"):
                (Path(base) / name).write_text("SYNTHETIC")
            call.return_value = {"data": {"isOk": True, "jwtToken": "demo", "sessionId": "id"}}
            src = reader.Source(Path(base))
            call.return_value = {"reObj": {"isOk": True}, "dataCount": 1, "pageIndex": 0, "pageSize": 0,
                                 "dataList": '{"rows":[{"Num":3.00}]}'}
            self.assertEqual(src.pair("ship", "T1")[0]["Num"], "3.00")
            self.assertEqual(call.call_count, 3)
            query = call.call_args.kwargs["body"]
            self.assertEqual(query["reportId"], 6086979)
            self.assertEqual(query["sqlCdtn"]["conditionList"][0]["compareType"], "is")
            call.return_value["dataCount"] = 101
            with self.assertRaisesRegex(reader.Refusal, "limit"):
                src.pair("ship", "T1")

    def test_supplement_scope_preserves_allocations_and_both_issue_types(self):
        orders = [{"GoodsDesc": "S", "InsideOrderNo": "S-01", "BillNo": "B1"}]
        src = FakeSource()
        row = {"StyleNo": "S", "InsideOrderNo": "S-01", "id": 4}
        fee = dict(row, ExpContractNo="B1", FeeAmount="10.234567", CDBM="A")
        one, two = dict(row, Num="1"), dict(row, Num="2")
        src.reports.update(
            fabric=[one, two], fabric_cn=[one], fabric_export=[two], trim=[],
            labor=[dict(row, GoodsNo="S", ExpContractNo="B1", CurrencyName="USD",
                        SupplierShortName=" 外协厂乙 ", SupplierName="unrelated")],
            freight=[dict(fee, YFBillNo="F1"), dict(fee, YFBillNo="F2"),
                     dict(fee, StyleNo="SS", InsideOrderNo="SS-01", ExpContractNo="B10")])
        payload = reader.details(src, orders)
        self.assertEqual(len(payload["issues"]), 2)
        self.assertEqual(len(payload["labor"]), 1)
        self.assertEqual(payload["labor"][0]["suppliershortname"], "外协厂乙")
        self.assertNotIn("suppliername", payload["labor"][0])
        self.assertEqual([f["yfbillno"] for f in payload["freight"]], ["F1", "F2"])
        self.assertEqual(payload["freight"][0]["feeamount"], "10.234567")
        self.assertTrue(payload["freight"][1]["department"])
        self.assertNotIn("cdbm", payload["freight"][1])
        src.reports["fabric_cn"] = [two]
        with self.assertRaisesRegex(reader.Refusal, "identity"):
            reader.details(src, orders)
        src.reports["fabric_cn"] = [one]
        src.reports["labor"][0]["ExpContractNo"] = "X"
        with self.assertRaisesRegex(reader.Refusal, "identity"):
            reader.details(src, orders)

    def test_fabric_requests_use_complete_view_and_reset_filters(self):
        with TemporaryDirectory() as base, patch.object(reader.ExactTransport.__bases__[0], "request") as call:
            for name in ("username", "password"):
                (Path(base) / name).write_text("SYNTHETIC")
            call.return_value = {"data": {"isOk": True, "jwtToken": "demo", "sessionId": "id"}}
            src = reader.Source(Path(base))
            call.return_value = {"reObj": {"isOk": True}, "dataCount": 0, "pageIndex": 0, "pageSize": 0,
                                 "dataList": '{"rows":[]}'}
            for name, report, field in [("fabric_requests", 6086257, "ExpContractNo"),
                                        ("fabric_tracking", 6087047, "xshth")]:
                src.pair(name, "T1")
                for result in call.call_args_list[-2:]:
                    body = result.kwargs["body"]
                    self.assertEqual(body["reportId"], report)
                    query = body["sqlCdtn"]
                    self.assertEqual(query.get("viewId"), 5 if report == 6086257 else None)
                    item, = query["conditionList"]
                    self.assertEqual((item["fieldName"], item["compareType"], item["compareValue"]),
                                     (field, "is", "T1"))

    def test_fabric_without_purchase_reference_still_checks_factory_and_exact_request(self):
        src = FakeSource()
        order = src.reports["order_discovery"][0]
        order.update(GoodsDesc=r"A\1")
        row = dict(id=7, ExpContractID=1, ExpContractNo="T1", insideorderno=order["InsideOrderNo"],
                   styleno=r"A\1", lx="面料", SupplyType="自购", CnName="布", CnColor="蓝",
                   TotalNum="50.00", MenFu="140", KeZhong="180")
        request = dict(row, TotalNum=50, PurStatus="已结束", QtyUnit="米", Price=99, UserName="omitted")
        src.reports.update(material_contract_statistics=[row], fabric_requests=[request],
                           fabric_purchase_units=[], fabric=[], fabric_cn=[], fabric_export=[],
                           trim=[], labor=[], freight=[])

        def read():
            return reader.collect(src, r"A\1", lambda *_: None)["contracts"][0]["materials"][0]

        with patch.object(src, "pair", wraps=src.pair) as calls:
            result = read()
            calls.assert_any_call("fabric_purchase_units", order["InsideOrderNo"])
            calls.assert_any_call("fabric_requests", "T1")
            self.assertEqual((result["fabricPurStatus"], result["requestUnit"]), ("已结束", "米"))
            for key in ("Price", "UserName", "QtyUnit", "cgprice"):
                self.assertNotIn(key, result)
        for change in [dict(id=8), dict(KeZhong=150), dict(CnColor="红"), dict(TotalNum=51),
                       dict(SupplyType="厂供"), dict(styleno="A/1"), dict(insideorderno="A/1-2")]:
            src.reports["fabric_requests"] = [dict(request, **change)]
            self.assertNotIn("fabricPurStatus", read())
        for bad in [[request, request], [dict(request, ExpContractNo="T10")]]:
            src.reports["fabric_requests"] = bad
            with self.assertRaisesRegex(reader.Refusal, "identity"):
                read()

        # Same factory alone cannot attribute an orphan PO to this contract.
        src.reports.update(fabric_requests=[request],
                           fabric_purchase_units=[dict(id=22, PurContractNo="P1", InsideOrderNo=row["insideorderno"],
                                                       StyleNo=row["styleno"])],
                           fabric_tracking=[])
        self.assertNotIn("unlinkedPO", read())
        track = dict(row, xsid=1, xshth="T1", cghth="P1")
        src.reports["fabric_tracking"] = [track]
        self.assertEqual(read()["unlinkedPO"], "P1")
        src.reports["fabric_requests"].append(dict(request, id=8))
        self.assertNotIn("unlinkedPO", read())
        src.reports["fabric_tracking"] = [dict(track, xsid=2)]
        with self.assertRaisesRegex(reader.Refusal, "identity"):
            read()

    def test_fabric_filter_does_not_leak_between_reports(self):
        with TemporaryDirectory() as base, patch.object(reader.ExactTransport.__bases__[0], "request") as call:
            for name in ("username", "password"):
                (Path(base) / name).write_text("SYNTHETIC")
            call.return_value = {"data": {"isOk": True, "jwtToken": "demo", "sessionId": "id"}}
            src = reader.Source(Path(base))
            call.return_value = {"reObj": {"isOk": True}, "dataCount": 0, "pageIndex": 0, "pageSize": 0,
                                 "dataList": '{"rows":[]}'}
            for name in ["fabric_cn", "fabric_export", "labor", "freight", "trim", "fabric"]:
                src.pair(name, "S")
                query = call.call_args.kwargs["body"]
                self.assertEqual(str(query["reportId"]), reader.EXTRA[name].report_id)
                filters = query["sqlCdtn"]["conditionList"]
                if name in reader.PICK:
                    self.assertEqual(filters[1]["fieldName"], "CKType")
                    self.assertEqual(filters[1]["compareValue"], reader.PICK[name])
                else:
                    self.assertEqual(len(filters), 1)


if __name__ == "__main__":
    unittest.main()
