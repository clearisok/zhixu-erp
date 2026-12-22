"""Independent read-only audit. Never imports a DB driver or starts a worker.

Local evidence is business data: use a private directory, exclude it from Git,
retain failures, and explicitly authorize deletion separately. Credentials and
HTTP/login payloads are never written. Partial report pages are never resumed.
"""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import json
import os
from pathlib import Path
from time import monotonic
from .ainuoke_client import AinuokeClient
from .contracts import REPORT_CATALOG, build_report_request
from .server_source import ProtectedTransport
from .pagination import PAGE_SIZE, LEGACY_PAGE_SIZE, POLICY, page_count, page_rows, row_multiset
from .capture_failure import CaptureFault, failure

VERSION='ainuoke-integrity-audit.v1'
DEFAULT_CONTRACTS=['PI2610-189','PI2610-192','PI2605-009','PI2606-057','PI2606-119','PI2607-271','PI2609-089']
NUMERIC_FIELDS=('TotalNum','Num','picnum','cgnum','goodsamount','rknum','OutStoreNum','CYNum')
REFERENCE_FIELDS=('id','ExpContractID','ExpContractDetailID','GoodsID','cgmxid','rkmxid','cymxid','ckmxid')

def canonical(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False)

def digest(value):
    return sha256(canonical(value).encode()).hexdigest()

def atomic_json(path,value):
    path=Path(path);temporary=path.with_name(path.name+'.pending')
    with temporary.open('w',encoding='utf-8',newline='\n') as stream:
        json.dump(value,stream,ensure_ascii=False,sort_keys=True,allow_nan=False)
        stream.flush();os.fsync(stream.fileno())
    os.replace(temporary,path)

def totals(rows):
    # Raw joined-row sums are diagnostic, NOT ERP transaction totals. Repeated
    # transaction references may repeat quantities; existing calculations stay.
    result={}
    for key in NUMERIC_FIELDS:
        numbers=[];invalid=0
        for row in rows:
            value=row.get(key)
            if value is None or value=='':continue
            try:
                number=Decimal(str(value))
                if not number.is_finite() or isinstance(value,bool):raise InvalidOperation()
                numbers.append(number)
            except (InvalidOperation,ValueError):invalid+=1
        if numbers or invalid:result[key]={'rawJoinedSum':str(sum(numbers,Decimal(0))),'invalidValues':invalid}
    return result

def compare_rows(before,after):
    a,b=row_multiset(before),row_multiset(after)
    removed,added=a-b,b-a
    def expand(counter):return [{'values':json.loads(k),'occurrences':n} for k,n in sorted(counter.items())]
    references={}
    for field in REFERENCE_FIELDS:
        x,y=Counter(str(r[field]) for r in before if r.get(field) not in (None,'')),Counter(str(r[field]) for r in after if r.get(field) not in (None,''))
        if x or y:references[field]={'beforeOccurrences':dict(x),'afterOccurrences':dict(y),'uniqueRowIdentityProven':False}
    # Field differences only for an observed one-to-one reference tuple. This
    # is an audit locator, never asserted as a globally unique server row id.
    def index(rows):
        result=defaultdict(list)
        for row in rows:
            key=tuple((k,str(row[k])) for k in REFERENCE_FIELDS if row.get(k) not in (None,''))
            if key:result[key].append(row)
        return result
    old,new=index(before),index(after);fields=[]
    for key in old.keys()&new.keys():
        if len(old[key])==len(new[key])==1:
            for name in old[key][0].keys()|new[key][0].keys():
                x,y=old[key][0],new[key][0]
                if (name in x,name in y,x.get(name),type(x.get(name)).__name__) != (name in y,name in x,y.get(name),type(y.get(name)).__name__):
                    fields.append({'observedReferences':dict(key),'field':name,'beforeExists':name in x,'afterExists':name in y,'before':x.get(name),'after':y.get(name)})
    return {'beforeRows':len(before),'afterRows':len(after),'sameBusinessMultiset':a==b,
            'sameOrder':before==after,'removedOccurrences':expand(removed),'addedOccurrences':expand(added),
            'identicalContentOccurrencesBefore':sum(n-1 for n in a.values()),'identicalContentOccurrencesAfter':sum(n-1 for n in b.values()),
            'referenceOccurrences':references,'fieldDifferences':fields,'beforeQuantities':totals(before),'afterQuantities':totals(after),
            'historicalOmissionConfirmed':False,'historicalAttribution':'unknown_without_contemporaneous_complete_evidence',
            'duplicateInterpretation':'equal content occurrences retained; may be lawful or pagination overlap'}

