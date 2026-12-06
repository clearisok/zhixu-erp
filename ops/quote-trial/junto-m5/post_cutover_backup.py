"""M5-only adapter for the existing verified paired-backup executor.

Check is read-only. Backup additionally requires a fresh private approval
receipt recorded after explicit user approval. No restore, migration, Worker,
source API, config edit, volume deletion or old-source operation is supported.
"""
import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

BASE=Path('/data/weaveops-m5-20261205')
PROJECT='zhixu-quote-trial-junto-c20261203'
SOURCE='190e452deae52f264474308458f83a41d5fe2d6e'
ORIGIN='https://100.125.216.46:18444'
UNIT='weaveops-m5-observer-20261205.service'
CORE_SHA='09f9715dcc7e975859fb02fb17a86b5ecb35e4cb5f721ade23c28f4d824c3db9'
GATE_SHA='bc87c4896ed7117a917648acfa785c81bbafe0d4b55b04cfdabb099025942da5'


def require(ok,code):
    if not ok:raise RuntimeError(code)


def approval_valid(receipt,policy_sha,at):
    require(receipt.get('explicitUserApproval') is True,'maintenance_not_approved')
    require(receipt.get('project')==PROJECT and receipt.get('source')==SOURCE,'approval_target_changed')
    require(receipt.get('policySha256')==policy_sha,'approval_policy_changed')
    require(receipt.get('maximumSeconds')==600,'approval_duration_changed')
    stamp=dt.datetime.fromisoformat(receipt['approvedAt'])
    require(stamp.tzinfo is not None and 0<=(at-stamp).total_seconds()<=1800,'approval_not_fresh')


def protected(path):
    require(path.is_file() and not path.is_symlink(),'protected_file_required')
    for p in (path,*path.parents):
        st=p.stat();require(st.st_uid==0 and not st.st_mode&0o022,'root_owned_nonwritable_dependency_required')
    return path.read_bytes()


def public_resume_origin(cfg):
    require(cfg.get('TRIAL_PROJECT')==PROJECT,'resume_project_changed')
    require(cfg.get('TRIAL_PUBLIC_HTTPS_ORIGIN')==ORIGIN,'resume_origin_changed')
    require(cfg.get('TRIAL_BIND_HOST')=='100.125.216.46','resume_binding_changed')
    return ORIGIN


def eligible_for_copy(result):
    return bool(result and result.get('state')=='BACKUP_VERIFIED' and result.get('cleanup',{}).get('verified') is True
                and result.get('originalServicesResumed') is True)


def backup_class(core):
    class PostCutoverBackup(core.Backup):
        deadline=None
        resuming=False
        inventory_before=None

        def inventory(self):
            ops=self.cli.parent;cfg=core.read_config(self.config)
            args=['docker','compose','--env-file',str(self.config),'-f',str(ops/'compose.yml'),
                '-f',str(ops/'local-objects.compose.yml'),'-f',cfg['TRIAL_COMPOSE_OVERRIDE'],'-p',PROJECT,
                'run','--rm','--no-deps','-T','--pull','never','app','node','--input-type=module','-']
            value=json.loads(core.execute(args,data=(BASE/'runtime/full-object-inventory.mjs').read_bytes(),timeout=45))
            require(value.get('allObjectsExactlyReferenced') is True and value.get('multipart')==0 and value.get('versioning') is False,'complete_object_inventory_required')
            return value

        def trial(self,action,*extra):
            require(action in ('maintenance','objects-export'),'unsupported_m5_operation')
            if action=='maintenance':
                core.private_json(BASE/'maintenance.private.json',{'state':'STARTING','at':dt.datetime.now(dt.timezone.utc).isoformat(),
                    'maximumSeconds':600,'observerQueriesPaused':True},replace=True)
                core.execute(['systemctl','stop',UNIT],timeout=20)
                # Reserve three minutes of the approved window for recovery and
                # cleanup. A timeout remains FAILED even if service recovery works.
                self.deadline=time.monotonic()+420
            else:
                require(len(extra)==1 and extra[0].startswith('--bundle-dir='),'object_export_path_required')
                path=Path(extra[0].split('=',1)[1]);root=self.root/'bundles'
                require(path.resolve()==path and path.parent.parent==root and path.name=='object-bundle','invalid_export_path')
                require(path.is_dir() and not any(path.iterdir()),'new_empty_export_directory_required')
                # Docker resolves the private host bind mount as root; the fixed
                # app UID needs access only to this new empty export directory.
                os.chown(path,1000,1000);os.chmod(path,0o700)
            value=super().trial(action,*extra)
            if action=='maintenance':self.inventory_before=self.inventory()
            return value

        def resume(self):
            self.resuming=True
            self.validate(require_running=False,check_disk=False)
            cfg=core.read_config(self.config);origin=public_resume_origin(cfg)
            core.execute(['docker','start',self.p['services']['app']['id'],self.p['services']['gateway']['id']],timeout=60)
            end=time.monotonic()+90
            while time.monotonic()<end:
                try:
                    raw=core.execute(['curl','--silent','--show-error','--fail','--max-time','5','--noproxy','*',
                        '--cacert',cfg['TRIAL_TLS_CA_FILE'],origin+'/build-info.json'],timeout=10)
                    require(json.loads(raw).get('gitCommit')==SOURCE,'resume_build_changed')
                    core.execute(['docker','exec',self.p['services']['gateway']['id'],'node','/trial/gateway-health.mjs'],timeout=15)
                    self.frozen=False;return
                except (RuntimeError,ValueError):time.sleep(2)
            raise core.Stop('public_origin_resume_failed')

        def recovery_material(self,dest):
            super().recovery_material(dest)
            root=dest.parent
            query=(BASE/'runtime/catalog-proof.sql').read_text()
            core.private_json(root/'source-catalog.private.json',self.sql(query)[0])
            core.private_json(root/'migration-checksums.json',self.sql("BEGIN READ ONLY; SELECT json_agg(json_build_object('filename',filename,'checksum',checksum) ORDER BY version) FROM schema_migrations; COMMIT;")[0])
            with (root/'roles-globals.private.sql').open('xb') as out:
                os.chmod(out.name,0o600)
                core.execute(['docker','exec',self.db,'pg_dumpall','-w','-U','postgres','--globals-only'],output=out,timeout=45)
            # The formal Compose mounts this non-business verifier outside /data.
            # Preserve it with an explicit path mapping, never silently omit it.
            auxiliary=Path('/home/jackson/weaveops-stagec-20261204/tools/verify-api.mjs')
            data=auxiliary.read_bytes()
            require(hashlib.sha256(data).hexdigest()==self.p['externalFiles'][str(auxiliary)],'auxiliary_recovery_file_changed')
            (dest/'stagec-verify-api.mjs').write_bytes(data);os.chmod(dest/'stagec-verify-api.mjs',0o600)
            core.private_json(dest/'auxiliary-paths.private.json',{'original':str(auxiliary),'file':'stagec-verify-api.mjs','sha256':hashlib.sha256(data).hexdigest()})
            require(self.inventory()==self.inventory_before,'full_object_inventory_changed_during_pair')
            core.private_json(root/'full-object-inventory.private.json',self.inventory_before)

    return PostCutoverBackup


