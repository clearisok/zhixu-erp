"""No assistant installation or ERP access needed for the PP boundary tests."""
import os
import sys
import time
import unittest
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

from ainuoke_bridge import edge_guard, edge_payment, payment_check, payment_source


class PaymentTests(unittest.TestCase):
    def test_complete_number_preserves_zeroes(self):
        for number in ("PP0", "PP0000001", "PP00000001", "PP000000001", "PP"+"0"*78):
            self.assertTrue(payment_source.valid_pp(number))
        for number in (None, 42, ["PP7"], "PP", "pp123", "PP0001 ", " PP01", "PP0\n", "PP０",
                       "PP01,PP02", "PP01/PP02", "PP"+"0"*79):
            self.assertFalse(payment_source.valid_pp(number))

    def test_paid_and_vat_allocations_are_independent(self):
        rows = [dict(contract="M0000001", valid=True, declaration="D", item=str(i), qty="1",
                     paid=pay, amount=base) for i, pay, base in ((1,"0.09","0.10"),(2,"0.21","0.20"))]
        vat = [dict(r, numbers=["00000001"]) for r in reversed(rows)]
        issues = []
        def issue(*args):
            issues.append(args)
        def compare():
            issues.clear()
            with patch.dict(sys.modules, erp=SimpleNamespace(decimal=Decimal, Stop=ValueError)):
                return payment_check.allocations(rows, vat, Decimal(".30"), issue)
        self.assertEqual(compare(), "0.30")
        self.assertFalse(issues)
        self.assertEqual([r["numbers"] for r in rows], [["00000001"], ["00000001"]])
        # Identical grand total is insufficient, as is an equal amount on a different item.
        vat[0]["amount"], vat[1]["amount"] = "0.10", "0.20"
        compare()
        self.assertEqual([i[-1] for i in issues], [[1], [2]])
        vat[0]["declaration"] = "X"
        rows[1]["paid"] = ""
        self.assertIsNone(compare())
        self.assertTrue(any(i[0] == "line" for i in issues))
        self.assertTrue(any(i[1] == "X / 2" for i in issues))

    def test_private_reader_refuses_extra_fields_replayed_and_foreign_tickets(self):
        base = "http://example.invalid"
        owner = SimpleNamespace(valid=lambda: True, identity=(base, "example", "unused"))
        packet = SimpleNamespace(ticket="f"*48, seq=3, pp="PP01", expires=time.monotonic()+10)
        with (patch.dict(os.environ, {edge_guard.ROLE:"personal"}),
              patch.object(edge_guard, "origin", return_value=base),
              patch.object(edge_payment, "_engine") as engine):
            for op, args, key in [
                ("payment-open", {"pp":"PP1","path":"/not-allowed"}, "A"),
                ("payment-open", {"pp":"PP1*"}, "A"),
                ("payment-next", {"ticket":"f"*48, "seq":3}, "B"),
                ("payment-next", {"ticket":"f"*48, "seq":2}, "A"),
                ("payment-next", {"ticket":"a"*48, "seq":3}, "A"),
                ("payment-next", {"ticket":"f"*48, "seq":3,"fileId":7}, "A"),
            ]:
                with self.assertRaises(ValueError):
                    edge_payment.read({"A": packet}, owner, key, op, args, 20, None)
            engine.assert_not_called()
        read = edge_payment.PaymentRead(owner, "PP1", 20, None)
        read.pending = ("GET", "/fixed", {})
        with self.assertRaises(ValueError):
            read.consume("POST", "/fixed", {})
        self.assertEqual(read.consume("GET", "/fixed", {}), "personal-payment")
        with self.assertRaises(ValueError):
            read.consume("GET", "/fixed", {})
