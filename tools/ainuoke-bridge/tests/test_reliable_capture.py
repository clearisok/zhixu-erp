import json
import unittest
from ainuoke_bridge.reliable_capture import collect_reliable
from ainuoke_bridge.ainuoke_client import NetworkAinuokeError
from tests.selected_source_fixture import FakeSelectedTransport, mutate_rows

CONFIG={'baseUrl':'https://example.invalid','username':'synthetic','password':'never-reflect-private',
        'mode':'catalog-contracts','contracts':['SYN-SALES-1'],'materialReport':'6087051'}


class MaterialTransport(FakeSelectedTransport):
    """Keep colour rows small while exercising the real SDK's material paging."""
    def request(self, **request):
        original=self.detail_total
        if request.get('method')=='POST' and request['body']['reportId']==6087105:
            self.detail_total=0
        try: return super().request(**request)
        finally:self.detail_total=original


class ReliableCaptureTest(unittest.TestCase):
    def capture(self, total=1, mutate=None, contracts=1, **options):
        transport=MaterialTransport(mutate,total=max(3,contracts),detail_total=total)
        result=collect_reliable({**CONFIG,'contracts':[f'SYN-SALES-{i}' for i in range(1,contracts+1)]},transport=transport,**options)
        return result,transport

    def test_empty_and_capacity_boundaries_are_not_mistaken_for_proof(self):
        for total in (0,50,51,499,500,501,1000,1001):
            with self.subTest(total=total):
                result,transport=self.capture(total)
                self.assertEqual(result['result'],'complete',result.get('failure'))
                if total<=500:self.assertEqual(result['contractFailures'],{})
                else:
                    fault=result['contractFailures']['SYN-SALES-1']
                    self.assertEqual(fault['code'],'selected_source_row_limit' if total>1000 else 'report_identity_unproven')
                    self.assertNotEqual(fault['scope'],'SOURCE')
                self.assertTrue(all(r['body']['sqlCdtn']['pageSize']==500 for r in transport.calls if r['method']=='POST'))
                self.assertLessEqual(result['metrics']['reportRequests'],80)

    def test_server_rejecting_500_preserves_expected_actual_and_response(self):
        def mutate(report,page,payload):
            if report==6087051:payload['pageSize']=50
        result,_=self.capture(10,mutate)
        fault=result['contractFailures']['SYN-SALES-1']
        self.assertEqual(fault['code'],'report_schema_invalid')
        self.assertEqual(fault['ruleId'],'REPORT.REQUESTED_PAGINATION')
        self.assertEqual(fault['expected']['pageSize'],500)
        self.assertEqual(fault['actual']['pageSize'],50)
        failed=next(r for r in result['reads'] if r['outcome']=='failed')
        self.assertEqual(len(failed['rejectedResponse']['rows']),10)

    def test_silent_truncation_fails_even_when_total_and_http_look_successful(self):
        def mutate(report,page,payload):
            if report==6087051:mutate_rows(payload,lambda rows:rows.__delitem__(slice(50,None)))
        result,_=self.capture(164,mutate)
        fault=result['contractFailures']['SYN-SALES-1']
        self.assertEqual(fault['ruleId'],'REPORT.EXACT_PAGE')
        self.assertEqual(fault['actual']['rows'],50)
        self.assertEqual(fault['expected']['rows'],164)
        self.assertEqual(len(next(r for r in result['reads'] if r['outcome']=='failed')['pages'][0]['rows']),50)

    def test_order_only_change_keeps_all_identical_legitimate_rows(self):
        seen=0
        def mutate(report,page,payload):
            nonlocal seen
            if report!=6087051:return
            seen+=1
            def change(rows):
                rows[1]=dict(rows[0])
                if seen==2:rows.reverse()
            mutate_rows(payload,change)
        result,_=self.capture(4,mutate)
        self.assertEqual(result['contractFailures'],{})
        reads=[r for r in result['reads'] if r['reportId']=='6087051']
        self.assertEqual(len(reads[0]['pages'][0]['rows']),4)
        self.assertEqual(reads[0]['pages'][0]['rows'][0],reads[0]['pages'][0]['rows'][1])
        self.assertNotEqual(reads[0]['pages'][0]['snapshotHash'],reads[1]['pages'][0]['snapshotHash'])

    def test_replacement_with_same_total_isolated_from_four_other_contracts(self):
        seen=0
        def mutate(report,page,payload):
            nonlocal seen
            if report!=6087051:return
            rows=json.loads(payload['dataList'])['rows']
            if rows and rows[0]['ExpContractNo']=='SYN-SALES-1':
                seen+=1
                if seen==2:mutate_rows(payload,lambda rs:rs[0].update(id='REPLACED'))
        result,_=self.capture(2,mutate,contracts=5)
        self.assertEqual(result['result'],'complete')
        self.assertEqual(set(result['contractFailures']),{'SYN-SALES-1'})
        self.assertEqual(result['contractFailures']['SYN-SALES-1']['code'],'report_content_changed')
        self.assertEqual({r['contract'] for r in result['reads'] if r['reportId']=='6087051' and r['phase']=='verification'},set(CONFIG['contracts'])|{f'SYN-SALES-{i}' for i in range(2,6)})

    def test_mid_read_addition_or_deletion_rejects_query(self):
        for delta in (-1,1):
            seen=0
            def mutate(report,page,payload):
                nonlocal seen
                if report==6087051:
                    seen+=1
                    if seen==2:payload['dataCount']+=delta
            result,_=self.capture(3,mutate)
            self.assertIn('SYN-SALES-1',result['contractFailures'])

    def test_timeout_has_no_hidden_http_retries_and_other_contracts_continue(self):
        failed=False
        def mutate(report,page,payload):
            nonlocal failed
            if report==6087051 and not failed:
                failed=True;error=NetworkAinuokeError('never-reflect-private');error.transport_category='timeout';raise error
        result,transport=self.capture(2,mutate,contracts=5)
        self.assertEqual(set(result['contractFailures']),{'SYN-SALES-1'})
        fault=result['contractFailures']['SYN-SALES-1']
        self.assertEqual(fault['code'],'source_unavailable');self.assertTrue(fault['retryable'])
        self.assertNotIn(CONFIG['password'],json.dumps(result))
        self.assertEqual(len([r for r in transport.calls if r['method']=='GET']),1)

    def test_source_identity_ambiguity_stops_the_whole_capture(self):
        def mutate(report,page,payload):
            if report==6086103:mutate_rows(payload,lambda rows:rows[1].update(id=rows[0]['id']))
        result,_=self.capture(1,mutate,contracts=5)
        self.assertEqual(result['result'],'failed')
        self.assertEqual(result['failure']['scope'],'SOURCE')
        self.assertFalse(any(r['contract'] for r in result['reads']))

    def test_legacy_checkpoint_is_never_spliced_into_a_new_capture(self):
        result,_=self.capture(2,catalog_resume=[{'pageSize':50,'rows':['old-sensitive-business-data']}])
        self.assertEqual(result['contractFailures'],{})
        self.assertEqual(result['resumePolicy'],'fresh-report-only')
        self.assertNotIn('old-sensitive-business-data',json.dumps(result))
        self.assertTrue(all(p['pageSize']==500 for r in result['reads'] for p in r['pages']))


if __name__=='__main__':unittest.main()