def main():
    p=argparse.ArgumentParser();p.add_argument('action',choices=('check','backup'));a=p.parse_args()
    require(os.getuid()==0 and subprocess.check_output(['hostname']).strip()==b'junto-weaveops','junto_root_required')
    os.umask(0o077)
    runtime=BASE/'runtime'
    for name,expected in [('ainuoke_paired_backup.py',CORE_SHA),('ainuoke_recovery_gate.py',GATE_SHA)]:
        require(hashlib.sha256(protected(runtime/name)).hexdigest()==expected,'backup_core_changed')
    policy_path=BASE/'post-cutover-backup-policy.private.json';raw=protected(policy_path);policy=json.loads(raw)
    require(policy['project']==PROJECT and policy['source']==SOURCE and policy['backupRoot']==str(BASE/'paired-backups'),'m5_target_changed')
    require(policy['uid']==0 and policy['tableCount']==147,'backup_policy_changed')
    sys.path.insert(0,str(runtime))
    spec=importlib.util.spec_from_file_location('m5_pinned_backup',runtime/'ainuoke_paired_backup.py')
    core=importlib.util.module_from_spec(spec);spec.loader.exec_module(core)
    b=backup_class(core)(policy);b.validate(require_running=True);public_resume_origin(core.read_config(b.config))
    if a.action=='check':
        print(json.dumps({'state':'M5_EXACT_TARGET_CHECK_PASS','servicesStopped':False,'backupCreated':False}));return
    approval=BASE/'maintenance-approved.private.json'
    approval_valid(json.loads(protected(approval)),hashlib.sha256(raw).hexdigest(),dt.datetime.now(dt.timezone.utc))
    consumed=approval.with_name('maintenance-approved-'+dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'.consumed')
    os.rename(approval,consumed)
    original=core.execute
    def bounded(*args,**kwargs):
        if b.deadline and not b.resuming:
            remaining=int(b.deadline-time.monotonic());require(remaining>0,'maintenance_work_budget_exhausted')
            kwargs['timeout']=min(kwargs.get('timeout',120),remaining)
        return original(*args,**kwargs)
    core.execute=bounded
    def interrupted(sig,_frame):raise core.Stop('interrupted_'+str(sig))
    signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted)
    result=None
    try:
        result=b.run()
        # The core's file-integrity state alone never authorizes off-host copying
        # after an uncertain child, failed recovery or incomplete cleanup.
        require(eligible_for_copy(result),'pair_or_recovery_not_verified')
    finally:
        receipt={'at':dt.datetime.now(dt.timezone.utc).isoformat(),'state':'MAINTENANCE_ENDED',
            'backupState':result.get('state') if result else 'FAILED','eligibleForCopy':eligible_for_copy(result),
            'originalServicesResumed':bool(result and result.get('originalServicesResumed'))}
        core.private_json(BASE/'maintenance.private.json',receipt,replace=True)
        original(['systemctl','start',UNIT],timeout=20)
    print(json.dumps({'state':'NEW_PAIR_VERIFIED_COPY_AND_RESTORE_PENDING','id':result['id'],'tables':result['tables'],'objects':result['objects'],'sourceRequests':0,'businessWrites':0}))


if __name__=='__main__':
    try:main()
    except Exception as e:
        print(json.dumps({'state':'M5_BACKUP_STOP','code':str(e) if isinstance(e,RuntimeError) else type(e).__name__}));raise SystemExit(1)
