import os
import unittest
import uuid
from unittest.mock import patch

from ainuoke_bridge import session_worker
from ainuoke_bridge.capture_session import CaptureSession
from ainuoke_bridge.reliable_capture import collect_reliable
from tests.selected_source_fixture import FakeSelectedTransport, mutate_rows
from tests.test_next_window import DETAIL, DISCOVERY, CANONICAL


class OrderOnly(unittest.TestCase):
    def run_pair(self, mutate=None, role="public", total=1):
        peer = FakeSelectedTransport(mutate, total=2, detail_total=total)
        owner = CaptureSession()
        window = session_worker.NextWindow(str(uuid.uuid4()))
        with patch.dict(os.environ, WEAVEOPS_EDGE_ROLE=role), \
                patch("ainuoke_bridge.edge_guard.exact", side_effect=lambda u: u == DISCOVERY["baseUrl"]):
            def call(data, order=False):
                return collect_reliable(dict(data, transportPolicy="next-intranet-284-v1"), peer,
                                        session_owner=owner, next_window=window, order_only=order)
            self.assertEqual(call(DISCOVERY)["result"], "complete")
            result = call(DETAIL, True)
        return peer.calls, result

    def test_only_paired_colours_use_current_session(self):
        for count in (0, 2):
            calls, data = self.run_pair(total=count)
            self.assertEqual([r["body"].get("reportId") for r in calls], [None, 6086103, 6086103, 6087105, 6087105])
            for req in calls[-2:]:
                condition, = req["body"]["sqlCdtn"]["conditionList"]
                self.assertEqual((condition["fieldName"], condition["compareType"], condition["compareValue"]),
                                 ("BillNo", "is", CANONICAL))
            self.assertEqual(data["metrics"]["logins"], 0)
            self.assertEqual([r["phase"] for r in data["reads"]], ["primary", "verification"])
            self.assertEqual(data["contractFailures"], {})
        with self.assertRaisesRegex(ValueError, "invalid_order_scope"):
            self.run_pair(role="verify")

    def test_expiry_and_forbidden_never_login_or_renew(self):
        for status in (401, 403):
            def deny(report, page, payload):
                if report == 6087105:
                    payload.clear()
                    payload['reObj'] = dict(code=status)
            calls, data = self.run_pair(deny)
            self.assertEqual(data['failure']['code'], 'auth_expired')
            self.assertEqual(data['failure']['scope'], 'SOURCE')
            self.assertEqual([c['method'] for c in calls], ['GET', 'POST', 'POST', 'POST'])
            self.assertEqual(data['metrics']['authRenewals'], 0)

    def test_drift_is_local_foreign_contract_stops_source(self):
        for field, value in (("Size1", 41), ("BillNo", "SYN-SALES-2")):
            seen = 0

            def mutate(report, page, payload):
                nonlocal seen
                if report == 6087105:
                    seen += 1
                    if seen == 2:
                        mutate_rows(payload, lambda rows: rows[0].update({field: value}))
            _, data = self.run_pair(mutate)
            if field == "Size1":
                self.assertEqual(data["contractFailures"][CANONICAL]["code"], "report_content_changed")
                self.assertEqual(data["result"], "complete")
            else:
                self.assertEqual(data["failure"]["scope"], "SOURCE")
