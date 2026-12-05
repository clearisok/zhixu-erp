import json
import unittest
from ainuoke_bridge.capture_failure import CaptureFault, failure, redact


class CaptureFailureTest(unittest.TestCase):
    def test_error_chain_scope_and_rule(self):
        try:
            try: raise ValueError('bad row')
            except ValueError as cause: raise CaptureFault('report_content_changed', rule_id='REPORT.MULTISET') from cause
        except CaptureFault as error: result = failure(error, reportId='6087051', page=2, pageSize=500)
        self.assertEqual(result['scope'], 'REPORT')
        self.assertEqual(result['exceptionChain'][1]['type'], 'ValueError')
        self.assertEqual(result['ruleId'], 'REPORT.MULTISET')

    def test_source_scope_and_secret_redaction(self):
        from ainuoke_bridge.ainuoke_client import AuthExpiredError
        result = failure(AuthExpiredError('auth_expired'), scope='CONTRACT')
        self.assertEqual(result['scope'], 'SOURCE')
        self.assertFalse(result['retryable'])
        secret = 'private-a/&"雪'
        result = json.dumps(redact({'password':secret, 'business':{'id':'10','note':secret}, 'headers':{'Cookie':'hidden'}}, [secret]))
        self.assertNotIn(secret, result)
        self.assertNotIn('hidden', result)
        self.assertNotIn('password', result)
        self.assertIn('10', result)


if __name__ == '__main__': unittest.main()
