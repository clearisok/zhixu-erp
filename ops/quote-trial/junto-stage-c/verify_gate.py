"""Read-only freeze/single-writer evidence; never repair a failed condition."""
import argparse
import datetime as dt
import json
from pathlib import Path
import subprocess

from common import ROOT, SOURCE_PROJECT, TARGET_PROJECT, REHEARSAL_PROJECT, hostname, inspect, load_plan, require, run, sha


def source_cold(plan):
    require(hostname() == 'weaveops-server', 'wrong_host')
    state = json.loads((ROOT / 'hold.json').read_text())
    # An existing hook is not proof that the packet path is filtered. The live
    # forward probe producer is not implemented by this preflight-only task.
    require(state.get('liveNetworkProbe',{}).get('state')=='LIVE_OUTPUT_AND_DOCKER_FORWARD_NEGATIVE_PASS',
            'live_output_and_docker_forward_probe_missing_no_go')
    require(state['phase'] in ('SEALED', 'HANDOFF_COMMITTED'), 'source_not_sealed')
    rows = inspect(SOURCE_PROJECT)
    require(set(rows) == set(plan['sourceIds']) and all(rows[k]['Id'] == v for k, v in plan['sourceIds'].items()), 'source_identity_changed')
    require(not any(v['State']['Running'] for v in rows.values()), 'source_service_running')
    require(all(v['HostConfig']['RestartPolicy']['Name']=='no' for v in rows.values()), 'source_restart_policy_changed')
    helper=json.loads(run(['docker','inspect',state['helperId']]))[0]
    require(not helper['State']['Running'] and helper['HostConfig']['RestartPolicy']['Name']=='no','export_helper_not_cold')
    lan = json.loads(run(['docker', 'inspect', plan['lanId']]))[0]
    require(not lan['State']['Running'], 'lan_running')
    cron = run(['crontab', '-u', 'jackson', '-l'])
    require(cron == (ROOT / 'crontab.held').read_bytes(), 'scheduler_changed')
    for unit in ('zhixu-staging-backup.timer', 'zhixu-staging-healthcheck.timer',
                 'zhixu-staging-backup.service', 'zhixu-staging-healthcheck.service'):
        p = subprocess.run(['systemctl', 'is-active', unit], capture_output=True, text=True)
        require(p.stdout.strip() in ('inactive', 'failed', 'unknown'), 'maintenance_task_running')
    for chain in ('OUTPUT', 'DOCKER-USER'):
        run(['iptables', '-C', chain, '-j', 'WO_C_20261203'])
    from source_hold import owned_firewall
    owned=owned_firewall(state)
    require(set(owned['hooks'])=={'OUTPUT','DOCKER-USER'},'owned_firewall_incomplete')
    return {'state': 'SOURCE_COLD_SEAL_PASS', 'sourceProject': SOURCE_PROJECT,
            'sourceIds': plan['sourceIds'], 'phase': state['phase'],
            'maintenanceStartedAt': state['maintenanceStartedAt'], 't0': state['t0'],
            'sourceDataServicesStopped': True, 'lanStopped': True, 'schedulersHeld': True,
            'workerStarted': False}


def target_closed():
    require(hostname() == 'junto-weaveops', 'wrong_host')
    rows = inspect(TARGET_PROJECT)
    require(set(rows) == {'app', 'gateway', 'database', 'objects', 'objects-tls'}, 'new_target_incomplete')
    gateway = rows['gateway']
    require(not gateway['State']['Running'] and gateway['State']['StartedAt'].startswith('0001-'), 'gateway_was_started')
    require(not (ROOT / 'admission.json').exists(), 'admission_already_possible')
    rehearsal = inspect(REHEARSAL_PROJECT)
    require(not any(rehearsal[k]['State']['Running'] for k in ('app', 'gateway')), 'rehearsal_entry_not_closed')
    return {'state': 'TARGET_NEVER_ADMITTED_PASS', 'targetProject': TARGET_PROJECT,
            'gatewayId': gateway['Id'], 'gatewayStartedAt': gateway['State']['StartedAt'],
            'targetNeverAdmitted': True, 'gatewayRunning': False, 'rehearsalEntryClosed': True}


def target_cold_for_abort():
    require(hostname() == 'junto-weaveops', 'wrong_host')
    require(not (ROOT / 'admission.json').exists(), 'admission_receipt_possible_writes')
    require((ROOT / 'abort-intent.json').is_file(), 'abort_intent_required')
    rows = inspect(TARGET_PROJECT)
    # A failed/partial creation is acceptable only when every present entry and
    # app is cold, and the formal gateway has NEVER been started.
    for key in ('app', 'gateway'):
        if key in rows:
            require(not rows[key]['State']['Running'], 'target_entry_or_app_running')
    if 'gateway' in rows:
        require(rows['gateway']['State']['StartedAt'].startswith('0001-'), 'gateway_ever_started')
    return {'state': 'TARGET_COLD_FOR_ABORT', 'targetProject': TARGET_PROJECT,
            'gatewayEverStarted': False, 'admissionReceiptExists': False, 'abortIntent': True,
            'targetContainers': {k: v['Id'] for k, v in rows.items()}}


def main():
    p = argparse.ArgumentParser(); p.add_argument('mode', choices=['source-cold', 'target-closed', 'target-cold-for-abort'])
    p.add_argument('--plan', required=True); a = p.parse_args(); plan = load_plan(a.plan)
    result = {'source-cold': lambda: source_cold(plan), 'target-closed': target_closed,
              'target-cold-for-abort': target_cold_for_abort}[a.mode]()
    result.update({'at': dt.datetime.now(dt.timezone.utc).isoformat(), 'planSha256': sha(a.plan), 'mutations': 0})
    print(json.dumps(result))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print(json.dumps({'state': 'FAIL_OR_UNKNOWN_KEEP_CLOSED', 'code': str(e) if isinstance(e, RuntimeError) else type(e).__name__})); raise SystemExit(1)
