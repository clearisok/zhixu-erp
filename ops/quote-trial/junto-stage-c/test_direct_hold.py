"""Direct maintenance safety guards, without network or database access."""
import unittest
import json
import tempfile
from pathlib import Path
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

    def test_rearm_preserves_quarantined_attempt_and_prior_archive(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);bundle=root/'bundle';bundle.mkdir()
            incomplete=bundle/'incomplete-attempt2-20261204T050248Z';incomplete.mkdir()
            (incomplete/'quarantine.json').write_text(json.dumps({'state':'INCOMPLETE_NOT_A_RECOVERY_POINT'}))
            (incomplete/'inventory.json').write_bytes(b'preserved inventory')
            (root/'attempt-1-aborted').mkdir();(root/'attempt-1-aborted/evidence').write_bytes(b'prior evidence')
            (root/'hold.json').write_bytes(b'old journal');(root/'database-globals.private.sql').write_bytes(b'role evidence')
            row={'State':{'Running':True,'Health':{'Status':'healthy'}},'NetworkSettings':{'Networks':{'source':{'IPAddress':'10.1.0.2'}}}}
            helper={'State':{'Running':True},'HostConfig':{'RestartPolicy':{'Name':'no'}},
                    'NetworkSettings':{'Networks':{d.SOURCE_PROJECT+'_default':{'IPAddress':'10.1.0.3'}}}}
            with patch.object(d,'ROOT',root),patch.object(d,'state',return_value={'phase':'ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL','helperId':'helper'}), \
                 patch.object(d,'pinned',return_value={'app':row}),patch.object(d.os,'chown',create=True), \
                 patch.object(d,'record') as record,patch.object(d,'run',side_effect=[b'helper',json.dumps([helper]).encode()]) as run:
                d.rearm({'sourceIds':{}})
            self.assertEqual((root/'attempt-1-aborted/evidence').read_bytes(),b'prior evidence')
            self.assertEqual((root/'attempt-2-aborted/bundle'/incomplete.name/'inventory.json').read_bytes(),b'preserved inventory')
            self.assertEqual((root/'attempt-2-aborted/database-globals.private.sql').read_bytes(),b'role evidence')
            self.assertFalse((root/'database-globals.private.sql').exists())
            self.assertEqual(list((bundle/'object-bundle').iterdir()),[])
            self.assertEqual(record.call_args.args[0]['previousAttemptPreserved'],'attempt-2-aborted')
            self.assertEqual([x.args[0][:2] for x in run.call_args_list],[['docker','start'],['docker','inspect']])

    def test_unknown_partial_pair_is_never_moved(self):
        for name in ('database.dump','manifest.json','unknown.partial'):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as folder:
                root=Path(folder);(root/'bundle').mkdir();(root/'bundle'/name).write_bytes(b'do not overwrite')
                row={'State':{'Running':True,'Health':{'Status':'healthy'}}}
                with patch.object(d,'ROOT',root),patch.object(d,'state',return_value={'phase':'ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL'}), \
                     patch.object(d,'pinned',return_value={'app':row}),patch.object(d,'run') as run:
                    with self.assertRaises(RuntimeError):d.rearm({'sourceIds':{}})
                    run.assert_not_called()
                self.assertEqual((root/'bundle'/name).read_bytes(),b'do not overwrite')


if __name__=='__main__':unittest.main()
