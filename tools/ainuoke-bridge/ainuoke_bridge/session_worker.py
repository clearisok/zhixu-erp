"""Private NDJSON worker. One serialized capture at a time; token never leaves."""
import json
import sys
from time import monotonic
from .capture_session import CaptureSession
from .selected_source_once import collect_selected


def main():
    owner = CaptureSession()
    active, directory = {}, {}
    while True:
        line = sys.stdin.buffer.readline(32*1024*1024+2)
        if not line:
            return 0
        try:
            if len(line) > 32*1024*1024 or not line.endswith(b'\n'):
                raise ValueError('invalid_input')
            data = json.loads(line)
            started = monotonic()
            policy = data.pop('capturePolicy', None)
            logistics = data.pop('nextLogistics', None)
            ledger = data.pop('nextLedger', None)
            if ledger is not None and logistics != 'materials':
                raise ValueError('ledger_scope')
            if logistics is not None:
                if (policy != 'integrity-v2' or data.get('mode') != 'catalog-discovery'
                        or data.get('contracts') != [] or logistics not in ('materials','invoices','declarations')):
                    raise ValueError('logistics_scope')
                from .next_logistics import read_pair
                owner.bind(data)
                from .next_ledger import allowed, read_ledger
                if ledger is not None:
                    if isinstance(ledger, dict) and ledger.get("report") == "6087051":
                        active = {}
                        result = read_ledger(ledger, directory, data, owner, started)
                        active = allowed(result)
                    else:
                        result = read_ledger(ledger, active, data, owner, started)
                else:
                    result = read_pair(logistics, data, owner, started)
                    if logistics == 'materials':
                        active = allowed(result)
                sys.stdout.write(json.dumps({'schemaVersion':'ainuoke-session-diagnostics.v1',
                                            'requests':[], 'logistics':result},ensure_ascii=False)+'\n')
                sys.stdout.flush()
                if owner.stopped:
                    return 0
                continue
            demand = data.pop('nextDemands', False)
            if type(demand) is not bool or demand and (policy != 'integrity-v2'
                    or data.get('mode') != 'catalog-contracts'
                    or data.get('materialReport') != '6087051'
                    or len(data['contracts']) != 1):
                raise ValueError('invalid_demand_scope')
            if policy not in (None, 'integrity-v2'):
                raise ValueError('invalid_capture_policy')
            progress = data.pop('catalogProgress', False)
            audit_progress = data.pop('auditProgress', False)
            targets = data.pop('recapturePages', [])
            if type(audit_progress) is not bool:
                raise ValueError('invalid_audit_progress')
            resume = data.pop('catalogResume', [])
            if (type(progress) is not bool or not isinstance(resume,list)
                    or (progress or resume) and data.get('mode') != 'catalog-discovery'
                    or not progress and (resume or len(line) > 65536)):
                raise ValueError('invalid_catalog_checkpoint')
            if data.get('mode') not in ('catalog-contracts', 'catalog-discovery'):
                raise ValueError('invalid_mode')
            events = []
            def page_saved(phase, page):
                from .selected_source_once import reject_secret_values
                secrets = [data['password']]
                if owner.session:
                    secrets.append(owner.session.jwt_token)
                reject_secret_values(page, secrets)
                sys.stdout.write(json.dumps({'schemaVersion':'ainuoke-catalog-page.v1','phase':phase,'page':page},ensure_ascii=False)+'\n')
                sys.stdout.flush()
            def request_saved(phase, diagnostic):
                from .selected_source_once import reject_secret_values
                secrets = [data['password']]
                if owner.session:
                    secrets.append(owner.session.jwt_token)
                reject_secret_values(diagnostic, secrets)
                sys.stdout.write(json.dumps({'schemaVersion':'ainuoke-request-event.v1','phase':phase,'diagnostic':diagnostic},ensure_ascii=False)+'\n')
                sys.stdout.flush()
            def recapture_saved(page):
                from .selected_source_once import reject_secret_values
                reject_secret_values(page, [data['password'], owner.session.jwt_token] if owner.session else [data['password']])
                sys.stdout.write(json.dumps({'schemaVersion':'ainuoke-recapture-page.v1','page':page}, ensure_ascii=False)+'\n')
                sys.stdout.flush()
            if policy == 'integrity-v2':
                from .reliable_capture import collect_reliable
                collect = collect_reliable
                if resume or targets:
                    raise ValueError('checkpoint_pagination_policy_changed')
            else:
                collect = collect_selected
            capture = collect(data, diagnostics=events, session_owner=owner,
                                       catalog_progress=page_saved if progress else None, catalog_resume=resume,
                                       request_progress=request_saved if audit_progress else None,
                                       recapture_pages=targets, recapture_progress=recapture_saved if targets else None)
            if policy == "integrity-v2" and data.get("mode") == "catalog-discovery":
                active = {}
                directory = {str(row["values"].get("BillNo") or "").strip(): set()
                             for page in capture["reads"][0]["pages"] for row in page["rows"]
                             } if capture["result"] == "complete" and capture["reads"] else {}
            result = {'schemaVersion':'ainuoke-session-diagnostics.v1','capture':capture,'requests':events}
            if demand:
                from .next_demands import next_demands
                result['nextDemands'] = next_demands(data, capture, owner, started)
            sys.stdout.write(json.dumps(result, ensure_ascii=False) + '\n')
            sys.stdout.flush()
            if owner.stopped:
                return 0
        except (Exception, KeyboardInterrupt):
            owner.stop()
            sys.stdout.write('{"error":"capture_session_stopped"}\n')
            sys.stdout.flush()
            return 1


if __name__ == '__main__':
    sys.exit(main())
