"""Explicit no-admission abort, before any possible formal writes only.

Shares an exclusive lock with admit.py. A persisted abort intent permanently
disables admission for this window. Does not touch the source or its database.
"""
import argparse
import datetime as dt
import json
import os

from common import ROOT, TARGET_PROJECT, hostname, inspect, load_plan, private_write, require, run, sha
from verify_gate import target_cold_for_abort


def main():
    p=argparse.ArgumentParser();p.add_argument('--plan',required=True);p.add_argument('--execute',required=True)
    a=p.parse_args();load_plan(a.plan,a.execute)
    require(hostname()=='junto-weaveops' and os.getuid()==0,'junto_root_required')
    import fcntl
    # May run even if restore has not created ROOT; never overwrite old files.
    if not ROOT.exists():ROOT.mkdir(mode=0o700)
    lock=open(ROOT/'.entry.lock','a');fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    require(not (ROOT/'admission.json').exists(),'possible_writes_reverse_migration_required')
    rows=inspect(TARGET_PROJECT)
    if 'gateway' in rows:
        require(rows['gateway']['State']['StartedAt'].startswith('0001-'),'gateway_started_reverse_migration_required')
    if not (ROOT/'abort-intent.json').exists():
        private_write(ROOT/'abort-intent.json',{'at':dt.datetime.now(dt.timezone.utc).isoformat(),'planSha256':sha(a.plan)})
    for key in ('gateway','app'):
        if key in rows:run(['docker','stop','--time','15',rows[key]['Id']],timeout=30)
    result=target_cold_for_abort()
    result.update({'at':dt.datetime.now(dt.timezone.utc).isoformat(),'planSha256':sha(a.plan),'mutations':'target admission disabled; entry/app stopped'})
    print(json.dumps(result))


if __name__=='__main__':
    try:main()
    except Exception as e:
        print(json.dumps({'state':'STOP_DO_NOT_REOPEN_SOURCE','code':str(e) if isinstance(e,RuntimeError) else type(e).__name__}));raise SystemExit(1)
