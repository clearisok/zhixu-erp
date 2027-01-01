"""Versioned, bounded read evidence; no database, activation or business writes.

Read multiplicities are retained. A multi-page joined report without a proved
row identity/snapshot is unpublishable even when two counters happen to agree.
"""
from datetime import datetime, timezone
from hashlib import sha256
import json
from time import monotonic
from .ainuoke_client import AinuokeClient
from .contracts import REPORT_CATALOG, build_report_snapshot
from .server_source import validate_input, ProtectedTransport, identity
from .selected_source_once import BudgetTransport, BudgetClient, fingerprint, reject_secret_values
from .pagination import PAGE_SIZE, POLICY, page_count, row_multiset
from .capture_failure import CaptureFault, failure, redact

VERSION = 'ainuoke-reliable-capture.v2'


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def check_report_pair(primary, verification):
    """No dedup. This is an acceptance rule, not proof of a database snapshot."""
    if primary[0]['total'] != verification[0]['total']:
        raise CaptureFault('report_total_changed', rule_id='REPORT.STABLE_TOTAL',
                           actual=verification[0]['total'], expected=primary[0]['total'])
    before = [r['values'] for p in primary for r in p['rows']]
    after = [r['values'] for p in verification for r in p['rows']]
    if row_multiset(before) != row_multiset(after):
        raise CaptureFault('report_content_changed', rule_id='REPORT.STABLE_MULTISET',
                           actual={'rows':len(after)}, expected={'rows':len(before)})
    report = primary[0]['reportId']
    if len(primary) > 1:
        # Only the contract directory has an existing business invariant proving
        # the row id/BillNo relationship. Do not invent a joined 7051 tuple key.
        if report != '6086103':
            raise CaptureFault('report_identity_unproven', rule_id='REPORT.MULTIPAGE_IDENTITY', retryable=False,
                               actual={'pages':len(primary),'reportId':report}, expected='proved_stable_identity_or_source_snapshot')
        for rows in (before, after):
            ids = [str(r.get('id','')).strip() for r in rows]
            bills = [identity(r.get('BillNo')) for r in rows]
            if not all(ids) or len(set(ids)) != len(ids) or not all(bills) or len(set(bills)) != len(bills):
                raise CaptureFault('catalog_identity_ambiguous', 'SOURCE', 'DIRECTORY.UNIQUE_IDENTITY', retryable=False)
    return {'coverage':'stable-unique-directory' if len(primary)>1 else 'single-response-double-read',
            'multiplicity':'preserved','pageSizeSupport':'demonstrated' if any(len(p['rows'])>POLICY['legacyPageSize'] for p in primary) else 'not-demonstrated'}