def read_pages(client,token,job,page_size,max_rows=10000,secrets=(),progress=None):
    definition=REPORT_CATALOG[job['reportKey']];rows=[];pages=[];total=None;requests=0;started=monotonic()
    try:
        for number in range(1,page_count(max_rows,page_size)+1):
            if monotonic()-started>POLICY['timeoutMs']/1000:raise CaptureFault('audit_timeout','REPORT','AUDIT.TIME_BUDGET',retryable=True)
            requests+=1
            page=client.read_report(definition,jwt_token=token,page=number,page_size=page_size,query_context=job['query'])
            encoded=canonical(page.rows)
            if any(secret and secret in encoded for secret in secrets):
                raise CaptureFault('source_secret_field','SOURCE','AUDIT.SECRET_REFLECTION',retryable=False)
            rows.extend(page.rows)
            pages.append({'page':number,'pageSize':page.page_size,'total':page.total,'rows':page.rows,'hash':digest(page.rows)})
            if progress:progress({'reportId':definition.report_id,'page':number,'pageSize':page_size,'reportedTotal':page.total,'pages':pages})
            total=page.total if total is None else total
            if total>max_rows or page.total!=total or page.page_index!=number or page.page_size!=page_size or len(page.rows)!=page_rows(total,number,page_size):
                raise CaptureFault('audit_paging_inconsistent','REPORT','AUDIT.EXACT_PAGE',actual={'total':page.total,'page':page.page_index,'pageSize':page.page_size,'rows':len(page.rows)},expected={'maxRows':max_rows,'total':total,'page':number,'pageSize':page_size,'rows':page_rows(total,number,page_size)},retryable=False)
            if number==page_count(total,page_size):break
        else:raise CaptureFault('audit_row_limit','REPORT','AUDIT.MAX_ROWS',retryable=False)
        # Business responses must never reflect the supplied password/token.
        encoded=canonical(rows)
        if any(secret and secret in encoded for secret in secrets):
            rows=[];pages=[];raise CaptureFault('source_secret_field','SOURCE','AUDIT.SECRET_REFLECTION',retryable=False)
        return {'result':'complete','rows':rows,'pages':pages,'reportedTotal':total,'requests':requests,'elapsedMs':round((monotonic()-started)*1000),
                'pageSize':page_size,'pageSizeSupportDemonstrated':any(len(p['rows'])>LEGACY_PAGE_SIZE for p in pages),
                'completeness':'single_response' if len(pages)==1 else 'unproven_without_stable_identity_or_snapshot'}
    except Exception as error:
        # Failure pages are diagnostic only and cannot become a checkpoint/head.
        from .capture_failure import redact
        return redact({'result':'failed','rows':rows,'pages':pages,'requests':requests,'elapsedMs':round((monotonic()-started)*1000),
                'pageSize':page_size,'failure':failure(error,scope='REPORT',rule_id='AUDIT.READ',secrets=secrets,contract=job['contract'],reportId=definition.report_id,page=requests,pageSize=page_size)},secrets)

def check_job(job):
    if set(job)-{'contract','reportKey','query','historical','database'} or job.get('reportKey') not in REPORT_CATALOG:raise ValueError('audit_job_invalid')
    if not isinstance(job.get('contract'),str) or not job['contract'] or len(job['contract'])>80:raise ValueError('audit_contract_invalid')
    definition=REPORT_CATALOG[job['reportKey']]
    build_report_request(definition,page=1,page_size=PAGE_SIZE,query_context=job['query'])
    if 'salesContractNo' in job['query'] and job['query']['salesContractNo']!=job['contract']:raise ValueError('audit_query_scope_invalid')
    if definition.report_id=='6086103':raise ValueError('audit_directory_must_be_shared_not_mislabelled_contract')

