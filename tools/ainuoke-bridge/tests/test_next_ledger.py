import json
import time
import unittest
from types import SimpleNamespace
from ainuoke_bridge.next_ledger import allowed, read_ledger
from ainuoke_bridge.next_logistics import transport_problem
from ainuoke_bridge.server_source import transport_failure
from ssl import SSLError


class LedgerScope(unittest.TestCase):
    def test_material_garment_columns_without_pricing_or_extra_reads(self):
        values = self.run_pair(['A0'], lambda r, n: r.update(
            StyleColor='A', StyleColorcy='B', Num=0.5, Lost=0), report='6087051')
        row = dict(zip(values['fields'], values['rows'][0]))
        self.assertEqual([row[k] for k in ('StyleColor', 'StyleColorcy', 'Num', 'Lost')], ['A', 'B', 0.5, 0])
        self.assertNotIn('Price', row)
        self.assertNotIn('operator', row)
        self.assertEqual(self.calls, 2)
        for report in ('6086257', '6086259'):
            values = self.run_pair(['A0'], lambda r, n: r.update(Num=2, Lost=5), report=report)
            detail = dict(zip(values['fields'], values['rows'][0]))
            self.assertEqual((detail['Num'], detail['Lost']), (2, 5))
            self.assertNotIn('Price', detail)
            self.assertEqual(self.calls, 2)

    def run_pair(self, ids, mutate=lambda entry, call: None, report='6086257', *,
                 numbers=None, styles=None, empty=False, valid=True, elapsed=0):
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
            self.assertTrue(all(c['compareType'] == 'is' for c in sql['conditionList']))
            self.assertLessEqual(len(keys), 48)
            self.groups.append(keys)
            column = sql['conditionList'][0]['fieldName']
            rows = [dict({column: k}, id=7, remark='sample', Price=999, operator='private')
                    for k in keys]
            mutate(rows[0], self.calls)
            if empty:
                rows.clear()
            return dict(reObj={'isOk': True}, reportId=int(report), dataCount=len(rows),
                        pageIndex=1, pageSize=750, dataList=json.dumps({'rows': rows}))

        return read_ledger(dict(report=report, contracts=ids),
                           {'A' + str(i): {'style'} if styles is None else styles for i in range(49)},
                           dict(baseUrl='https://example.test', password='private'),
                           SimpleNamespace(stopped=False, valid=lambda: valid,
                                           session=SimpleNamespace(jwt_token='session-fixture')),
                           time.monotonic() - elapsed, SimpleNamespace(request=request), trace=self.trace, numbers=numbers)

    def test_exact_source_keys_logical_join_and_group_ownership(self):
        numbers = {'A' + str(i): ' ａ ' + str(i) + ' ' for i in range(49)}
        keys = sorted(numbers)
        for report in ('6087051', '6086257', '6086259', '6087047', '6086930'):
            values = self.run_pair(keys, report=report, numbers=numbers)
            raw = [numbers[k] for k in keys]
            self.assertEqual(self.groups, [raw[:48]] * 2 + [raw[48:]] * 2)
            self.assertEqual([row[0] for row in values['rows']], keys)
        other_group = self.run_pair(keys, lambda r, n: r.update(ExpContractNo=numbers[keys[-1]]),
                                    numbers=numbers)
        self.assertEqual(other_group, {'problem': 'logistics_ledger_identity'})
        self.assertEqual(self.calls, 1)
        for malformed in ({}, {'A0': 'A1'}):
            with self.assertRaisesRegex(ValueError, 'ledger_scope'):
                self.run_pair(['A0'], numbers=malformed)
            self.assertFalse(self.groups)

    def test_normalization_never_masks_changing_or_colliding_source_rows(self):
        changed = self.run_pair(['A0'], lambda r, n: r.update(ExpContractNo='A0' if n % 2 else 'Ａ0'),
                                numbers={'A0': 'Ａ0'})
        self.assertEqual(changed, dict(problem='logistics_ledger_changed'))
        collision = self.run_pair(['A0', 'A1'], lambda r, n: r.update(ExpContractNo='a1'),
                                  numbers={'A0': 'ａ0', 'A1': 'Ａ1'})
        self.assertEqual(collision, dict(problem='logistics_ledger_identity'))

    def test_bad_business_keys_empty_and_missing_id_are_report_scoped(self):
        for styles in (set(), {'  '}, {'x' * 121}, {'X', ' '}, {'X', 'Y' * 121}):
            self.assertEqual(self.run_pair(['A0'], report='6086875', styles=styles),
                             dict(problem='logistics_ledger_key'))
            self.assertEqual(self.calls, 0)
        for value in (None, '', ' ', 0, False):
            self.assertEqual(self.run_pair(['A0'], lambda r, n: r.update(id=value)),
                             dict(problem='logistics_ledger_missing_id'))
        self.assertEqual(self.run_pair(['A0'], lambda r, n: r.update(ExpContractNo=' ')),
                         dict(problem='logistics_ledger_key'))
        self.assertEqual(self.run_pair(['A0'], lambda r, n: r.update(ExpContractNo='other', id=None)),
                         dict(problem='logistics_ledger_identity'))
        self.assertEqual(self.run_pair(['A0'], empty=True), dict(problem='logistics_ledger_empty'))
        self.assertEqual(self.calls, 2)
        self.assertEqual(self.run_pair(['A0'], elapsed=301), dict(problem='selected_source_timeout'))
        self.assertEqual(self.calls, 0)
        self.assertEqual(self.run_pair(['A0'], valid=False), dict(problem='auth_expired'))
        self.assertEqual(self.calls, 0)

    def test_missing_id_under_verified_bill_requires_matching_raw_passes(self):
        numbers = {'A0': 'a0', 'A1': 'a1'}
        result = self.run_pair(list(numbers), lambda r, n: r.update(id=None), numbers=numbers)
        self.assertEqual([row[:2] for row in result['rows']], [['A0', None], ['A1', 7]])
        self.assertEqual(self.calls, 2)
        drift = self.run_pair(list(numbers), lambda r, n: r.update(id=None if n % 2 else 7), numbers=numbers)
        self.assertEqual(drift, dict(problem='logistics_ledger_changed'))
        foreign = self.run_pair(list(numbers), lambda r, n: r.update(id=None, ExpContractNo="OTHER"), numbers=numbers)
        self.assertEqual(foreign, dict(problem='logistics_ledger_identity'))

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
