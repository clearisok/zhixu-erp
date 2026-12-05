import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from ainuoke_bridge.integrity_audit import compare_rows,read_pages,run_audit,VERSION
from ainuoke_bridge.ainuoke_client import AinuokeClient
from tests.test_reliable_capture import MaterialTransport

JOB={'contract':'SYN-SALES-1','reportKey':'material_contract_statistics','query':{'salesContractNo':'SYN-SALES-1'}}
class IntegrityAuditTest(unittest.TestCase):
    def test_multiplicity_exact_decimal_and_typed_field_differences(self):
        a={'id':1,'cgmxid':2,'cgnum':'0.1','goodsamount':'0.2'}
        result=compare_rows([a,a],[a,{**a,'cgnum':'0.2'}])
        self.assertFalse(result['sameBusinessMultiset'])
        self.assertEqual(result['beforeQuantities']['cgnum']['rawJoinedSum'],'0.2')
        self.assertEqual(result['afterQuantities']['cgnum']['rawJoinedSum'],'0.3')
        self.assertEqual(result['identicalContentOccurrencesBefore'],1)
        self.assertFalse(result['historicalOmissionConfirmed'])
        result=compare_rows([a,{**a,'id':3}],[{**a,'id':3},a])
        self.assertTrue(result['sameBusinessMultiset']);self.assertFalse(result['sameOrder'])

    def test_500_plus_reports_are_auditable_without_claiming_complete(self):
        transport=MaterialTransport(total=3,detail_total=1001)
        client=AinuokeClient(base_url='https://example.invalid',transport=transport,network_retries=0)
        token=client.login('synthetic','synthetic-private').jwt_token
        for size,requests in [(50,21),(500,3)]:
            read=read_pages(client,token,JOB,size)
            self.assertEqual(read['result'],'complete',read)
            self.assertEqual(len(read['rows']),1001);self.assertEqual(read['requests'],requests)
            self.assertEqual(read['completeness'],'unproven_without_stable_identity_or_snapshot')

    def test_resume_completed_reports_only_and_bind_policy_plan(self):
        transport=MaterialTransport(total=3,detail_total=164)
        client=AinuokeClient(base_url='https://example.invalid',transport=transport,network_retries=0)
        token=client.login('synthetic','synthetic-private').jwt_token
        plan={'schemaVersion':VERSION,'sourceFingerprint':'synthetic','jobs':[JOB]}
        with TemporaryDirectory() as directory:
            state=run_audit(plan,directory,client,token,[token]);calls=len(transport.calls)
            self.assertEqual(next(iter(state['jobs'].values()))['result'],'complete')
            run_audit(plan,directory,client,token,[token]);self.assertEqual(len(transport.calls),calls)
            evidence=json.loads(next(Path(directory).glob('*.attempt-1.json')).read_text(encoding='utf-8'))
            self.assertFalse(evidence['publicationAllowed'])
            self.assertEqual(sum(r['requests'] for r in evidence['reads']),10) # 4*2 + 1*2
            with self.assertRaisesRegex(ValueError,'checkpoint_scope_or_policy'):
                run_audit({**plan,'maxRows':5000},directory,client,token,[token])

    def test_empty_and_small_report_do_not_demonstrate_500_support(self):
        for n in (0,1,50,51,499,500):
            client=AinuokeClient(base_url='https://example.invalid',transport=MaterialTransport(total=3,detail_total=n),network_retries=0)
            token=client.login('synthetic','synthetic-private').jwt_token
            read=read_pages(client,token,JOB,500)
            self.assertEqual(read['result'],'complete',read)
            self.assertEqual(read['pageSizeSupportDemonstrated'],n>50)

if __name__=='__main__':unittest.main()
