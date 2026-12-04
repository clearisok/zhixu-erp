"""Prepared final explicit step. Never call without user-approved Stage C GO.

Only starts the already-created exact new gateway. Does not start a Worker,
restore, migrate, alter DNS/Tunnel, or reopen the source on failure.
"""
import argparse
import datetime as dt
import json
import os
from pathlib import Path

from common import ROOT, TARGET_PROJECT, admission_allowed, hostname, inspect, load_plan, private_write, require, run, sha, verify_bundle
from verify_gate import target_closed


def fresh(receipt, seconds=30):
    t = dt.datetime.fromisoformat(receipt['at'])
    age = (dt.datetime.now(dt.timezone.utc) - t).total_seconds()
    require(0 <= age <= seconds, 'stale_or_future_cross_host_proof')


def main():
    p = argparse.ArgumentParser(); p.add_argument('--plan', required=True); p.add_argument('--execute', required=True)
    p.add_argument('--source-proof', required=True); p.add_argument('--acceptance', required=True)
    a = p.parse_args(); plan = load_plan(a.plan, a.execute)
    require(hostname() == 'junto-weaveops' and os.getuid() == 0, 'junto_root_required')
    import fcntl
    entry_lock = open(ROOT / '.entry.lock', 'a')
    fcntl.flock(entry_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    require(not (ROOT / 'abort-intent.json').exists(), 'target_admission_permanently_aborted')
    src = json.loads(Path(a.source_proof).read_text()); acc = json.loads(Path(a.acceptance).read_text())
    fresh(src)
    require(src['state'] == 'SOURCE_COLD_SEAL_PASS' and src.get('protectionMode')=='direct-maintenance-v1' and src['phase'] == 'HANDOFF_COMMITTED'
            and src['planSha256'] == sha(a.plan), 'source_commit_required')
    require(acc['state'] == 'ALL_REQUIRED_ACCEPTANCE_PASS' and acc['planSha256'] == sha(a.plan)
            and acc['targetProject'] == TARGET_PROJECT and acc['businessWrites'] == 0
            and all(acc[k] is True for k in ('database', 'objects', 'authenticatedDownloads', 'api', 'workerStopped', 'cleanupOff')),
            'necessary_acceptance_missing')
    manifest_sha = sha(ROOT / 'bundle/manifest.json')
    manifest = verify_bundle(ROOT / 'bundle', manifest_sha)
    require(acc['manifestSha256'] == manifest_sha and manifest['t0'] == src['t0']
            and manifest['maintenanceStartedAt'] == src['maintenanceStartedAt'], 'acceptance_pair_mismatch')
    closed = target_closed()
    require(admission_allowed(src['maintenanceStartedAt'], True, True, closed['targetNeverAdmitted']), 'admission_time_or_state_no_go')
    rows = inspect(TARGET_PROJECT)
    for service in ('app', 'database', 'objects', 'objects-tls'):
        require(rows[service]['State']['Running'] and rows[service]['State'].get('Health', {}).get('Status') == 'healthy', 'new_target_unhealthy')
    require(rows['gateway']['HostConfig']['PortBindings'] == {'8443/tcp': [{'HostIp': '100.125.216.46', 'HostPort': '18444'}]}, 'wrong_published_endpoint')
    # Persist BEFORE start; a missing Docker response is treated as possible new
    # writes and cannot be solved by simply restoring the old entry.
    receipt = {'state': 'ADMISSION_POSSIBLE', 'at': dt.datetime.now(dt.timezone.utc).isoformat(),
               'planSha256': sha(a.plan), 'sourceProofSha256': sha(a.source_proof),
               'acceptanceSha256': sha(a.acceptance), 'gatewayId': closed['gatewayId']}
    private_write(ROOT / 'admission.json', receipt)
    run(['docker', 'start', closed['gatewayId']], timeout=30)
    print(json.dumps({'state': 'GATEWAY_START_SUBMITTED_VERIFY_T1', 'possibleBusinessWrites': True,
                      'workerStarted': False, 'dnsChanged': False}))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print(json.dumps({'state': 'STOP_NO_AUTOMATIC_SOURCE_REOPEN', 'code': str(e) if isinstance(e, RuntimeError) else type(e).__name__})); raise SystemExit(1)
