import datetime as dt
import importlib.util
from pathlib import Path
import types
import unittest

spec=importlib.util.spec_from_file_location('m5backup',Path(__file__).with_name('post_cutover_backup.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


class BackupAdmissionTests(unittest.TestCase):
    def setUp(self):
        self.at=dt.datetime(2026,12,5,6,tzinfo=dt.timezone.utc)
        self.receipt={'explicitUserApproval':True,'project':m.PROJECT,'source':m.SOURCE,'policySha256':'a'*64,
            'maximumSeconds':600,'approvedAt':(self.at-dt.timedelta(minutes=1)).isoformat()}
    def test_matching_fresh_approval(self):m.approval_valid(self.receipt,'a'*64,self.at)
    def test_no_approval_cannot_freeze(self):
        self.receipt['explicitUserApproval']=False
        with self.assertRaisesRegex(RuntimeError,'not_approved'):m.approval_valid(self.receipt,'a'*64,self.at)
    def test_old_stage_c_approval_cannot_be_reused(self):
        self.receipt['approvedAt']=(self.at-dt.timedelta(days=1)).isoformat()
        with self.assertRaisesRegex(RuntimeError,'not_fresh'):m.approval_valid(self.receipt,'a'*64,self.at)
    def test_future_approval_cannot_be_reused(self):
        self.receipt['approvedAt']=(self.at+dt.timedelta(seconds=1)).isoformat()
        with self.assertRaisesRegex(RuntimeError,'not_fresh'):m.approval_valid(self.receipt,'a'*64,self.at)
    def test_policy_change_invalidates_approval(self):
        with self.assertRaisesRegex(RuntimeError,'policy_changed'):m.approval_valid(self.receipt,'b'*64,self.at)
    def test_rehearsal_never_becomes_target(self):
        self.receipt['project']='zhixu-quote-trial-junto-b20261203-r2'
        with self.assertRaisesRegex(RuntimeError,'target_changed'):m.approval_valid(self.receipt,'a'*64,self.at)
    def test_longer_maintenance_not_implicit(self):
        self.receipt['maximumSeconds']=900
        with self.assertRaisesRegex(RuntimeError,'duration_changed'):m.approval_valid(self.receipt,'a'*64,self.at)
    def test_resume_requires_bound_public_origin(self):
        cfg={'TRIAL_PROJECT':m.PROJECT,'TRIAL_BIND_HOST':'100.125.216.46','TRIAL_HTTPS_ORIGIN':'https://localhost:18444','TRIAL_PUBLIC_HTTPS_ORIGIN':m.ORIGIN}
        self.assertEqual(m.public_resume_origin(cfg),m.ORIGIN)
        cfg['TRIAL_PUBLIC_HTTPS_ORIGIN']='https://localhost:18444'
        with self.assertRaisesRegex(RuntimeError,'origin_changed'):m.public_resume_origin(cfg)
    def test_rejected_or_ambiguous_pair_never_copy_eligible(self):
        for value in (None,{'state':'FAILED'},{'state':'BACKUP_VERIFIED','originalServicesResumed':True,'cleanup':{'verified':False}},
                      {'state':'BACKUP_VERIFIED','originalServicesResumed':False,'cleanup':{'verified':True}}):
            self.assertFalse(m.eligible_for_copy(value))
    def test_only_complete_and_recovered_pair_is_eligible(self):
        self.assertTrue(m.eligible_for_copy({'state':'BACKUP_VERIFIED','originalServicesResumed':True,'cleanup':{'verified':True}}))
    def test_adapter_has_no_restore_migration_or_worker_action(self):
        # Exercise the exact adapter entry to ensure a forbidden action is
        # rejected before calling the existing executor.
        class Base:pass
        cls=m.backup_class(types.SimpleNamespace(Backup=Base))
        with self.assertRaisesRegex(RuntimeError,'unsupported_m5_operation'):cls().trial('restore')


if __name__=='__main__':unittest.main()