def run_audit(plan,output,client=None,token=None,secrets=(),retry_failed=False):
    if plan.get('schemaVersion')!=VERSION or not isinstance(plan.get('jobs'),list) or not 1<=len(plan['jobs'])<=100:raise ValueError('audit_plan_invalid')
    if type(plan.get('maxRows',10000)) is not int or not 1<=plan.get('maxRows',10000)<=10000:raise ValueError('audit_max_rows_invalid')
    for job in plan['jobs']:check_job(job)
    binding=digest({'plan':plan,'pagination':POLICY['version'],'sizes':[LEGACY_PAGE_SIZE,PAGE_SIZE]})
    output=Path(output);output.mkdir(parents=True,exist_ok=True)
    manifest_path=output/'progress.json'
    state=json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {'version':VERSION,'binding':binding,'jobs':{}}
    if state.get('binding')!=binding:raise ValueError('audit_checkpoint_scope_or_policy_changed')
    for index,job in enumerate(plan['jobs']):
        key=digest(job);old=state['jobs'].get(key)
        if old and (old['result']=='complete' or not retry_failed):continue
        if old and old['attempts']>=3:continue
        print(f"audit {index+1}/{len(plan['jobs'])} {job['contract']} {REPORT_CATALOG[job['reportKey']].report_id}",flush=True)
        path=output/(key+'.json');reads=[];report={'job':job,'capturedAt':datetime.now(timezone.utc).isoformat(),'reads':reads,'comparisons':{}}
        attempt=(old['attempts'] if old else 0)+1
        if client is not None:
            for size in (LEGACY_PAGE_SIZE,PAGE_SIZE):
                for pass_index in range(POLICY['verificationPasses']):
                    def progress(partial):
                        from .capture_failure import redact
                        atomic_json(output/(key+f'.attempt-{attempt}.size-{size}.pass-{pass_index}.partial.json'),redact(partial,secrets))
                        print(f"  page {partial['page']} size {size} total {partial['reportedTotal']}",flush=True)
                    reads.append(read_pages(client,token,job,size,plan.get('maxRows',10000),secrets,progress))
            for name,a,b in [('50-double-read',0,1),('500-double-read',2,3),('50-vs-500',0,2)]:
                if reads[a]['result']==reads[b]['result']=='complete':report['comparisons'][name]=compare_rows(reads[a]['rows'],reads[b]['rows'])
        current=reads[2]['rows'] if len(reads)>2 and reads[2]['result']=='complete' else None
        for name in ('historical','database'):
            if name in job:
                artifact=json.loads(Path(job[name]).read_text(encoding='utf-8'))
                # Caller must export a scoped artifact; unscoped DB dumps refused.
                if artifact.get('query',job['query'])!=job['query'] or artifact.get('contract')!=job['contract'] or artifact.get('reportId')!=REPORT_CATALOG[job['reportKey']].report_id or not isinstance(artifact.get('rows'),list):raise ValueError('audit_baseline_scope_invalid')
                report[name+'Rows']=len(artifact['rows'])
                if current is not None:report['comparisons'][name+'-vs-current']=compare_rows(artifact['rows'],current)
        if current is None and client is None and 'historical'in job and 'database'in job:
            x=json.loads(Path(job['historical']).read_text(encoding='utf-8'));y=json.loads(Path(job['database']).read_text(encoding='utf-8'))
            report['comparisons']['historical-vs-database']=compare_rows(x['rows'],y['rows'])
        report['result']='failed' if any(r['result']=='failed' for r in reads) else 'complete'
        report['publicationAllowed']=False
        # Replays retain every failed evidence file, including partial series.
        atomic_json(output/(key+f'.attempt-{attempt}.json'),report);atomic_json(path,report)
        state['jobs'][key]={'result':report['result'],'attempts':attempt,'file':path.name,'hash':digest(report)}
        atomic_json(manifest_path,state)
    return state

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('plan');parser.add_argument('output');parser.add_argument('--config');parser.add_argument('--retry-failed',action='store_true')
    args=parser.parse_args();plan=json.loads(Path(args.plan).read_text(encoding='utf-8'));client=None;token=None;secrets=[]
    try:
        if args.config:
            cfg=json.loads(Path(args.config).read_text(encoding='utf-8'))
            # Explicit independent read session; expired auth is never silently
            # renewed. No discovery of .env/shared worker credential stores.
            if cfg.get('authMode')!='existing-read-session' or cfg.get('sessionIsolationConfirmed') is not True:raise ValueError('independent_read_session_required')
            token=os.environ[cfg['tokenEnvironmentVariable']];secrets=[token]
            client=AinuokeClient(base_url=cfg['baseUrl'],transport=ProtectedTransport(),network_retries=0,timeout_seconds=45)
            if plan.get('sourceFingerprint')!=cfg.get('sourceFingerprint') or not plan.get('sourceFingerprint'):raise ValueError('audit_source_binding_required')
        state=run_audit(plan,args.output,client,token,secrets,args.retry_failed)
        print(json.dumps({'completed':sum(j['result']=='complete' for j in state['jobs'].values()),'failed':sum(j['result']=='failed' for j in state['jobs'].values()),'sourceWrites':0}))
        return 1 if any(j['result']=='failed' for j in state['jobs'].values()) else 0
    except Exception as error:
        # No raw exception/URL/config/authorization is printed.
        print(json.dumps({'result':'refused','type':type(error).__name__,'sourceWrites':0}));return 2

if __name__=='__main__':raise SystemExit(main())
