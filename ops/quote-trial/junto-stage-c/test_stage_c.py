"""Offline assertions only: synthetic files and mocked Docker, no network/DB."""
import ast
import copy
import datetime as dt
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import common as c
import verify_gate as gates
import window_status as window
from verify_api import assert_post_start_snapshot


class Guards(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.plan={'contract':'weaveops-junto-stagec-plan.v1','main':c.MAIN,
                   'sourceProject':c.SOURCE_PROJECT,'targetProject':c.TARGET_PROJECT,
                   'root':str(c.ROOT),'access':'tailscale-only','targetPort':18444}
        self.p=self.root/'plan.json';self.save_plan()

    def save_plan(self):self.p.write_text(json.dumps(self.plan),encoding='utf8')

    def test_plan_exact_ack(self):
        self.assertEqual(c.load_plan(self.p,c.sha(self.p)),self.plan)

    def test_plan_wrong_ack(self):
        with self.assertRaisesRegex(RuntimeError,'acknowledgement'):c.load_plan(self.p,'0'*64)

    def test_reject_rehearsal_target(self):
        self.plan['targetProject']=c.REHEARSAL_PROJECT;self.save_plan()
        with self.assertRaisesRegex(RuntimeError,'target_changed'):c.load_plan(self.p)

    def test_reject_changed_main(self):
        self.plan['main']='0'*40;self.save_plan()
        with self.assertRaises(RuntimeError):c.load_plan(self.p)

    def test_reject_public_access(self):
        self.plan['access']='public';self.save_plan()
        with self.assertRaisesRegex(RuntimeError,'access'):c.load_plan(self.p)

    def test_reject_existing_rehearsal_port(self):
        self.plan['targetPort']=18443;self.save_plan()
        with self.assertRaises(RuntimeError):c.load_plan(self.p)

    def test_reject_different_root(self):
        self.plan['root']='/data/other';self.save_plan()
        with self.assertRaisesRegex(RuntimeError,'root'):c.load_plan(self.p)

    def test_private_output_cannot_escape(self):
        with patch.object(c,'ROOT',self.root/'inside'):
            with self.assertRaisesRegex(RuntimeError,'outside_task'):c.private_write(self.root/'secret.json',{})

    def test_private_output_never_overwrites(self):
        with patch.object(c,'ROOT',self.root):
            c.private_write(self.root/'receipt.json',{'n':1})
            with self.assertRaises(FileExistsError):c.private_write(self.root/'receipt.json',{'n':2})
            self.assertEqual(json.loads((self.root/'receipt.json').read_text()),{'n':1})
    def test_receipt_fsynced_before_return(self):
        with patch.object(c,'ROOT',self.root),patch.object(c.os,'fsync') as fsync:
            c.private_write(self.root/'durable.json',{'state':'synthetic-receipt'})
            self.assertGreaterEqual(fsync.call_count,1)


class Window(unittest.TestCase):
    start=dt.datetime(2026,12,3,15,tzinfo=dt.timezone.utc)
    def at(self,minutes):return self.start+dt.timedelta(minutes=minutes)
    def test_admission_before55(self):self.assertTrue(c.admission_allowed(self.start.isoformat(),True,True,True,self.at(54.99)))
    def test_no_admission_at55(self):self.assertFalse(c.admission_allowed(self.start.isoformat(),True,True,True,self.at(55)))
    def test_no_admission_after60(self):self.assertFalse(c.admission_allowed(self.start.isoformat(),True,True,True,self.at(61)))
    def test_missing_acceptance_source_or_closed(self):
        for flags in [(False,True,True),(True,False,True),(True,True,False)]:
            self.assertFalse(c.admission_allowed(self.start.isoformat(),*flags,self.at(10)))
    def test_clock_regression(self):
        with self.assertRaisesRegex(RuntimeError,'clock_regressed'):c.elapsed(self.start.isoformat(),self.at(-1))
    def test_timezone_required(self):
        with self.assertRaisesRegex(RuntimeError,'timezone'):c.elapsed('2026-12-03T15:00:00')
    def test_deadline_states(self):
        for minutes,code in [(0,'WITHIN_WINDOW'),(45,'FINAL_CHECKS_OR_ABORT_PREPARE'),(55,'NO_GO_ABORT_NOW'),
                             (60,'MANDATORY_ABORT_RESTORE_OLD_ONLY_AFTER_TARGET_COLD_PROOF'),(90,'HARD_LIMIT_KEEP_SAFE_ISOLATION_ESCALATE')]:
            self.assertEqual(window.classify(self.start.isoformat(),False,self.at(minutes))[0],code)
    def test_possible_writes_never_simple_rollback(self):
        self.assertEqual(window.classify(self.start.isoformat(),True,self.at(95))[0],'POST_ADMISSION_NO_SIMPLE_ROLLBACK')


class Bundle(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.r=Path(self.tmp.name)
        names=['database.dump','database-snapshot.json','source-catalog.private.json','migration-checksums.json',
               't0-baseline.private.json','object-bundle/objects.json']
        for n in names:
            f=self.r/n;f.parent.mkdir(exist_ok=True);f.write_bytes(b'synthetic-only')
        self.m={'state':'BACKUP_VERIFIED','maintenanceHold':True,'originalServicesResumed':False,'source':c.APP_SOURCE,
                'tables':147,'files':{n:{'bytes':len(b'synthetic-only'),'sha256':hashlib.sha256(b'synthetic-only').hexdigest()} for n in names}}
        self.save()
    def save(self):
        (self.r/'manifest.json').write_text(json.dumps(self.m));self.h=c.sha(self.r/'manifest.json')
    def verify(self):return c.verify_bundle(self.r,self.h)
    def test_valid_synthetic_pair(self):self.assertEqual(self.verify()['tables'],147)
    def test_manifest_hash(self):
        with self.assertRaisesRegex(RuntimeError,'hash_mismatch'):c.verify_bundle(self.r,'0'*64)
    def test_changed_same_size_bytes(self):
        (self.r/'database.dump').write_bytes(b'SYNTHETIC-ONLY')
        with self.assertRaisesRegex(RuntimeError,'integrity'):self.verify()
    def test_missing_file(self):
        (self.r/'database.dump').unlink()
        with self.assertRaisesRegex(RuntimeError,'integrity'):self.verify()
    def test_auto_resume_pair_forbidden(self):
        self.m['originalServicesResumed']=True;self.save()
        with self.assertRaisesRegex(RuntimeError,'held_pair'):self.verify()
    def test_not_held_forbidden(self):
        self.m['maintenanceHold']=False;self.save()
        with self.assertRaisesRegex(RuntimeError,'held_pair'):self.verify()
    def test_traversal(self):
        self.m['files']['../escape']=self.m['files']['database.dump'];self.save()
        with self.assertRaisesRegex(RuntimeError,'unsafe_manifest_path'):self.verify()
    def test_unmanifested_file(self):
        (self.r/'extra.env').write_bytes(b'not-a-real-secret')
        with self.assertRaisesRegex(RuntimeError,'unmanifested'):self.verify()
    def test_missing_required_inventory(self):
        del self.m['files']['database.dump'];(self.r/'database.dump').unlink();self.save()
        with self.assertRaisesRegex(RuntimeError,'inventory_incomplete'):self.verify()
    def test_symlink_rejected_before_read(self):
        with patch.object(Path,'is_symlink',return_value=True):
            with self.assertRaisesRegex(RuntimeError,'unsafe_bundle_root'):self.verify()


class Entry(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.r=Path(self.tmp.name)
        self.rows={k:{'Id':k,'State':{'Running':False,'StartedAt':'0001-01-01T00:00:00Z'}} for k in ['app','gateway','database','objects','objects-tls']}
        self.addCleanup(patch.stopall)
        patch.object(gates,'ROOT',self.r).start();patch.object(gates,'hostname',return_value='junto-weaveops').start()
        self.inspect=patch.object(gates,'inspect',side_effect=lambda project:self.rows).start()
    def test_closed_ok(self):self.assertTrue(gates.target_closed()['targetNeverAdmitted'])
    def test_running_rehearsal_blocks(self):
        self.inspect.side_effect=lambda project:self.rows if project==c.TARGET_PROJECT else {'app':{'State':{'Running':True}},'gateway':{'State':{'Running':False}}}
        with self.assertRaisesRegex(RuntimeError,'rehearsal_entry'):gates.target_closed()
    def test_gateway_was_started_blocks_even_if_stopped(self):
        self.rows['gateway']['State']['StartedAt']='2026-12-03T00:00:00Z'
        with self.assertRaisesRegex(RuntimeError,'gateway_was_started'):gates.target_closed()
    def test_receipt_blocks_admission_and_abort(self):
        (self.r/'admission.json').write_text('{}')
        with self.assertRaises(RuntimeError):gates.target_closed()
        with self.assertRaises(RuntimeError):gates.target_cold_for_abort()
    def test_abort_requires_intent(self):
        with self.assertRaisesRegex(RuntimeError,'abort_intent'):gates.target_cold_for_abort()
    def test_abort_cold_ok(self):
        (self.r/'abort-intent.json').write_text('{}');self.assertTrue(gates.target_cold_for_abort()['abortIntent'])
    def test_abort_refuses_running_app(self):
        (self.r/'abort-intent.json').write_text('{}');self.rows['app']['State']['Running']=True
        with self.assertRaisesRegex(RuntimeError,'running'):gates.target_cold_for_abort()
    def test_wrong_host(self):
        with patch.object(gates,'hostname',return_value='production'):
            with self.assertRaisesRegex(RuntimeError,'wrong_host'):gates.target_closed()


class PreparedCode(unittest.TestCase):
    def test_all_python_parse(self):
        for f in Path(__file__).parent.glob('*.py'):ast.parse(f.read_text(encoding='utf8'),filename=str(f))
    def test_no_auto_resume_in_held_backup(self):
        tree=ast.parse(Path(__file__).with_name('backup_held.py').read_text())
        calls={n.func.attr for n in ast.walk(tree) if isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and isinstance(n.func.value,ast.Name) and n.func.value.id=='b'}
        self.assertTrue({'snapshot','verify_archive','recovery_material','no_clients','validate'}<=calls)
        self.assertTrue({'run','resume','trial'}.isdisjoint(calls))
    def test_readonly_sql(self):
        for name in ['catalog-proof.sql','reference-closure.sql']:
            sql=Path(__file__).with_name(name).read_text()
            self.assertIn('BEGIN READ ONLY',sql)
            self.assertNotRegex(sql,r'(?im)^\s*(CREATE|ALTER|DROP|DELETE|INSERT|UPDATE|TRUNCATE)\s')
    def test_same_lock_admit_abort(self):
        for name in ['admit.py','abort_target.py']:
            text=Path(__file__).with_name(name).read_text()
            self.assertIn("'.entry.lock'",text);self.assertIn('fcntl.LOCK_EX',text);self.assertIn("'abort-intent.json'",text)


class DockerIdentity(unittest.TestCase):
    def row(self):
        return {'Config':{'Labels':{'com.docker.compose.project':c.TARGET_PROJECT,'com.docker.compose.service':'app'}},
                'Image':c.APP_IMAGE,'Mounts':[{'Type':'volume','Name':c.TARGET_PROJECT+'_appsecrets'}]}
    def inspect(self,row):
        with patch.object(c,'run',side_effect=[b'containerid',json.dumps([row]).encode()]):return c.inspect(c.TARGET_PROJECT)
    def test_identity_ok(self):self.assertIn('app',self.inspect(self.row()))
    def test_wrong_image(self):
        row=self.row();row['Image']='sha256:'+('0'*64)
        with self.assertRaisesRegex(RuntimeError,'image_changed'):self.inspect(row)
    def test_foreign_volume(self):
        row=self.row();row['Mounts'][0]['Name']=c.REHEARSAL_PROJECT+'_data'
        with self.assertRaisesRegex(RuntimeError,'foreign_volume'):self.inspect(row)
    def test_database_or_app_host_port_forbidden(self):
        row=self.row();row['HostConfig']={'PortBindings':{'3000/tcp':[{'HostIp':'0.0.0.0','HostPort':'3000'}]}}
        with self.assertRaisesRegex(RuntimeError,'internal_service_published'):self.inspect(row)
    def test_other_project_never_inspected(self):
        with patch.object(c,'run') as run:
            with self.assertRaisesRegex(RuntimeError,'unapproved_project'):c.inspect('production')
            run.assert_not_called()
    def test_wait_for_real_health(self):
        starting={'database':{'State':{'Running':True,'Health':{'Status':'starting'}}}}
        ready={'database':{'State':{'Running':True,'Health':{'Status':'healthy'}}}}
        with patch.object(c,'inspect',side_effect=[starting,ready]),patch.object(c.time,'sleep') as sleep:
            c.wait_healthy(c.TARGET_PROJECT,['database']);sleep.assert_called_once()
    def test_health_timeout(self):
        with patch.object(c.time,'monotonic',side_effect=[0,61]):
            with self.assertRaisesRegex(RuntimeError,'timeout'):c.wait_healthy(c.TARGET_PROJECT,['database'])


class PostStartup(unittest.TestCase):
    def setUp(self):
        self.before={k:{'count':1,'sha256':'original'} for k in ['app_users','app_roles','app_sessions','login_attempts','sales_orders','ainuoke_sync_jobs','app_role_permissions']}
        self.before['sequences']={'values':[{'sequencename':n,'last_value':5,'increment_by':1} for n in ['app_users_id_seq','login_attempts_id_seq','sales_order_number_seq']]}
        self.after=copy.deepcopy(self.before)
    def test_known_auth_deltas(self):
        self.after['app_sessions']['count']=2;self.after['login_attempts']['count']=0
        self.after['sequences']['values'][0]['last_value']=6
        self.after['sequences']['values'][1]['last_value']=6
        assert_post_start_snapshot(self.before,self.after)
    def test_business_row_change(self):
        self.after['sales_orders']['sha256']='changed'
        with self.assertRaisesRegex(RuntimeError,'business_or_source'):assert_post_start_snapshot(self.before,self.after)
    def test_fault_or_job_change(self):
        self.after['ainuoke_sync_jobs']['count']=0
        with self.assertRaises(RuntimeError):assert_post_start_snapshot(self.before,self.after)
    def test_permission_change(self):
        self.after['app_role_permissions']['count']=2
        with self.assertRaises(RuntimeError):assert_post_start_snapshot(self.before,self.after)
    def test_business_sequence_change(self):
        self.after['sequences']['values'][2]['last_value']=6
        with self.assertRaisesRegex(RuntimeError,'business_sequence'):assert_post_start_snapshot(self.before,self.after)
    def test_auth_sequence_regression(self):
        self.after['sequences']['values'][0]['last_value']=4
        with self.assertRaisesRegex(RuntimeError,'auth_sequence'):assert_post_start_snapshot(self.before,self.after)
    def test_auth_sequence_definition_change(self):
        self.after['sequences']['values'][0]['increment_by']=2
        with self.assertRaisesRegex(RuntimeError,'auth_sequence'):assert_post_start_snapshot(self.before,self.after)
    def test_schema_disappears(self):
        del self.after['sales_orders']
        with self.assertRaisesRegex(RuntimeError,'schema'):assert_post_start_snapshot(self.before,self.after)


if __name__=='__main__':unittest.main(verbosity=2)
