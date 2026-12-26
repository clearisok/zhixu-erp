import json
import time
import unittest
from types import SimpleNamespace
from ainuoke_bridge.next_logistics import read_pair


class TestNextLogistics(unittest.TestCase):
    def read(self, report, mutate=lambda v, n: None):
        count = 0

        def request(**args):
            nonlocal count
            count += 1
            self.assertEqual(args['method'], 'POST')
            expected = {'materials': 6087051, 'invoices': 6087119, 'declarations': 6086020}[report]
            self.assertEqual(args['body']['reportId'], expected)
            row = dict(ExpContractNo='SYN-1', id=52, lx='面料', ckbillno='OUT',
                       invoiceno='X-A', BillNo='DECL-1', InvoiceNo='X-A', cybillno='SHIP', Price=55, note='private')
            val = dict(reObj={'isOk': True}, reportId=expected, dataCount=1,
                       pageIndex=0, pageSize=0, dataList=json.dumps({'rows': [row]}))
            mutate(val, count)
            return val

        return read_pair(report, dict(baseUrl='https://example.test', password='private'),
                         SimpleNamespace(stopped=False, valid=lambda: True,
                                         session=SimpleNamespace(jwt_token='session-fixture')),
                         time.monotonic(), SimpleNamespace(request=request))

    def test_permission_denial_without_report_id_still_stops(self):
        def denied(value, n):
            self.assertEqual(n, 1)
            value.clear()
            value.update(reObj=dict(code=403))
        self.assertEqual(self.read('invoices', denied), dict(problem='auth_expired'))

    def test_fixed_report_and_fields(self):
        for name in ('materials', 'invoices'):
            value = self.read(name)
            self.assertEqual(len(value['rows']), 1)
            self.assertNotIn('Price', value['fields'])
            self.assertNotIn('private', json.dumps(value))

    def test_declaration_identity_and_two_pass_projection(self):
        actual = self.read("declarations")
        self.assertEqual(actual, dict(report="6086020", fields=["BillNo", "InvoiceNo"],
                                      rows=[["DECL-1", "X-A"]]))
        for rows in [[dict(BillNo="1", InvoiceNo=None)],
                     [dict(BillNo="1", InvoiceNo="X"), dict(BillNo="1", InvoiceNo="Y")]]:
            bad = self.read("declarations", lambda v, n: v.update(
                dataCount=len(rows), dataList=json.dumps(dict(rows=rows))))
            self.assertEqual(bad, dict(problem="logistics_identity"))
        changed = self.read("declarations", lambda v, n: v.update(
            dataList=v['dataList'].replace('X-A', 'X-B')) if n == 2 else None)
        self.assertEqual(changed, dict(problem="logistics_changed"))

    def test_refuses_wrong_response_or_incomplete_page(self):
        for change in [dict(reportId=0), dict(dataCount=3), dict(pageIndex=2)]:
            self.assertIn('problem', self.read('materials', lambda v, n: v.update(change)))

    def test_reject_second_pass_and_secret(self):
        def mutate(value, n):
            if n == 2:
                value['dataList'] = value['dataList'].replace('OUT', 'DIFFERENT')
        self.assertEqual(self.read('invoices', mutate)['problem'], 'logistics_changed')
        refused = self.read('invoices', lambda v, n: v.update(dataList=v['dataList'].replace('OUT', 'private')))
        self.assertEqual(list(refused), ['problem'])