class ReportReader:
    def __init__(self, client, budget, reads, progress=None):
        self.client, self.budget, self.reads, self.progress = client, budget, reads, progress

    @property
    def row_count(self):
        return self.client.received_rows

    def read(self, key, query, contract, phase):
        definition = REPORT_CATALOG[key]
        directory = key == 'order_discovery'
        maximum = POLICY['directoryMaxRows'] if directory else POLICY['reportMaxRows']
        record = {'reportId':definition.report_id,'contract':contract,'phase':phase,
                  'queryContext':query,'startedAt':timestamp(),'finishedAt':None,'outcome':'running','pages':[]}
        self.reads.append(record)
        requests_before, rows_before = self.budget.reports, self.row_count
        expected = None
        index = 1
        size = self.client.page_size
        # The private Next directory generation is not a legacy checkpoint.
        def count(total):
            if directory and size == 1000:
                return max(1, (total + size - 1) // size)
            return page_count(total, size)

        def expected_length(total):
            return min(size, max(0, total - (index - 1) * size))
        try:
            while index <= count(maximum):
                # Reserve a whole fresh directory after-pass before spending
                # detail budget. Earlier good contracts can still be validated.
                reserve_requests = 0 if directory else page_count(POLICY['directoryMaxRows'], self.client.page_size)
                reserve_rows = 0 if directory else POLICY['directoryMaxRows']
                expected_rows = size if expected is None else expected_length(expected)
                if self.budget.reports >= self.budget.report_limit-reserve_requests or self.row_count+expected_rows > POLICY['sourceRowLimit']-reserve_rows:
                    raise CaptureFault('capture_budget_exhausted','BATCH','CAPTURE.AGGREGATE_BUDGET',retryable=False,
                                       actual={'requests':self.budget.reports,'rows':self.row_count},
                                       expected={'requests':self.budget.report_limit,'rows':POLICY['sourceRowLimit']})
                self.client.last_page = None
                page = self.client.read_report(definition, jwt_token=self.client.session_owner.session.jwt_token if self.client.session_owner and self.client.session_owner.session else self.jwt,
                                               page=index,page_size=self.client.page_size,query_context=query)
                snapshot = build_report_snapshot(report_key=key,rows=page.rows,page=index,page_size=self.client.page_size,total=page.total,query_context=query).to_dict()
                reject_secret_values(snapshot,self.client.secrets)
                record['pages'].append(snapshot)
                expected = page.total if expected is None else expected
                if page.page_index!=index or page.page_size!=self.client.page_size or page.total!=expected or len(page.rows)!=expected_length(expected):
                    raise CaptureFault('report_paging_inconsistent',rule_id='REPORT.EXACT_PAGE',
                                       actual={'total':page.total,'page':page.page_index,'pageSize':page.page_size,'rows':len(page.rows)},
                                       expected={'total':expected,'page':index,'pageSize':self.client.page_size,'rows':expected_length(expected)})
                if directory and self.progress:
                    self.progress('before' if phase=='primary' else 'after',snapshot)
                if index == count(expected):
                    record['outcome']='complete';return record['pages']
                index += 1
            raise CaptureFault('report_row_limit',rule_id='REPORT.ROW_BUDGET',actual=expected,expected=maximum,retryable=False)
        except Exception as error:
            record['outcome']='failed'
            record['failure']=failure(error,scope='REPORT',rule_id='REPORT.READ',secrets=self.client.secrets,
                                      contract=contract,reportId=definition.report_id,page=index,pageSize=self.client.page_size,startedAt=record['startedAt'])
            # This reference is sanitized/bounded and is never a login payload.
            rejected = getattr(self.client,'last_page',None)
            if rejected is not None and (not record['pages'] or
                    directory and size == 1000 and getattr(error, 'code', None) == 'selected_source_row_limit' or
                    self.client.next_detail is not None and definition.report_id == '6087051' and
                    getattr(error, 'code', None) in ('report_contract_missing', 'selected_source_row_limit')):
                record['rejectedResponse']=redact({'total':rejected.total,'page':rejected.page_index,'pageSize':rejected.page_size,'rows':rejected.rows},self.client.secrets)
            elif getattr(error,'business_evidence',None) is not None:
                record['rejectedResponse']=redact(error.business_evidence,self.client.secrets)
            raise
        finally:
            record['finishedAt']=timestamp()
            record['requestCount']=self.budget.reports-requests_before
            record['rowsReceived']=self.row_count-rows_before

    def pair(self, key, query, contract):
        primary=self.read(key,query,contract,'primary')
        verification=self.read(key,query,contract,'verification')
        check_report_pair(primary,verification)
        return primary


def collect_reliable(data, transport=None, clock=monotonic, diagnostics=None, session_owner=None,
                     catalog_progress=None, request_progress=None, next_window=None, order_only=False, **_legacy_checkpoint):
    checked=validate_input(data)
    if checked.get('mode') not in ('catalog-contracts','catalog-discovery'):
        raise ValueError('reliable_capture_scope_invalid')
    if session_owner: session_owner.bind(checked)
    shared = next_window is not None and checked['mode'] == 'catalog-contracts'
    if order_only:
        import os
        from .edge_guard import ROLE
        if not shared or os.environ.get(ROLE) != "public":
            raise ValueError("invalid_order_scope")
    wide = next_window is not None and not shared
    if next_window is not None:
        if not session_owner or catalog_progress or request_progress:
            raise ValueError('invalid_next_window')
        if not shared:
            next_window.reset()
    reads, contract_failures = [], {}
    underlying=transport or ProtectedTransport(4*1024*1024)
    if diagnostics is not None:
        from .request_diagnostics import DiagnosticTransport
        underlying=DiagnosticTransport(underlying,diagnostics,clock,request_progress)
    if shared:
        from .next_demands import ExactContract
        underlying = ExactContract(underlying, next_window.numbers)
    budget=BudgetTransport(checked['baseUrl'],underlying,clock,POLICY['reportRequestLimit'])
    client=BudgetClient(AinuokeClient(base_url=checked['baseUrl'],transport=budget,network_retries=0,timeout_seconds=45),
                        budget,checked['contracts'],checked['mode'],checked.get('materialReport'),session_owner,
                        page_size=1000 if wide else PAGE_SIZE,next_detail=next_window.lookup if shared else None,
                        reuse_only=order_only)
    reader=ReportReader(client,budget,reads,catalog_progress)
    result={'schemaVersion':VERSION,'mode':checked['mode'],'sourceFingerprint':fingerprint(checked),
            'selectedContracts':sorted(checked['contracts']),'pagination':{'version':POLICY['version'],'pageSize':PAGE_SIZE},
            'databaseAccess':'none','sourceActivation':'not-activated','reads':reads,'contractFailures':contract_failures,
            'result':'complete','failure':None,'resumePolicy':'fresh-report-only'}
    if next_window is not None:
        result['nextWindow'] = next_window.key
        if wide:
            result['pagination'] = {'version':'next-directory.v1','pageSize':1000}
    try:
        if shared:
            next_window.require(checked, session_owner, clock())
        session=client.login(checked['username'],checked['password']);reader.jwt=session.jwt_token
        before=[] if shared else reader.read('order_discovery',{},None,'primary')
        lookup=next_window.lookup if shared else {}
        # For the Next discovery-only request, Node inspects both actual
        # passes before deciding if a boundary repeat is safe to reread.
        for page in ([] if wide else before):
            for row in page['rows']:
                values=row['values'];key=identity(values.get('BillNo'));source_id=str(values.get('id','')).strip()
                if not key or not source_id or key in lookup or any(v['id']==source_id for v in lookup.values()):
                    raise CaptureFault('catalog_identity_ambiguous','SOURCE','DIRECTORY.UNIQUE_IDENTITY',retryable=False)
                lookup[key]={'id':source_id,'inside':str(values.get('InsideOrderNo') or '').strip()}
        for contract in sorted(checked['contracts']):
            try:
                if contract not in lookup:
                    raise CaptureFault('source_contract_not_visible','CONTRACT','CONTRACT.DIRECTORY_MEMBERSHIP',retryable=False)
                # Reject locally before charging an HTTP attempt. A transport
                # refusal after budgeting has no matching request diagnostic.
                if shared and len(next_window.numbers[contract]) > 120:
                    raise CaptureFault('report_contract_key', 'CONTRACT', 'CONTRACT.WIRE_KEY', retryable=False)
                reader.pair('garment_color_size_details',{'salesContractNo':contract},contract)
                if order_only:
                    continue
                if checked.get('materialReport')=='6087051':
                    main=reader.pair('material_contract_statistics',{'salesContractNo':contract},contract)
                    if shared and not main[0]['total']:
                        raise CaptureFault('report_material_empty', 'CONTRACT', 'REPORT.MATERIAL_ROWS')
                    lookups=set()
                    for page in main:
                        for row in page['rows']:
                            values=row['values'];inside=values.get('insideorderno')
                            prefix={'面料':'fabric','辅料':'trim'}.get(values.get('lx'))
                            if prefix and isinstance(inside,str) and inside.strip():
                                for ref,suffix in [('cgmxid','purchase_units'),('rkmxid','inbound_units')]:
                                    if values.get(ref):lookups.add((prefix+'_'+suffix,inside.strip()))
                    if shared and any(len(inside) > 80 for _, inside in lookups):
                        raise CaptureFault('report_unit_key', 'CONTRACT', 'CONTRACT.UNIT_KEY', retryable=False)
                    for key,inside in sorted(lookups):reader.pair(key,{'insideOrderNo':inside},contract)
                else:
                    if not lookup[contract]['inside']:
                        raise CaptureFault('source_inside_order_missing','CONTRACT','CONTRACT.INSIDE_ORDER',retryable=False)
                    reader.pair('material_purchase_statistics',{'insideOrderNo':lookup[contract]['inside']},contract)
            except Exception as error:
                item=failure(error,scope='CONTRACT',rule_id='CONTRACT.COLLECTION',secrets=client.secrets,contract=contract)
                # Attach the exact report locator, not a guessed last HTTP cause.
                if reads and reads[-1]['contract']==contract:
                    last=reads[-1];item.update({k:v for k,v in {'reportId':last['reportId'],'page':last.get('failure',{}).get('page'),
                        'pageSize':PAGE_SIZE,'startedAt':last['startedAt']}.items() if v is not None})
                contract_failures[contract]=item
                if item['scope']=='SOURCE':raise
        if not shared:
            after=reader.read('order_discovery',{},None,'verification')
            if wide:
                next_window.remember(before, after, session_owner, clock())
    except Exception as error:
        result['result']='failed';result['failure']=failure(error,scope='BATCH',rule_id='CAPTURE.SHARED',secrets=client.secrets)
        if result['failure']['scope']=='SOURCE' and session_owner:session_owner.stop()
    result['metrics']={**budget.metrics(),'sourceRows':reader.row_count}
    # Each page was checked before retention; a final independent scan protects
    # exception text and future additions to this protocol as well.
    result=redact(result,client.secrets) if result['result']=='failed' and not reads else result
    reject_secret_values(result,client.secrets)
    return result
