import copy
import json
import time
import unittest
from types import SimpleNamespace

from ainuoke_bridge.next_demands import next_demands
from ainuoke_bridge.pagination import PAGE_SIZE


class Transport:
    def __init__(self, change=None):
        self.calls = []
        self.change = change

    def request(self, **request):
        assert request['method'] == 'POST'
        body = request['body']
        query = body['sqlCdtn']
        report = body['reportId']
        self.calls.append((report, query['viewId']))
        cond, = query['conditionList']
        assert query['entId'] == query['targetId'] == report
        assert query['pageSize'] == PAGE_SIZE
        assert body['currentPage'] == query['pageIndex'] == 1
        assert (cond['fieldName'], cond['compareValue'], cond['compareType']) == ('ExpContractNo', 'SYN-01', 'is')
        row = dict(id=7, ExpContractNo='SYN-01', QtyUnit='米', SupplyType='厂供',
                   remark='领条', Price=77, creator='hidden', FSingleName='hidden')
        rows = [row]
        if self.change:
            self.change(rows, len(self.calls))
        return dict(reObj={'isOk': True}, reportId=report, pageIndex=0, pageSize=0,
                    dataCount=len(rows), dataList=json.dumps({'rows': rows}))


class TestNextDemands(unittest.TestCase):
    def setUp(self):
        self.data = dict(baseUrl='https://example.test', mode='catalog-contracts',
                         materialReport='6087051', contracts=['SYN-01'], password='never-written')
        self.owner = SimpleNamespace(valid=lambda: True, session=SimpleNamespace(jwt_token='test-only-token'))
        rows = [dict(values=dict(ExpContractNo='SYN-01', lx=k)) for k in ('面料','辅料')]
        read = dict(reportId='6087051', phase='primary', contract='SYN-01',
                    outcome='complete', pages=[dict(rows=rows)])
        self.capture = dict(result='complete', contractFailures={}, selectedContracts=['SYN-01'],
                            reads=[read], metrics=dict(sourceRows=100, reportRequests=10))

    def read(self, transport):
        return next_demands(self.data, self.capture, self.owner, time.monotonic(), transport)

    def test_bounded_views_and_minimal_fields(self):
        tr = Transport()
        fabric, trim = self.read(tr)
        self.assertEqual(tr.calls, [(6086257,5)] * 2 + [(6086259,4)] * 2)
        self.assertEqual(fabric['rows'][0]['remark'], '领条')
        self.assertNotIn('remark', trim['rows'][0])
        self.assertNotIn('hidden', str([fabric,trim]))
        self.assertNotIn('Price', str([fabric,trim]))

    def test_drift_duplicate_and_ownership_are_rejected(self):
        for change in (lambda rows,i: rows[0].update(QtyUnit='个' if i == 2 else '米'),
                       lambda rows,i: rows.append(copy.copy(rows[0])),
                       lambda rows,i: rows[0].update(ExpContractNo='SYN-010')):
            self.assertEqual(self.read(Transport(change)), [])

    def test_no_expansion_or_login(self):
        tr = Transport()
        self.capture['contractFailures'] = {'SYN-01': {}}
        self.assertEqual(self.read(tr), [])
        self.capture['contractFailures'] = {}
        self.capture['metrics']['reportRequests'] = 80
        self.assertEqual(self.read(tr), [])
        self.data['contracts'].append('SYN-02')
        with self.assertRaises(ValueError):
            self.read(tr)
        self.assertEqual(tr.calls, [])
