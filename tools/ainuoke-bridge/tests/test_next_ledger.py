import json
import time
import unittest
from types import SimpleNamespace
from ainuoke_bridge.next_ledger import allowed, read_ledger
from ainuoke_bridge.next_logistics import transport_problem
from ainuoke_bridge.server_source import transport_failure
from ssl import SSLError


class LedgerScope(unittest.TestCase):
    def run_pair(self, ids, mutate=lambda entry, call: None, report='6086257'):
        self.calls = 0
        self.trace = {}
        self.groups = []

        def request(**args):
            self.calls += 1
            self.assertEqual(args['method'], 'POST')
            req = args['body']
            self.assertEqual(req['reportId'], int(report))
            sql = req['sqlCdtn']
            keys = [c['compareValue'] for c in sql['conditionList']]
            self.assertLessEqual(len(keys), 48)
            self.groups.append(keys)
            rows = [dict(ExpContractNo=k, id=7, remark='sample', Price=999, operator='private')
                    for k in keys]
            mutate(rows[0], self.calls)
            return dict(reObj={'isOk': True}, reportId=int(report), dataCount=len(rows),
                        pageIndex=1, pageSize=750, dataList=json.dumps({'rows': rows}))

        return read_ledger(dict(report=report, contracts=ids),
                           {'A' + str(i): {'style'} for i in range(49)},
                           dict(baseUrl='https://example.test', password='private'),
                           SimpleNamespace(stopped=False, valid=lambda: True,
                                           session=SimpleNamespace(jwt_token='session-fixture')),
                           time.monotonic(), SimpleNamespace(request=request), trace=self.trace)

    def test_transport_retry_does_not_include_auth_or_tls(self):
        for error in (transport_failure(TimeoutError()), transport_failure(ConnectionResetError()),
                      transport_failure(None, 429), transport_failure(None, 503)):
            self.assertEqual(transport_problem(error), 'logistics_transport')
        for status in (401, 403):
            self.assertEqual(transport_problem(transport_failure(None, status)), 'auth_expired')
        self.assertEqual(transport_problem(transport_failure(SSLError())), 'source_tls_untrusted')
        self.assertIsNone(transport_problem(transport_failure(None, 400)))
        self.assertIsNone(transport_problem(ValueError('timeout')))

    def test_group_retries_keep_exact_scope_and_surface_exhausted_timeouts(self):
        def interrupt(row, n):
            if n == 1:
                raise transport_failure(ConnectionResetError())
        keys = ['A0', 'A1', 'A2']
        self.assertEqual(len(self.run_pair(keys, interrupt)['rows']), 3)
        self.assertEqual(self.groups, [keys] * 3)
        def outage(row, n):
            raise transport_failure(TimeoutError())
        self.assertEqual(self.run_pair(keys, outage), dict(problem='logistics_transport'))
        self.assertEqual(self.groups, [keys] * 3)
        self.assertEqual(self.trace, dict(page=1, pageSize=750, group=1))

    def test_hard_transport_stop_before_retry(self):
        def reject_tls(row, n):
            raise transport_failure(SSLError())
        self.assertEqual(self.run_pair(['A0', 'A1'], reject_tls), dict(problem='source_tls_untrusted'))
        self.assertEqual(self.calls, 1)

    def test_primary_controls_contracts_and_style_keys(self):
        self.assertEqual(allowed({'report': '6087051', 'fields': ['ExpContractNo', 'insideorderno'],
                                  'rows': [['A', 'A-1'], ['A', 'A-1'], ['A', 'A']]}),
                         {'A': {'A-1', 'A'}})
        self.assertFalse(allowed({'problem': 'logistics_changed'}))
        for keys in ([], ['other'], ['A0', 'A0']):
            with self.assertRaisesRegex(ValueError, 'ledger_scope'):
                self.run_pair(keys)
            self.assertEqual(self.calls, 0)
        with self.assertRaisesRegex(ValueError, 'ledger_scope'):
            self.run_pair(['A1'], report='9001')

    def test_windows_must_be_paired_and_minimal(self):
        res = self.run_pair(['A' + str(i) for i in range(49)])
        self.assertEqual(self.calls, 4)
        self.assertEqual(self.trace, dict(page=1, pageSize=750, group=2))
        self.assertEqual(len(res['rows']), 49)
        self.assertNotIn('private', json.dumps(res))
        self.assertNotIn('Price', res['fields'])

    def test_foreign_or_changing_rows_are_not_published(self):
        foreign = self.run_pair(['A0'], lambda r, i: r.update(ExpContractNo='outside'))
        self.assertEqual(foreign, {'problem': 'logistics_ledger_identity'})
        self.assertEqual(self.calls, 1)
        changed = self.run_pair(['A0'], lambda r, i: r.update(id=i))
        self.assertEqual(changed, {'problem': 'logistics_ledger_changed'})
        self.assertEqual(self.calls, 4)
        leak = self.run_pair(['A0'], lambda r, i: r.update(remark='private'))
        self.assertIn('problem', leak)
        self.assertNotIn('private', json.dumps(leak))
