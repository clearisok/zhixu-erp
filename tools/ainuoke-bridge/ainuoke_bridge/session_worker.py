"""Private NDJSON worker. One serialized capture at a time; token never leaves."""
import json
import sys
import uuid
from time import monotonic
from .capture_session import CaptureSession
from .selected_source_once import collect_selected, next_contract_no, next_source_id


class NextWindow:
    """One owner, one fresh directory pair. No cache across processes or discovery attempts."""
    def __init__(self, key):
        if not isinstance(key, str) or str(uuid.UUID(key, version=4)) != key:
            raise ValueError('invalid_next_window')
        self.key = key
        self.reset()

    def reset(self):
        self.pending_issues = None
        self.lookup = {}
        self.numbers = {}
        self.expires = 0
        self.owner = None

    def remember(self, before, after, owner, now):
        from .contracts import directory_identity_values
        from .pagination import row_multiset
        self.reset()
        def values(pages):
            return [directory_identity_values(r['values']) for p in pages for r in p['rows']]
        rows = values(after)
        if not rows or row_multiset(values(before)) != row_multiset(rows):
            return
        ids = set()
        lookup, numbers = {}, {}
        for r in rows:
            sid = next_source_id(r.get('id'))
            number = r.get('BillNo')
            raw = number if isinstance(number, str) else next_source_id(number)
            bill = next_contract_no(raw)
            if not sid or not bill or sid in ids or bill in lookup:
                return
            ids.add(sid)
            numbers[bill] = raw
            lookup[bill] = {'id': sid, 'inside': str(r.get('InsideOrderNo') or '').strip(),
                            'style': str(r.get('GoodsDesc') or '').strip()}
        self.numbers = numbers
        self.lookup, self.owner, self.expires = lookup, owner, now + 600

    def require(self, checked, owner, now):
        from .capture_failure import CaptureFault
        if (owner is not self.owner or owner.stopped
                or checked.get('materialReport') != '6087051' or len(checked['contracts']) != 1
                or checked['contracts'][0] not in self.lookup):
            raise CaptureFault('selected_source_scope_mismatch', 'SOURCE', 'DIRECTORY.WINDOW', retryable=False)
        if not owner.valid():
            raise CaptureFault('auth_expired', 'SOURCE', 'DIRECTORY.SESSION', retryable=False)
        if now >= self.expires:
            raise CaptureFault('next_directory_expired', 'BATCH', 'DIRECTORY.WINDOW')


def main():
    owner = CaptureSession()
    active, directory = {}, {}
    window = None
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
            tail = data.pop("nextIssues", None)
            if tail is not None and (not isinstance(tail, str) or data.get("nextLogistics") != "materials"
                                     or any(k in data for k in ("nextLedger", "nextCost", "nextWindow",
                                                                "nextOrderOnly", "nextDemands"))):
                raise ValueError("ledger_scope")
            order = data.pop("nextOrderOnly", False)
            if type(order) is not bool or order and (
                    policy != "integrity-v2" or not data.get("nextWindow") or
                    data.get("mode") != "catalog-contracts" or
                    any(k in data for k in ("nextDemands", "nextLogistics", "nextCost", "nextLedger"))):
                raise ValueError("invalid_order_scope")
            if "nextCost" in data:
                from .edge_cost import handle
                handle(owner, data, policy)
                continue
            key = data.pop('nextWindow', None)
            logistics = data.pop('nextLogistics', None)
            if key is not None and (policy != 'integrity-v2' or logistics is not None):
                raise ValueError('invalid_next_window')
            ledger = data.pop('nextLedger', None)
            if ledger is not None and logistics != 'materials':
                raise ValueError('ledger_scope')
            if logistics is not None:
                if (policy != 'integrity-v2' or data.get('mode') != 'catalog-discovery'
                        or data.get('contracts') != [] or logistics not in ('materials','invoices','declarations')):
                    raise ValueError('logistics_scope')
                trace = {}
                from .next_logistics import read_pair
                owner.bind(data)
                from .next_ledger import allowed, read_ledger
                if tail is not None:
                    from .next_issue_stage import finish
                    result = finish(window, owner, tail, data)
                elif ledger is not None:
                    numbers = window.numbers if window else None
                    if isinstance(ledger, dict) and ledger.get("report") == "6087051":
                        active = {}
                        result = read_ledger(ledger, directory, data, owner, started, trace=trace, numbers=numbers,
                                             lookup=window.lookup if window else None, window=window)
                        active = allowed(result)
                    else:
                        result = read_ledger(ledger, active, data, owner, started, trace=trace, numbers=numbers)
                else:
                    result = read_pair(logistics, data, owner, started, trace=trace)
                    if logistics == 'materials':
                        if window:
                            window.pending_issues = None
                        active = allowed(result)
                if 'problem' in result:
                    if window:
                        window.pending_issues = None
                    result.update(trace)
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
            if data['mode'] == 'catalog-discovery':
                window = NextWindow(key) if key is not None else None
            elif key is not None and (not (demand or order) or not window or key != window.key):
                raise ValueError('invalid_next_window')
            elif key is None:
                window = None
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
                                       **({'next_window': window, 'order_only': order} if window else {}),
                                       catalog_progress=page_saved if progress else None, catalog_resume=resume,
                                       request_progress=request_saved if audit_progress else None,
                                       recapture_pages=targets, recapture_progress=recapture_saved if targets else None)
            if policy == "integrity-v2" and data.get("mode") == "catalog-discovery":
                active = {}
                directory = {}
                if capture["result"] == "complete" and capture["reads"]:
                    if window:
                        directory = {key: set() for key in window.numbers}
                    else:
                        directory = {str(row["values"].get("BillNo") or "").strip(): set()
                                     for page in capture["reads"][0]["pages"] for row in page["rows"]}
            result = {'schemaVersion':'ainuoke-session-diagnostics.v1','capture':capture,'requests':events}
            if demand:
                from .capture_failure import CaptureFault, failure
                from .next_demands import next_demands
                try:
                    result['nextDemands'] = next_demands(data, capture, owner, started,
                                                         numbers=window.numbers if window else None)
                except CaptureFault as exc:
                    owner.stop()
                    capture.update(result="failed", failure=failure(exc))
                    result['nextDemands'] = []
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
