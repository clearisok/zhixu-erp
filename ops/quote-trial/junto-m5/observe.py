"""M5 bounded read-only sampler. No restart, SQL writes, source HTTP or cleanup.

Configuration pins an existing project and exact containers. Raw application
errors/object inventories stay private; metrics contain counts and hashes only.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time


def now(): return dt.datetime.now(dt.timezone.utc)
def require(ok, code):
    if not ok: raise RuntimeError(code)


def call(argv, data=None, timeout=20):
    p=subprocess.run(argv,input=data,capture_output=True,timeout=timeout)
    require(p.returncode==0,'command_failed:'+Path(argv[0]).name)
    return p.stdout


def save(path,value):
    raw=json.dumps(value,sort_keys=True).encode();temp=path.with_suffix('.next')
    with temp.open('wb') as f:
        os.chmod(temp,0o600);f.write(raw);f.flush();os.fsync(f.fileno())
    os.replace(temp,path)


def cpu_delta(before,after):
    total=sum(after)-sum(before);idle=(after[3]+after[4])-(before[3]+before[4])
    if total<=0 or any(a<b for a,b in zip(after,before)):return None
    return round(100*(total-idle)/total,2)


def storage_gates(storage):
    errors=[]
    if storage.get('allObjectsReferenced') is not True:errors.append('STORAGE_REFERENCE_MISMATCH')
    if storage.get('multipart')!=0:errors.append('MULTIPART_UPLOAD_REQUIRES_REVIEW')
    if storage.get('versioning') is not False:errors.append('STORAGE_VERSIONING_CHANGED')
    return errors


def bounded_inventory(script):
    # A host-side docker CLI timeout does not kill daemon-owned exec children.
    # Bound this read-only Node process inside the application container too.
    return b'const m5Deadline=setTimeout(()=>process.exit(124),25000);m5Deadline.unref();\n'+script


def gates(rows,conf,db):
    errors=[]
    if set(rows)!=set(conf['services']):errors.append('SERVICE_SET_CHANGED')
    for name,pin in conf['services'].items():
        row=rows.get(name,{})
        if row.get('id')!=pin['id'] or row.get('image')!=pin['image']:errors.append('IDENTITY_CHANGED:'+name)
        if conf['mode']=='cold':
            if row.get('running') or row.get('restart')!='no':errors.append('OLD_SERVICE_NOT_COLD:'+name)
            if pin.get('startedAt') and row.get('startedAt')!=pin['startedAt']:errors.append('OLD_SERVICE_START_CHANGED:'+name)
        elif not row.get('running') or row.get('health')!='healthy':errors.append('SERVICE_UNHEALTHY:'+name)
        if conf['mode']=='formal' and row.get('restarts',0)>pin['restarts']:errors.append('RESTART_INCREASE:'+name)
    if db:
        if db['cleanup']:errors.append('CLEANUP_ENABLED')
        if db['jobs'].get('unknown',0) or db['jobs'].get('running',0):errors.append('UNKNOWN_OR_RUNNING_SYNC')
        if db['jobs'].get('queued',0)!=5:errors.append('QUEUED_CHANGED')
        if db['jobs'].get('complete',0)!=46837 or db['jobs'].get('failed',0)!=394:errors.append('SYNC_HISTORY_CHANGED')
        if db['paused']!=['selected_source_invalid']:errors.append('SYNC_PAUSE_CHANGED')
        if db['waitingLocks']:errors.append('WAITING_DATABASE_LOCKS')
        if db.get('unfinishedAttachments',0):errors.append('UNFINISHED_ATTACHMENT_REQUIRES_REVIEW')
    return errors


SQL="""BEGIN READ ONLY;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='3s';
SELECT jsonb_build_object('orders',(SELECT count(*) FROM sales_orders),
 'quotes',(SELECT count(*) FROM quote_center_quotes),'attachments',(SELECT count(*) FROM quote_attachments),
 'unfinishedAttachments',(SELECT count(*) FROM quote_attachments WHERE lifecycle<>'available'),
 'jobs',(SELECT jsonb_object_agg(status,n) FROM(SELECT status,count(*) n FROM ainuoke_sync_jobs GROUP BY status)j),
 'cleanup',(SELECT bool_or(storage_cleanup_enabled) FROM ainuoke_sync_controls),
 'paused',(SELECT jsonb_agg(paused_reason) FROM ainuoke_sync_controls),
 'dbBytes',pg_database_size(current_database()),
 'connections',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()),
 'activeTransactions',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND xact_start IS NOT NULL),
 'oldestTransactionSeconds',(SELECT coalesce(max(extract(epoch FROM now()-xact_start)),0)::int FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()),
 'waitingLocks',(SELECT count(*) FROM pg_locks WHERE NOT granted),
 'dbStats',(SELECT jsonb_build_object('commits',xact_commit,'rollbacks',xact_rollback,'deadlocks',deadlocks,'tempBytes',temp_bytes,'readBlocks',blks_read,'hitBlocks',blks_hit,'statsReset',stats_reset) FROM pg_stat_database WHERE datname=current_database()),
 'tableStats',(SELECT jsonb_agg(jsonb_build_object('table',relname,'inserted',n_tup_ins,'updated',n_tup_upd,'deleted',n_tup_del,'liveEstimate',n_live_tup,'deadEstimate',n_dead_tup,'heapBytes',pg_relation_size(relid),'indexBytes',pg_indexes_size(relid),'totalBytes',pg_total_relation_size(relid)) ORDER BY relname) FROM pg_stat_user_tables));
