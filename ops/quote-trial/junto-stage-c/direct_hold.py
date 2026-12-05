"""Approved direct-maintenance route; no firewall operations, no source HTTP.
Reuse pinned helper, held backup and cold seal. Preserve ACLs and old evidence.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time
import shutil

from common import ROOT,SOURCE_PROJECT,APP_IMAGE,hostname,load_plan,require,run,sha,sql,inspect,elapsed
from source_hold import prepare,pinned,record,state,check_no_work,seal,LAN,UNITS


def inventory(s):
    return json.loads(run(['docker','exec','-i',s['helperId'],'node','--input-type=module','-'],
        Path(__file__).with_name('full-object-inventory.mjs').read_bytes(),timeout=90))


def frozen_checks(s):
    rows=inspect(SOURCE_PROJECT)
    require(not any(rows[k]['State']['Running'] for k in ('app','gateway')),'business_entry_running')
    require(all(x['HostConfig']['RestartPolicy']['Name']=='no' for x in rows.values()),'restart_policy_changed')
    require(not json.loads(run(['docker','inspect',LAN]))[0]['State']['Running'],'lan_running')
    require(check_no_work(),'transactions_or_uploads_not_drained')
    clients=json.loads(sql(SOURCE_PROJECT,"BEGIN READ ONLY; SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend'; COMMIT;"))
    require(clients==0,'unexpected_database_client')
    actual=run(['docker','exec','-u','0',rows['database']['Id'],'cat','/var/lib/postgresql/data/pg_hba.conf'])
    require(hashlib.sha256(actual).hexdigest()==s['hbaHeldSha256'],'hba_changed')
    return rows


def denied_probe(s):
    # Exact original credentials, but a non-helper network source. No writes.
    code="""import pg from '/app/node_modules/pg/lib/index.js';
