from copy import deepcopy
from unittest import TestCase

from ainuoke_bridge.personal_tools import supplier_gap


class SupplierReview(TestCase):
    reason = "供方文字与主单有差异，请核对"

    def sample(self, scan, master):
        return {"scan": {"suppliers": [scan]},
                "api": {"matched": True, "records": [{"供应商": master}]}}

    def test_suggest_without_modifying_evidence(self):
        for scan, master, index in [
            ("示例锦纺织公司", "示例箴锦纺织公司", 2),
            ("甲乙石示例商行", "甲乙石碶示例商行", 3),
            ("测试供应公司", "新测试供应公司", 0),
            ("示例测试公", "示例测试公司", 5),
        ]:
            info = self.sample(scan, master)
            before = deepcopy(info)
            suggestion = supplier_gap(info, self.reason)
            self.assertEqual(suggestion["index"], index)
            self.assertIn("「" + master[index] + "」", suggestion["note"])
            self.assertEqual(info, before)

    def test_ambiguous_or_different_cause(self):
        for text in ("示例星星公司", "示例海公司", "示例星河有限公司",
                     "示例星A公司", "示例星公司", "示例星<公司"):
            self.assertIsNone(supplier_gap(self.sample("示例星公司", text), self.reason))
        info = self.sample("示例星公司", "示例星河公司")
        self.assertIsNone(supplier_gap(info, "合计金额未识别或与主单不符，请核对"))
        info["api"]["matched"] = False
        self.assertIsNone(supplier_gap(info, self.reason))
        info["api"]["matched"] = True
        info["scan"]["suppliers"].append("其他供方")
        self.assertIsNone(supplier_gap(info, self.reason))
