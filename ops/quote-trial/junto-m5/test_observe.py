import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location('observe',Path(__file__).with_name('observe.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class ObservationTests(unittest.TestCase):
    def test_cpu_reset_is_unknown(self):self.assertIsNone(m.cpu_delta([20]*8,[10]*8))
    def test_cpu_idle_is_zero(self):self.assertEqual(m.cpu_delta([0]*8,[0,0,0,100,0,0,0,0]),0)
    def test_cpu_busy_is_not_load_average(self):self.assertEqual(m.cpu_delta([0]*8,[50,0,0,50,0,0,0,0]),50)
    def test_old_container_running_is_failure_even_healthy(self):
        c={'mode':'cold','services':{'app':{'id':'x','image':'y','restarts':0}}}
        self.assertIn('OLD_SERVICE_NOT_COLD:app',m.gates({'app':{'id':'x','image':'y','running':True,'health':'healthy','restart':'no'}},c,None))
    def test_replaced_container_never_passes(self):
        c={'mode':'formal','services':{'app':{'id':'x','image':'y','restarts':0}}}
        self.assertIn('IDENTITY_CHANGED:app',m.gates({'app':{'id':'new','image':'y','running':True,'health':'healthy'}},c,None))
    def test_brief_old_start_is_not_hidden_by_current_stop(self):
        c={'mode':'cold','services':{'app':{'id':'x','image':'y','restarts':0,'startedAt':'old'}}}
        self.assertIn('OLD_SERVICE_START_CHANGED:app',m.gates({'app':{'id':'x','image':'y','running':False,'restart':'no','startedAt':'new'}},c,None))
    def test_restart_increase_not_hidden_by_healthy(self):
        c={'mode':'formal','services':{'app':{'id':'x','image':'y','restarts':0}}}
        self.assertIn('RESTART_INCREASE:app',m.gates({'app':{'id':'x','image':'y','running':True,'health':'healthy','restarts':1}},c,None))
    def test_sync_cleanup_gate(self):
        d={'cleanup':True,'jobs':{'queued':5,'complete':46837,'failed':394,'unknown':1},'paused':['selected_source_invalid'],'waitingLocks':0}
        e=m.gates({}, {'mode':'formal','services':{}},d)
        self.assertIn('CLEANUP_ENABLED',e);self.assertIn('UNKNOWN_OR_RUNNING_SYNC',e)
    def test_unreferenced_object_never_passes(self):
        self.assertIn('STORAGE_REFERENCE_MISMATCH',m.storage_gates({'allObjectsReferenced':False,'multipart':0,'versioning':False}))
    def test_incomplete_storage_receipt_never_passes(self):
        self.assertEqual(len(m.storage_gates({})),3)
    def test_multipart_is_review_not_silent_success(self):
        self.assertIn('MULTIPART_UPLOAD_REQUIRES_REVIEW',m.storage_gates({'allObjectsReferenced':True,'multipart':1,'versioning':False}))
    def test_verified_storage_receipt(self):
        self.assertEqual(m.storage_gates({'allObjectsReferenced':True,'multipart':0,'versioning':False}),[])
    def test_inventory_has_in_container_deadline_and_preserves_script(self):
        script=b'console.log("test-only");'
        wrapped=m.bounded_inventory(script)
        self.assertTrue(wrapped.endswith(script));self.assertIn(b'process.exit(124),25000',wrapped)
        self.assertIn(b'm5Deadline.unref()',wrapped)
    def test_pg_probe_is_read_only_and_bounded_inside_postgres(self):
        self.assertIn('BEGIN READ ONLY;',m.SQL)
        self.assertIn("SET LOCAL statement_timeout='20s'",m.SQL)
        self.assertIn("SET LOCAL lock_timeout='3s'",m.SQL)

if __name__=='__main__':unittest.main()
