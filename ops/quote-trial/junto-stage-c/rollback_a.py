"""Prepared rollback ONLY before formal admission. Two steps keep the old
public entry blocked until a fresh target-cold proof is checked again.
After admission/unknown writes: DO NOT run this; use reverse-full-migration plan.
"""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import subprocess

from common import ROOT, SOURCE_PROJECT, TARGET_PROJECT, hostname, inspect, load_plan, require, run, sha, sql, elapsed, wait_healthy
from source_hold import CHAIN, LAN, record, pinned, owned_firewall


def proof(path, plan_path):
    d=json.loads(Path(path).read_text());require(d['state']=='TARGET_COLD_FOR_ABORT'
      and d['targetProject']==TARGET_PROJECT and d['planSha256']==sha(plan_path)
      and d['gatewayEverStarted'] is False and d['admissionReceiptExists'] is False and d['abortIntent'] is True
      and elapsed(d['at'])<30,'fresh_never_written_target_cold_proof_required')


def main():
    p=argparse.ArgumentParser();p.add_argument('action',choices=['prepare','release'])
    p.add_argument('--plan',required=True);p.add_argument('--execute',required=True);p.add_argument('--target-proof',required=True)
    a=p.parse_args();plan=load_plan(a.plan,a.execute)
    require(hostname()=='weaveops-server' and os.getuid()==0,'source_root_required')
    proof(a.target_proof,a.plan)
    s=json.loads((ROOT/'hold.json').read_text())
    rows=pinned(plan)
    owned=owned_firewall(s)
    if a.action=='prepare':
        require(s['phase'] in ('PREPARED','ARMING_HOLD','FENCE_APPLYING','FENCE_INSTALLED_REQUIRES_LIVE_PROBES',
            'FENCE_PARTIAL_REQUIRES_RECONCILIATION','FROZEN','SEALED','HANDOFF_COMMITTED'),'unknown_hold_state')
        # Stop the export helper; retained container/files preserve evidence.
        run(['docker','stop','--time','10',s['helperId']],timeout=20)
        # Firewall remains in place. Allow ONLY original internal proxy/app
        # sources so they can become healthy before restoring public entry.
        existing=owned['chainPresent']
        if existing:
            s['firewall']['rollbackHooks']=owned['hooks']
            for key in ('app','gateway','objects-tls'):
                addresses=s.get('sourceNetworkIPs',{}).get(key)
                require(addresses,'original_container_ips_required_for_rollback')
                for address in addresses:
                    s['firewall']['rollbackIntent']=['-I',CHAIN,'1','-s',address,'-j','RETURN'];record(s,s['phase'])
                    run(['iptables',*s['firewall']['rollbackIntent']])
                    s['firewall']['rollbackChainRules']=run(['iptables','-S',CHAIN]).decode()
                    s['firewall']['rollbackIntent']=None;record(s,s['phase'])
        # Unchanged containers/volumes only; no pg_restore or old-backup overwrite.
        for key in ('database','objects','objects-tls'):
            run(['docker','start',plan['sourceIds'][key]])
        wait_healthy(SOURCE_PROJECT,['database'],timeout=60)
        if (ROOT/'pg_hba.before').exists():
            hba='/var/lib/postgresql/data/pg_hba.conf'
            run(['docker','exec','-i','-u','0',plan['sourceIds']['database'],'sh','-c',
                 'cat > '+hba+'.rollback && chown postgres:postgres '+hba+'.rollback && chmod 600 '+hba+'.rollback && mv '+hba+'.rollback '+hba],(ROOT/'pg_hba.before').read_bytes())
            sql(SOURCE_PROJECT,'SELECT pg_reload_conf();')
        for key in ('app','gateway'):run(['docker','start',plan['sourceIds'][key]])
        wait_healthy(SOURCE_PROJECT,['app','gateway','database','objects','objects-tls'],timeout=70)
        record(s,'ROLLBACK_INTERNAL_STARTED_REVALIDATE_HEALTH')
    else:
        require(s['phase']=='ROLLBACK_INTERNAL_STARTED_REVALIDATE_HEALTH','rollback_internal_not_prepared')
        # Probe inside exact containers: public/LAN flow remains blocked.
        for key in ('app','gateway','database','objects','objects-tls'):
            v=inspect(SOURCE_PROJECT)[key]
            require(v['State']['Running'] and v['State'].get('Health',{}).get('Status')=='healthy','old_health_not_ready')
        if (ROOT/'crontab.held').exists():
            require(run(['crontab','-u','jackson','-l'])==(ROOT/'crontab.held').read_bytes(),'concurrent_cron_change_do_not_overwrite')
            run(['crontab','-u','jackson','-'],(ROOT/'crontab.before').read_bytes())
        for u,v in s.get('units',{}).items():
            if u.endswith('.timer'):
                if v['enabled']=='enabled':run(['systemctl','enable',u])
                if v['active']=='active':run(['systemctl','start',u])
        for parent in owned['hooks']:run(['iptables','-D',parent,'-j',CHAIN])
        # Do not flush/delete the unrelated firewall, volumes, DB or history.
        if s.get('protectionMode')=='direct-maintenance-v1':
            require(s.get('lanRestartBefore') in ('no','unless-stopped','always','on-failure'),'original_lan_restart_policy_required')
            run(['docker','update','--restart='+s['lanRestartBefore'],plan['lanId']])
        run(['docker','start',plan['lanId']])
        record(s,'ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL')
    print(json.dumps({'state':s['phase'],'workerResumed':False,'databaseRestoredOverExisting':False}))


if __name__=='__main__':
    try:main()
    except Exception as e:
        print(json.dumps({'state':'STOP_KEEP_ENTRIES_ISOLATED','code':str(e) if isinstance(e,RuntimeError) else type(e).__name__}));raise SystemExit(1)
