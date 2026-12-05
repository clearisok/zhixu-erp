"""Read-only maintenance clock. No automatic service recovery or admission."""
import argparse
import datetime as dt
import json
from pathlib import Path
from common import elapsed, require


def classify(start, admitted, now=None):
    minutes=elapsed(start,now)/60
    if admitted:return 'POST_ADMISSION_NO_SIMPLE_ROLLBACK',minutes
    if minutes>=90:return 'HARD_LIMIT_KEEP_SAFE_ISOLATION_ESCALATE',minutes
    if minutes>=60:return 'MANDATORY_ABORT_RESTORE_OLD_ONLY_AFTER_TARGET_COLD_PROOF',minutes
    if minutes>=55:return 'NO_GO_ABORT_NOW',minutes
    if minutes>=45:return 'FINAL_CHECKS_OR_ABORT_PREPARE',minutes
    return 'WITHIN_WINDOW',minutes


def main():
    p=argparse.ArgumentParser();p.add_argument('--hold',required=True);p.add_argument('--admission')
    a=p.parse_args();s=json.loads(Path(a.hold).read_text())
    require('maintenanceStartedAt' in s,'maintenance_not_started')
    code,minutes=classify(s['maintenanceStartedAt'],bool(a.admission and Path(a.admission).exists()))
    print(json.dumps({'at':dt.datetime.now(dt.timezone.utc).isoformat(),'state':code,'elapsedMinutes':round(minutes,2),'remainingUntilMandatoryAbortMinutes':max(0,60-minutes),'automaticMutations':0}))


if __name__=='__main__':main()
