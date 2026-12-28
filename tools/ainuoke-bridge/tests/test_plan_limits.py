import json
import unittest
from decimal import Decimal as D
from itertools import product

from ainuoke_bridge.plan_limits import AllocationError, _shares, bounded_trial, parse_rule


class PlanLimitsTest(unittest.TestCase):
    def test_trusted_decimal_parameters_are_required(self):
        rule = dict(version=7, exchangeRate="6.7", taxFactor="1.13", upliftFactor="1.02")
        self.assertEqual(parse_rule(json.dumps(rule)), (7, D("7.72242")))
        for header in [None, "", "{}", "[]", "broken"]:
            with self.assertRaises(ValueError):
                parse_rule(header)
        for change in [
            dict(exchangeRate="0"), dict(exchangeRate="1000"), dict(exchangeRate=7),
            dict(exchangeRate="1e2"), dict(taxFactor="0.9"), dict(upliftFactor="2.1"),
            dict(upliftFactor="1.0000001"), dict(version=-1), dict(version=False),
            dict(override=True),
        ]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                parse_rule(json.dumps({**rule, **change}))

    def test_second_cap_binds_after_redistribution(self):
        # Equal originals. The second item only reaches its cap after limiting the first.
        goods = {"a": (100, 75), "b": (100, 104), "c": (100, 200)}
        self.assertEqual(_shares(goods, 300), {"a": 75, "b": 104, "c": 121})
        self.assertEqual(_shares(goods, 379), {"a": 75, "b": 104, "c": 200})
        with self.assertRaisesRegex(AllocationError, "1.21 元"):
            _shares(goods, 500)

    def test_rounding_and_minimum_cent(self):
        goods = {"first": (5, 10), "second": (5, 10), "third": (2, 10)}
        self.assertEqual(_shares(goods, 6), {"first": 3, "second": 2, "third": 1})
        goods = {"small": (1, 2), "fixed": (10, 1), "large": (900, 1000)}
        self.assertEqual(_shares(goods, 8), {"small": 1, "fixed": 1, "large": 6})
        with self.assertRaisesRegex(AllocationError, "至少"):
            _shares(goods, 2)
        with self.assertRaisesRegex(AllocationError, "不足"):
            _shares({"a": (1, 0)}, 1)

    def test_every_feasible_amount_respects_the_bounds(self):
        for caps in product((1, 3, 8), repeat=3):
            goods = dict(enumerate(zip((1, 4, 20), caps)))
            for goal in range(len(goods), sum(caps) + 1):
                amounts = _shares(goods, goal)
                self.assertEqual(sum(amounts.values()), goal)
                self.assertTrue(all(1 <= amounts[i] <= cap for i, cap in enumerate(caps)))

    def test_selected_eligible_goods_only(self):
        def line(key, original, cap, fee=False):
            return dict(id=key, original=original, cap=cap, fee=fee)

        groups = {
            "one": dict(issue="", conflicts=[], lines=[
                line("a", "10", "8.50"), line("fee", "1.25", "", True),
            ]),
            "two": dict(issue="", conflicts=[], lines=[
                line("b", "10", "15"), line("c", "20", "30"),
            ]),
            "domestic": dict(issue="", conflicts=["mismatch"], lines=[
                line("d", "4", "30"), line("e", "1", "10"),
            ]),
            "sample": dict(issue="", conflicts=["sample"], lines=[line("f", "2.00", "")]),
            "outside": dict(issue="", conflicts=[], lines=[line("g", "5", "60")]),
        }
        selected = {"one", "two", "domestic", "sample"}
        self.assertEqual(bounded_trial(groups, selected, D("47.65")), {
            "a": D("8.50"), "b": D("10.30"), "c": D("20.60"), "fee": D("1.25"),
            "d": D("4.00"), "e": D("1.00"), "f": D("2.00"),
        })
        with self.assertRaisesRegex(AllocationError, "0.01 元"):
            bounded_trial(groups, selected, D("61.76"))
        with self.assertRaisesRegex(AllocationError, "没有可分摊"):
            bounded_trial(groups, {"sample", "domestic"}, D("4"))
