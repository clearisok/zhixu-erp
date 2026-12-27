"""Offline Next IPC tests using the real SDK and an in-memory HTTP peer."""
import io
import json
import sys
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import patch

from ainuoke_bridge import session_worker
from ainuoke_bridge.capture_session import CaptureSession
from ainuoke_bridge.reliable_capture import collect_reliable
from ainuoke_bridge.server_source import ProtectedTransport
from tests.selected_source_fixture import FakeSelectedTransport, mutate_rows

CANONICAL = 'SYN-SALES-1'
RAW = ' ｓｙｎ-Ｓa lｅｓ-１ '
DISCOVERY = dict(baseUrl='https://example.invalid', username='synthetic', password='private-example',
                 mode='catalog-discovery', contracts=[])
DETAIL = dict(DISCOVERY, mode='catalog-contracts', materialReport='6087051', contracts=[CANONICAL])


class TestNextWindow(unittest.TestCase):
    def run_worker(self, mutate=None):
        key = str(uuid.uuid4())
        requests = [
            dict(DISCOVERY, nextWindow=key),
            dict(DETAIL, nextWindow=key, nextDemands=True),
            dict(DISCOVERY, nextLogistics='materials', nextLedger=dict(report='6087051', contracts=[CANONICAL])),
            dict(DISCOVERY, nextLogistics='materials', nextLedger=dict(report='6086259', contracts=[CANONICAL])),
        ]

        def change(report, page, payload):
            if not report:
                return
            payload['reportId'] = report
            def project(rows):
                for row in rows:
                    row['BillNo' if report in (6086103, 6087105) else 'ExpContractNo'] = RAW
                    if report == 6086259:
                        row['id'] = 42
            mutate_rows(payload, project)
            if mutate:
                mutate(report, payload)

        transport = FakeSelectedTransport(change, total=1)
        lines = ''.join(json.dumps(dict(r, capturePolicy='integrity-v2')) + '\n' for r in requests)
        sink = io.StringIO()
        with patch.object(ProtectedTransport, 'request', side_effect=transport.request), \
                patch.object(sys, 'stdin', SimpleNamespace(buffer=io.BytesIO(lines.encode()))), \
                patch.object(sys, 'stdout', sink):
            self.assertEqual(session_worker.main(), 0)
        self.assertNotIn('synthetic-token', sink.getvalue())
        self.assertNotIn(DISCOVERY['password'], sink.getvalue())
        self.assertEqual(sum(r['method'] == 'GET' for r in transport.calls), 1)
        self.calls = transport.calls
        return [json.loads(frame) for frame in sink.getvalue().splitlines()]

    def test_wire_spelling_and_canonical_keys_are_separate(self):
        directory, detail, materials, ledger = self.run_worker()
        self.assertEqual(directory['capture']['result'], 'complete')
        self.assertEqual(detail['capture']['contractFailures'], {})
        for read in detail['capture']['reads']:
            self.assertEqual(read['queryContext'], dict(salesContractNo=CANONICAL))
            field = 'BillNo' if read['reportId'] == '6087105' else 'ExpContractNo'
            self.assertEqual(read['pages'][0]['rows'][0]['values'][field], RAW)
        self.assertEqual(detail['nextDemands'][0]['rows'][0]['ExpContractNo'], CANONICAL)
        for report in (materials, ledger):
            self.assertEqual(report['logistics']['rows'][0][0], CANONICAL)
        conditions = [r['body']['sqlCdtn']['conditionList'] for r in self.calls
                      if r['method'] == 'POST' and r['body']['reportId'] != 6086103]
        self.assertEqual(len(conditions), 10)
        for condition, in conditions:
            self.assertEqual((condition['compareValue'], condition['compareType']), (RAW, 'is'))

    def test_bom_is_a_logical_space_but_wire_and_raw_evidence_stay_exact(self):
        with patch(__name__ + '.RAW', 'ＳＹＮ-\ufeffSALES-1'):
            self.test_wire_spelling_and_canonical_keys_are_separate()
        from ainuoke_bridge.selected_source_once import next_contract_no
        self.assertEqual(next_contract_no('x\u0085y\u001cz'), 'X\u0085Y\u001cZ')
        self.assertEqual(next_contract_no(' x \ufeff \u3000 y\r\n'), 'XY')

    def test_oversized_wire_key_charges_no_request_and_next_peer_succeeds(self):
        for size in [120, 121]:
            raw = 'SYN-' + ' ' * (size - len(CANONICAL)) + 'SALES-1'
            def change(report, page, payload):
                if report == 6086103:
                    mutate_rows(payload, lambda rows: rows[0].update(BillNo=raw))
            peer = FakeSelectedTransport(change, total=2)
            owner = CaptureSession()
            window = session_worker.NextWindow(str(uuid.uuid4()))
            def call(request):
                return collect_reliable(request, peer, session_owner=owner, next_window=window)
            call(DISCOVERY)
            result = call(DETAIL)
            self.assertIsNone(result['failure'])
            if size == 120:
                self.assertEqual(result['contractFailures'], {})
                self.assertEqual(result['metrics']['httpAttempts'], 4)
            else:
                self.assertEqual(result['contractFailures'][CANONICAL]['code'], 'report_contract_key')
                self.assertEqual(result['metrics']['httpAttempts'], 0)
                self.assertFalse(result['reads'])
                self.assertEqual(len(peer.calls), 3)
            other = call(dict(DETAIL, contracts=['SYN-SALES-2']))
            self.assertIsNone(other['failure'])
            self.assertFalse(other['contractFailures'])
            self.assertFalse(owner.stopped)

    def test_nonempty_foreign_ids_and_denied_supplement_stop_before_freight(self):
        for target, field in ((6087105, 'BillNo'), (6087051, 'ExpContractNo'), (6086259, 'ExpContractNo')):
            def foreign(report, payload):
                if report == target:
                    mutate_rows(payload, lambda rows: rows[0].update({field: 'SYN-SALES-2'}))
            _, detail = self.run_worker(foreign)
            self.assertEqual(detail['capture']['failure']['scope'], 'SOURCE')
            self.assertIn(detail['capture']['failure']['code'], ('selected_source_query_refused', 'source_scope_mismatch'))
            self.assertEqual(detail['nextDemands'], [])
        def deny(report, payload):
            if report == 6086259:
                payload.clear()
                payload['reObj'] = dict(code=403)
        _, detail = self.run_worker(deny)
        self.assertEqual(detail['capture']['failure']['code'], 'auth_expired')

    def test_empty_material_contract_is_held_without_ending_the_session(self):
        count = 0
        def empty(report, payload):
            nonlocal count
            if report == 6087051:
                count += 1
                if count <= 2:
                    payload.update(dataCount=0, dataList=json.dumps(dict(rows=[])))
        _, detail, materials, ledger = self.run_worker(empty)
        self.assertEqual(detail['capture']['contractFailures'][CANONICAL]['code'], 'report_material_empty')
        self.assertEqual(detail['nextDemands'], [])
        self.assertTrue(materials['logistics']['rows'])
        self.assertTrue(ledger['logistics']['rows'])

    def test_blank_bill_only_holds_one_contract_but_does_not_mask_a_foreign_reference(self):
        for missing in (None, '', '  ', '\ufeff'):
            count = 0
            def incomplete(report, payload):
                nonlocal count
                if report == 6087051:
                    count += 1
                    if count == 1:
                        mutate_rows(payload, lambda rows: rows[0].update(ExpContractNo=missing))
            _, detail, _, _ = self.run_worker(incomplete)
            fault = detail['capture']['contractFailures'][CANONICAL]
            self.assertEqual((fault['code'], fault['scope']), ('report_contract_missing', 'CONTRACT'))
            self.assertEqual(detail['nextDemands'], [])
        def crossed(report, payload):
            if report == 6087051:
                mutate_rows(payload, lambda rows: rows[0].update(ExpContractNo=None, ExpContractID='99'))
        _, detail = self.run_worker(crossed)
        self.assertEqual(detail['capture']['failure']['code'], 'source_scope_mismatch')

    def test_equal_numeric_business_values_keep_the_same_window(self):
        window = session_worker.NextWindow(str(uuid.uuid4()))
        def pages(qty):
            return [dict(rows=[dict(values=dict(id=1, BillNo=RAW, Num=qty))])]
        window.remember(pages(1), pages(1.0), CaptureSession(), 0)
        self.assertEqual(window.numbers, {CANONICAL: RAW})
        for changed in ('1', 1.5, True):
            window.remember(pages(1), pages(changed), CaptureSession(), 0)
            self.assertEqual(window.numbers, {})

    def test_collision_or_changed_pair_cannot_authorize_read(self):
        window = session_worker.NextWindow(str(uuid.uuid4()))
        owner = CaptureSession()
        def pages(keys):
            return [dict(rows=[dict(values=dict(id=i, BillNo=k)) for i, k in keys])]
        before = pages([('1', RAW)])
        for bad in (pages([('1', 'SYN-\ufeffSALES-1'), ('2', CANONICAL)]), pages([('1', RAW), ('2', CANONICAL)]), pages([('１', RAW), ('1', 'OTHER')])):
            window.remember(bad, bad, owner, 0)
            self.assertEqual(window.numbers, {})
        window.remember(before, before, owner, 0)
        self.assertEqual(window.numbers, {CANONICAL: RAW})
        window.remember(before, pages([('1', CANONICAL)]), owner, 0)
        self.assertEqual(window.numbers, {})

    def test_expired_directory_token_and_unbound_key_do_not_login(self):
        for case, expected in [('directory', 'next_directory_expired'), ('token', 'auth_expired'),
                               ('outside', 'selected_source_scope_mismatch')]:
            peer = FakeSelectedTransport(total=1)
            owner = CaptureSession()
            window = session_worker.NextWindow(str(uuid.uuid4()))
            collect_reliable(DISCOVERY, peer, clock=lambda: 0, session_owner=owner, next_window=window)
            if case == 'token':
                owner.expires = 0
            data = dict(DETAIL, contracts=['SYN-SALES-2']) if case == 'outside' else DETAIL
            result = collect_reliable(data, peer, clock=lambda: 601 if case == 'directory' else 1,
                                      session_owner=owner, next_window=window)
            self.assertEqual(result['failure']['code'], expected)
            self.assertEqual(result['metrics']['httpAttempts'], 0)
            self.assertEqual(len(peer.calls), 3)

    def test_second_page_capacity_rejection_keeps_its_own_evidence(self):
        def grow(report, page, payload):
            if report and page == 2:
                payload['dataCount'] = 1401
        window = session_worker.NextWindow(str(uuid.uuid4()))
        result = collect_reliable(DISCOVERY, FakeSelectedTransport(grow, total=1400),
                                  session_owner=CaptureSession(), next_window=window)
        self.assertEqual(result['failure']['code'], 'selected_source_row_limit')
        read, = result['reads']
        self.assertEqual(len(read['pages']), 1)
        self.assertEqual(read['rejectedResponse']['page'], 2)
        self.assertEqual(read['rejectedResponse']['total'], 1401)
        self.assertEqual(len(read['rejectedResponse']['rows']), 400)
        self.assertEqual(window.numbers, {})
