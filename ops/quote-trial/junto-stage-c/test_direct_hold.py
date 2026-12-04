"""Direct maintenance safety guards, without network or database access."""
import unittest
from unittest.mock import patch
import direct_hold as d


class DirectMaintenance(unittest.TestCase):
    def test_nonhelper_authentication_must_really_fail(self):
        with patch.object(d,'run',side_effect=[b'',b'{"rejected":true,"code":"28000"}',b'']) as run:
            self.assertTrue(d.denied_probe({})['rejected'])
            args=run.call_args_list[1].args[0]
            self.assertIn('--rm',args);self.assertIn('--read-only',args)
            self.assertIn('-i',args)
            self.assertEqual(args[args.index('--entrypoint')+1],'node')
            self.assertEqual(args[-2:],['--input-type=module','-'])
        with patch.object(d,'run',side_effect=[b'',b'{"rejected":false}']):
            with self.assertRaisesRegex(RuntimeError,'not_denied'):d.denied_probe({})
    def test_wrong_protection_mode_never_passes_cold_gate(self):
        with patch.object(d,'state',return_value={'protectionMode':'old-firewall'}),patch.object(d,'pinned') as pinned:
            with self.assertRaisesRegex(RuntimeError,'wrong_protection_mode'):d.proof({})
            pinned.assert_not_called()
    def test_cold_gate_refuses_running_source(self):
        with patch.object(d,'state',return_value={'protectionMode':'direct-maintenance-v1','phase':'SEALED'}),patch.object(d,'pinned',return_value={'app':{'State':{'Running':True}}}):
            with self.assertRaisesRegex(RuntimeError,'source_service_running'):d.proof({})
    def test_no_drain_no_maintenance_mutations(self):
        with patch.object(d,'state',return_value={'phase':'PREPARED'}),patch.object(d,'pinned',return_value={}),patch.object(d,'check_no_work',return_value=False),patch.object(d,'run') as run:
            with self.assertRaisesRegex(RuntimeError,'inflight'):d.freeze({})
            run.assert_not_called()
    def test_stopped_entry_is_required_before_hba_evidence(self):
        rows={'app':{'State':{'Running':True}},'gateway':{'State':{'Running':False}}}
        with patch.object(d,'inspect',return_value=rows),patch.object(d,'sql') as sql:
            with self.assertRaisesRegex(RuntimeError,'business_entry_running'):d.frozen_checks({})
            sql.assert_not_called()
    def test_cannot_rearm_unrestored_source(self):
        with patch.object(d,'state',return_value={'phase':'ARMING_HOLD'}),patch.object(d,'pinned') as pinned:
            with self.assertRaisesRegex(RuntimeError,'previous_attempt_not_restored'):d.rearm({})
            pinned.assert_not_called()
    def test_rearm_requires_healthy_original_services(self):
        with patch.object(d,'state',return_value={'phase':'ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL'}),patch.object(d,'pinned',return_value={'app':{'State':{'Running':False}}}),patch.object(d,'run') as run:
            with self.assertRaisesRegex(RuntimeError,'source_not_healthy'):d.rearm({})
            run.assert_not_called()


if __name__=='__main__':unittest.main()
