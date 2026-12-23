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
    def test_exact_business_and_factory_scope(self):
        src = FakeSource()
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


if __name__ == "__main__":
    unittest.main()