const c=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
try{await c.connect();console.log(JSON.stringify({rejected:false}));process.exitCode=2;}
catch(e){if(e.code!=='28000')throw Error('unexpected_connection_failure');console.log(JSON.stringify({rejected:true,code:e.code}));}
finally{await c.end().catch(()=>{});}"""
    name='weaveops-stagec-denied-probe-20261204'
    require(not run(['docker','ps','-aq','--filter','name=^/'+name+'$']).strip(),'probe_already_exists')
    result=json.loads(run(['docker','run','--rm','-i','--name',name,'--network',SOURCE_PROJECT+'_default',
        '--read-only','--env-file',str(ROOT/'export.env'),
        '--entrypoint','node',APP_IMAGE,'--input-type=module','-'],code.encode(),timeout=30))
    require(result.get('rejected') is True and result.get('code')=='28000','application_credentials_not_denied')
    require(not run(['docker','ps','-aq','--filter','name=^/'+name+'$']).strip(),'probe_cleanup_incomplete')
    return result


def rearm(plan):
    """New maintenance attempt ONLY after a proven restoration of the source.
    Preserve the aborted journal; never repeat DB/object initialization.
    """
    old=state();require(old['phase']=='ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL','previous_attempt_not_restored')
    rows=pinned(plan);require(all(x['State']['Running'] and x['State'].get('Health',{}).get('Status')=='healthy' for x in rows.values()),'source_not_healthy')
    require(not (ROOT/'bundle/database.dump').exists() and not (ROOT/'bundle/manifest.json').exists(),'existing_pair_requires_separate_reconciliation')
    bundle=ROOT/'bundle';names={x.name for x in bundle.iterdir()}
    if names=={'object-bundle'}:
        require(not any((bundle/'object-bundle').iterdir()),'partial_bundle_requires_separate_reconciliation')
    else:
        # Only explicitly marked incomplete output is eligible for preservation.
        # Complete or unknown pairs still require separate human reconciliation.
        require(names and all(x.is_dir() and not x.is_symlink() and x.name.startswith('incomplete-attempt')
            and (x/'quarantine.json').is_file()
            and not (x/'quarantine.json').is_symlink()
            and not any(p.is_symlink() for p in x.rglob('*'))
            and json.loads((x/'quarantine.json').read_text()).get('state')=='INCOMPLETE_NOT_A_RECOVERY_POINT'
            and not any(p.name in ('database.dump','manifest.json') for p in x.rglob('*'))
            for x in bundle.iterdir()),'partial_bundle_requires_separate_reconciliation')
    attempt=1
    while (ROOT/('attempt-'+str(attempt)+'-aborted')).exists():attempt+=1
    archive=ROOT/('attempt-'+str(attempt)+'-aborted');archive.mkdir(mode=0o700,exist_ok=False)
    for name in ('hold.json','hold-history.jsonl','crontab.before','crontab.held','pg_hba.before'):
        source=ROOT/name
        if source.exists():shutil.copyfile(source,archive/name);os.chmod(archive/name,0o600)
    # Keep partial files and globals, then create only a fresh export directory.
    # This is NOT database or storage initialization.
    os.rename(bundle,archive/'bundle')
    globals_file=ROOT/'database-globals.private.sql'
    if globals_file.exists():os.rename(globals_file,archive/globals_file.name)
    bundle.mkdir(mode=0o700);os.chown(bundle,1000,1000)
    (bundle/'object-bundle').mkdir(mode=0o700);os.chown(bundle/'object-bundle',1000,1000)
    run(['docker','start',old['helperId']])
    helper=json.loads(run(['docker','inspect',old['helperId']]))[0]
    require(helper['State']['Running'] and helper['HostConfig']['RestartPolicy']['Name']=='no','helper_not_ready')
    record({'plan':plan,'helperId':old['helperId'],'helperIp':helper['NetworkSettings']['Networks'][SOURCE_PROJECT+'_default']['IPAddress'],
        'sourceIds':plan['sourceIds'],'previousAttemptPreserved':archive.name,
        'sourceNetworkIPs':{k:[n['IPAddress'] for n in row['NetworkSettings']['Networks'].values() if n['IPAddress']] for k,row in rows.items()}},'PREPARED')


def freeze(plan):
    s=state();require(s['phase']=='PREPARED','not_prepared');rows=pinned(plan)
    require(check_no_work(),'inflight_or_unknown_before_maintenance')
    cron=run(['crontab','-u','jackson','-l']);(ROOT/'crontab.before').write_bytes(cron)
    kept=[]
    for line in cron.decode().splitlines(True):
        scoped='/data/issue174-phase3-20261126b/' in line or '/home/jackson/weaveops-staging-lan/' in line
        kept.append('# STAGEC-HOLD '+line if scoped and not line.lstrip().startswith('#') else line)
    held=''.join(kept).encode();(ROOT/'crontab.held').write_bytes(held)
    s['units']={}
    for unit in UNITS:
        s['units'][unit]={key:subprocess.run(['systemctl',action,unit],capture_output=True,text=True).stdout.strip()
            for key,action in [('active','is-active'),('enabled','is-enabled')]}
    lan=json.loads(run(['docker','inspect',LAN]))[0]
    s['lanRestartBefore']=lan['HostConfig']['RestartPolicy']['Name']
    s['protectionMode']='direct-maintenance-v1';s['maintenanceStartedAt']=dt.datetime.now(dt.timezone.utc).isoformat()
    record(s,'ARMING_HOLD')
    run(['crontab','-u','jackson','-'],held)
    for unit in UNITS:
        run(['systemctl','stop',unit])
        if unit.endswith('.timer') and s['units'][unit]['enabled']=='enabled':run(['systemctl','disable',unit])
    run(['docker','update','--restart=no',plan['lanId']])
    # Graceful stops drain ordinary application/upload streams; DB and MinIO stay up.
    for identifier in [plan['lanId'],rows['gateway']['Id'],rows['app']['Id']]:
        run(['docker','stop','--time','45',identifier],timeout=60)
    end=time.monotonic()+120
    while time.monotonic()<end:
        if check_no_work():break
        time.sleep(2)
    require(check_no_work(),'drain_timeout_no_backup')
    db=rows['database']['Id'];hba='/var/lib/postgresql/data/pg_hba.conf'
    original=run(['docker','exec','-u','0',db,'cat',hba]);(ROOT/'pg_hba.before').write_bytes(original)
    # ACL/role flags remain exact. Only the pinned read-only export helper may
    # authenticate over TCP. Local socket access remains controlled Docker admin.
    prefix=('host quote_trial quote_trial '+s['helperIp']+'/32 scram-sha-256\n'
        'host all all 0.0.0.0/0 reject\nhost all all ::/0 reject\n'
        'host replication all 0.0.0.0/0 reject\nhost replication all ::/0 reject\n').encode()
    run(['docker','exec','-i','-u','0',db,'sh','-c','cat > '+hba+'.stagec && chown postgres:postgres '+hba+'.stagec && chmod 600 '+hba+'.stagec && mv '+hba+'.stagec '+hba],prefix+original)
    sql(SOURCE_PROJECT,'SELECT pg_reload_conf();')
    require(json.loads(sql(SOURCE_PROJECT,'SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL;'))==0,'hba_invalid')
    require(json.loads(sql(SOURCE_PROJECT,"SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend';"))==0,'unexpected_existing_session_do_not_terminate_blindly')
    s['hbaHeldSha256']=hashlib.sha256(prefix+original).hexdigest()
    # Only a PG client is started, not the app or any external collector.
    s['databaseDeniedProbe']=denied_probe(s)
    frozen_checks(s)
    before=inventory(s);inv=ROOT/'bundle/full-object-inventory.before.json';inv.write_text(json.dumps(before));os.chown(inv,1000,1000)
    s['t0']=dt.datetime.now(dt.timezone.utc).isoformat();s['presignedUploadUrls']='not_implemented_in_pinned_attachment_route'
    record(s,'FROZEN')


def proof(plan):
    s=state();require(s.get('protectionMode')=='direct-maintenance-v1','wrong_protection_mode')
    require(s['phase'] in ('SEALED','HANDOFF_COMMITTED'),'not_cold_sealed')
    rows=pinned(plan)
    require(not any(x['State']['Running'] for x in rows.values()),'source_service_running')
    for identifier in [s['helperId'],plan['lanId']]:
        row=json.loads(run(['docker','inspect',identifier]))[0]
        require(not row['State']['Running'] and row['HostConfig']['RestartPolicy']['Name']=='no','auxiliary_not_cold')
    require(run(['crontab','-u','jackson','-l'])==(ROOT/'crontab.held').read_bytes(),'scheduler_changed')
    for unit in UNITS:
        require(subprocess.run(['systemctl','is-active',unit],capture_output=True,text=True).stdout.strip() in ('inactive','failed','unknown'),'maintenance_task_running')
    require(s['databaseDeniedProbe']=={'rejected':True,'code':'28000'},'database_rejection_unproven')
    return {'state':'SOURCE_COLD_SEAL_PASS','protectionMode':s['protectionMode'],'phase':s['phase'],
        't0':s['t0'],'maintenanceStartedAt':s['maintenanceStartedAt'],'planSha256':sha(PLAN_PATH),
        'at':dt.datetime.now(dt.timezone.utc).isoformat(),'sourceDataServicesStopped':True,'workerStarted':False}


def main():
    global PLAN_PATH
    parser=argparse.ArgumentParser();parser.add_argument('action',choices=['prepare','rearm','freeze','proof','seal','handoff'])
    parser.add_argument('--plan',required=True);parser.add_argument('--execute',required=True);parser.add_argument('--target-proof')
    a=parser.parse_args();PLAN_PATH=Path(a.plan);plan=load_plan(a.plan,a.execute)
    require(hostname()=='weaveops-server' and os.getuid()==0,'source_root_required');os.umask(0o077)
    if a.action=='prepare':prepare(plan)
    elif a.action=='rearm':rearm(plan)
    elif a.action=='freeze':freeze(plan)
    elif a.action=='seal':
        s=state();frozen_checks(s);before=json.loads((ROOT/'bundle/full-object-inventory.before.json').read_text())
        require(inventory(s)==before,'objects_changed_during_held_pair');seal(plan)
    elif a.action=='handoff':
        proof(plan);s=state();require(s['phase']=='SEALED' and elapsed(s['maintenanceStartedAt'])<55*60,'handoff_budget')
        target=json.loads(Path(a.target_proof).read_text())
        require(target['state']=='TARGET_NEVER_ADMITTED_PASS' and target['planSha256']==sha(a.plan) and elapsed(target['at'])<30,'target_fresh_proof_required')
        record(s,'HANDOFF_COMMITTED')
    if a.action in ('proof','handoff'):print(json.dumps(proof(plan)))
    else:print(json.dumps({'phase':state()['phase'],'workerStarted':False,'sourceRequests':0}))


if __name__=='__main__':main()