COMMIT;"""


def collect(conf,root):
    at=now();previous=json.loads((root/'latest.json').read_bytes()) if (root/'latest.json').exists() else None
    result={'at':at.isoformat(),'host':conf['host'],'mode':conf['mode'],'sourceRequests':0,'businessWrites':0,'errors':[]}
    require(call(['/usr/bin/hostname']).decode().strip()==conf['host'],'wrong_host')
    values=json.loads(call(['docker','inspect',*[x['id'] for x in conf['services'].values()]]))
    by_id={pin['id']:name for name,pin in conf['services'].items()}
    rows={by_id[x['Id']]:
        {'id':x['Id'],'image':x['Image'],'running':x['State']['Running'],
         'health':x['State'].get('Health',{}).get('Status'),'restarts':x['RestartCount'],
         'restart':x['HostConfig']['RestartPolicy']['Name'],'startedAt':x['State']['StartedAt']} for x in values}
    result['services']=rows
    names=call(['docker','ps','--format','{{.Names}}']).decode().splitlines()
    result['workerContainers']=[x for x in names if any(k in x for k in ('catalog-sync','ainuoke-worker','catalog-worker'))]
    if result['workerContainers']:result['errors'].append('WORKER_RUNNING')
    cpu=list(map(int,Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
    mem={k:int(v.split()[0])*1024 for k,v in (x.split(':',1) for x in Path('/proc/meminfo').read_text().splitlines())}
    result['resources']={'cpuTicks':cpu,'cpuBusyPercent':cpu_delta(previous['resources']['cpuTicks'],cpu) if previous and 'resources' in previous else None,
        'load':os.getloadavg(),'memoryTotal':mem['MemTotal'],'memoryAvailable':mem['MemAvailable'],
        'disks':{str(p):shutil.disk_usage(p)._asdict() for p in ('/','/data')},
        'diskstats':Path('/proc/diskstats').read_text().splitlines()}
    if conf['mode']=='formal':
        db=json.loads(call(['docker','exec','-i',conf['project']+'-database-1','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','quote_trial'],SQL.encode(),30))
        result['database']=db
        cfg=conf['formalRoot']+'/trial.conf'
        ca=conf['formalRoot']+'/tls/ca.pem'
        https=call(['curl','--silent','--show-error','--fail','--max-time','8','--noproxy','*','--cacert',ca,conf['origin']+'/api/v1/health'],timeout=12)
        result['https']={'certificateAndHostnameVerified':True,'bodySha256':hashlib.sha256(https).hexdigest(),'healthy':json.loads(https).get('status')=='ok' and json.loads(https).get('database')=='ready'}
        if not result['https']['healthy']:result['errors'].append('HTTPS_HEALTH_FAILED')
        tailscale=json.loads(call(['tailscale','status','--json']))
        result['tailscale']={'backend':tailscale.get('BackendState'),'online':tailscale.get('Self',{}).get('Online'),'addresses':tailscale.get('TailscaleIPs')}
        if result['tailscale']['backend']!='Running' or result['tailscale']['online'] is not True:result['errors'].append('TAILSCALE_OFFLINE')
        # Minute-level status/size only; full inventory every five minutes.
        last_inventory=previous.get('lastInventoryAt') if previous else None
        due=not last_inventory or (at-dt.datetime.fromisoformat(last_inventory)).total_seconds()>=300
        if due:
            inventory=json.loads(call(['docker','exec','-i','--user','1000:1000',conf['services']['app']['id'],'node','--input-type=module','-'],bounded_inventory(Path(conf['inventoryScript']).read_bytes()),35))
            save(root/('inventory-'+at.strftime('%Y%m%dT%H%M%SZ')+'.private.json'),inventory)
            result['storage']={'objects':len(inventory['objects']),'bytes':sum(x['bytes'] for x in inventory['objects']),
                'allObjectsReferenced':inventory['allObjectsExactlyReferenced'],'multipart':inventory['multipart'],'versioning':inventory['versioning']}
            result['lastInventoryAt']=at.isoformat()
        else:
            result['storage']=previous['storage'];result['lastInventoryAt']=last_inventory
        result['errors']+=storage_gates(result['storage'])
        since=previous['at'] if previous else conf['cutoverAt']
        result['logs']={}
        for name in ('app','gateway','database','objects','objects-tls'):
            p=subprocess.run(['docker','logs','--since',since,'--until',at.isoformat(),'--timestamps','--tail','1000',conf['services'][name]['id']],capture_output=True,timeout=12)
            require(p.returncode==0,'logs_unavailable')
            raw=p.stdout+b'\n'+p.stderr;lines=raw.splitlines()
            failures=[x for x in lines if re.search(rb'\b(error|exception|fatal|panic|unhandled)\b',x,re.I)]
            result['logs'][name]={'lines':len(lines),'failureLines':len(failures),'possiblyTruncated':len(lines)>=1000,'sha256':hashlib.sha256(raw).hexdigest()}
            if failures:
                path=root/(name+'-errors-'+at.strftime('%Y%m%dT%H%M%SZ')+'.private.log')
                path.write_bytes(b'\n'.join(failures));os.chmod(path,0o600);result['errors'].append('LOG_ERROR:'+name)
    else:db=None
    result['errors']+=gates(rows,conf,db)
    if previous:
        result['gapSeconds']=round((at-dt.datetime.fromisoformat(previous['at'])).total_seconds(),2)
        if result['gapSeconds']>150:result['errors'].append('SAMPLING_GAP')
    result['state']='PASS' if not result['errors'] else 'ATTENTION'
    return result


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--config',required=True);parser.add_argument('--loop',action='store_true');a=parser.parse_args()
    conf=json.loads(Path(a.config).read_bytes());root=Path(conf['evidenceRoot']);os.umask(0o077)
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    import fcntl
    with (root/'observer.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        while now()<dt.datetime.fromisoformat(conf['until']):
            started=time.monotonic()
            try:result=collect(conf,root)
            except Exception as e:result={'at':now().isoformat(),'state':'UNKNOWN','errors':[str(e) if isinstance(e,RuntimeError) else type(e).__name__],'host':conf['host']}
            with (root/'metrics.jsonl').open('a') as f:
                os.chmod(root/'metrics.jsonl',0o600);f.write(json.dumps(result)+'\n');f.flush()
            save(root/'latest.json',result)
            print(json.dumps({'at':result['at'],'state':result['state'],'errors':result['errors']}),flush=True)
            if not a.loop:break
            time.sleep(max(1,60-(time.monotonic()-started)))


if __name__=='__main__':main()
