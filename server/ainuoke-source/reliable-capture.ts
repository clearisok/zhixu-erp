import {checkNextDirectory,directoryScope,nextUnitKey,sharedDirectory,type NextWindow} from './next-directory.js';
import type {AinuokeReportSnapshot} from '../../features/ainuoke-api/model/ainuoke-api.js';
import type {CaptureFailure,CaptureFailureScope} from '../../features/ainuoke-api/model/ainuoke-capture-failure.js';
import {AINUOKE_PAGINATION,AINUOKE_PAGE_SIZE,reportPageCount,reportPageRows} from '../../features/ainuoke-api/model/ainuoke-pagination.js';
import {parseCollectorConfig,accountFingerprint,type CollectorConfig} from './collector.js';
import {SourceError,hash,canonical,inspect,pagesValid,sourceIdText,validateBundle} from './contract.js';
import {previewCatalog} from './catalog.js';
import {bindCollectedAddition,previewAdditions,hasCompleteEmptyColorEvidence,type AdditionBundle} from './additions.js';
import {captureFailure,sourceWideFailure} from './capture-failure.js';
import type {SelectedSourceRequest,SelectedSourceMetrics} from './selected-source-once.js';

export const RELIABLE_CAPTURE_VERSION='ainuoke-reliable-capture.v2';
export type ReliableRead={reportId:string;contract:string|null;phase:'primary'|'verification';queryContext:Record<string,string>;
 startedAt:string;finishedAt:string;outcome:'complete'|'failed';pages:AinuokeReportSnapshot[];requestCount:number;rowsReceived:number;
 failure?:CaptureFailure;rejectedResponse?:unknown};
export type ReliableEnvelope={nextWindow?:string;schemaVersion:typeof RELIABLE_CAPTURE_VERSION;mode:string;sourceFingerprint:string;selectedContracts:string[];
 pagination:{version:string;pageSize:number};databaseAccess:'none';sourceActivation:'not-activated';reads:ReliableRead[];
 contractFailures:Record<string,CaptureFailure>;result:'complete'|'failed';failure:CaptureFailure|null;resumePolicy:'fresh-report-only';
 metrics:SelectedSourceMetrics&{sourceRows:number}};
const reports=new Set(['6086103','6087105','6087050','6087051','6086405','6086408','6086875','6086354']);
const text=(value:unknown)=>String(value??'').normalize('NFKC').trim();
const contractNo=(value:unknown)=>text(value).toUpperCase().replace(/\s/gu,'');
const allScopes=new Set<CaptureFailureScope>(['REQUEST','REPORT','CONTRACT','BATCH','SOURCE']);
const counter=(pages:readonly AinuokeReportSnapshot[])=>{
 const counts=new Map<string,number>();for(const p of pages)for(const row of p.rows){const key=canonical(row.values);counts.set(key,(counts.get(key)??0)+1);}
 return [...counts].sort(([a],[b])=>a<b?-1:a>b?1:0);
};
function refuse(ruleId:string,actual:unknown,expected:unknown,scope:CaptureFailureScope='BATCH',code='capture_protocol_invalid'):never{
 const error=new Error(code),fault=captureFailure(error,{scope,ruleId,actual,expected,code,retryable:['report_content_changed','report_total_changed'].includes(code)});throw new SourceError(code,fault,{cause:error});
}
export function validateCaptureFailure(raw:unknown,scope:CaptureFailureScope):CaptureFailure{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return refuse('FAILURE.OBJECT',typeof raw,'failure object',scope);
 const f=raw as CaptureFailure;
 if(f.schemaVersion!=='ainuoke-sync-failure.v1'||typeof f.code!=='string'||!/^[a-z0-9_]{1,100}$/.test(f.code)||!allScopes.has(f.scope)
  ||typeof f.retryable!=='boolean'||typeof f.ruleId!=='string'||!/^[A-Z0-9_.]{1,100}$/.test(f.ruleId)
  ||typeof f.originalType!=='string'||typeof f.message!=='string'||f.message.length>2048||!Array.isArray(f.exceptionChain)||f.exceptionChain.length>8
  ||f.exceptionChain.some(e=>!e||typeof e.type!=='string'||typeof e.message!=='string'||e.message.length>2048||e.location!==null&&typeof e.location!=='string'))
  return refuse('FAILURE.CONTRACT','malformed failure','bounded typed failure',scope);
 return {...structuredClone(f),scope:sourceWideFailure(f.code)?'SOURCE':f.scope==='SOURCE'?scope:f.scope,
  retryable:!sourceWideFailure(f.code)&&f.retryable};
}
export function checkRead(read:ReliableRead,now:number,wide=false){
 if(!reports.has(read.reportId)||!['primary','verification'].includes(read.phase)||!['complete','failed'].includes(read.outcome)
  ||!Array.isArray(read.pages)||read.pages.length>28||!Number.isSafeInteger(read.requestCount)||read.requestCount<0
  ||!Number.isSafeInteger(read.rowsReceived)||read.rowsReceived<0||!Number.isFinite(Date.parse(read.startedAt))||!Number.isFinite(Date.parse(read.finishedAt))
  ||Date.parse(read.finishedAt)<Date.parse(read.startedAt))return refuse('REPORT.READ_ENVELOPE','invalid read','bounded report read');
 if(read.outcome==='failed'){validateCaptureFailure(read.failure,read.contract?'CONTRACT':'BATCH');return;}
 if(read.failure!==undefined||!read.pages.length)return refuse('REPORT.COMPLETE_EVIDENCE','missing pages','complete page series');
 pagesValid(read.pages,now,600000);
 const total=read.pages[0].total,limit=read.reportId==='6086103'?AINUOKE_PAGINATION.directoryMaxRows:AINUOKE_PAGINATION.reportMaxRows;
 const size=wide?1000:AINUOKE_PAGE_SIZE;
 if(total>limit||read.pages.length!==(wide?Math.max(1,Math.ceil(total/size)):reportPageCount(total)))return refuse('REPORT.PAGE_COUNT',{total,pages:read.pages.length},{maxRows:limit,pages:reportPageCount(total)},read.contract?'REPORT':'BATCH','report_paging_inconsistent');
 for(const [i,p]of read.pages.entries())if(p.schemaVersion!=='ainuoke-direct-read.v2'||p.reportId!==read.reportId||p.page!==i+1||p.pageSize!==size
  ||p.total!==total||!Array.isArray(p.rows)||p.rows.length!==(wide?Math.min(size,total-i*size):reportPageRows(total,i+1))||hash(p.queryContext)!==hash(read.queryContext))
  return refuse('REPORT.EXACT_PAGE',{page:p.page,pageSize:p.pageSize,total:p.total,rows:p.rows?.length},{page:i+1,pageSize:size,total,rows:Math.min(size,total-i*size)},read.contract?'REPORT':'BATCH','report_paging_inconsistent');
 if(read.requestCount<read.pages.length||read.rowsReceived!==total)return refuse('REPORT.REQUEST_ACCOUNTING',{requests:read.requestCount,rows:read.rowsReceived},{minimumRequests:read.pages.length,rows:total});
}
/** Compare full business multisets, including multiplicity. Page hashes/order are not business equality. */
type ReportEvidence=Pick<ReliableRead,'outcome'|'reportId'|'queryContext'|'contract'|'pages'>;
export function verifyReportPair(primary:ReportEvidence,verification:ReportEvidence){
 if(primary.outcome!=='complete'||verification.outcome!=='complete')return refuse('REPORT.TWO_COMPLETE_READS','failed read','two complete reads','REPORT','report_incomplete');
 if(primary.reportId!==verification.reportId||hash(primary.queryContext)!==hash(verification.queryContext)||primary.contract!==verification.contract)
  return refuse('REPORT.SAME_SCOPE','changed query','same contract/report/query','SOURCE','source_scope_mismatch');
 if(primary.pages[0].total!==verification.pages[0].total||hash(counter(primary.pages))!==hash(counter(verification.pages)))
  return refuse('REPORT.STABLE_MULTISET',{total:verification.pages[0].total,contentHash:hash(counter(verification.pages))},{total:primary.pages[0].total,contentHash:hash(counter(primary.pages))},'REPORT','report_content_changed');
 if(primary.pages.length>1&&primary.reportId!=='6086103')
  return refuse('REPORT.MULTIPAGE_IDENTITY',{reportId:primary.reportId,pages:primary.pages.length},'proved stable row identity or source snapshot','REPORT','report_identity_unproven');
}
function rejectSecret(value:unknown,secret:string):void{
 if(typeof value==='string'&&value.includes(secret))refuse('CAPTURE.SECRET_REFLECTION','redacted','no credential reflection','SOURCE','source_secret_field');
 if(Array.isArray(value))for(const v of value)rejectSecret(v,secret);
 else if(value&&typeof value==='object')for(const[k,v]of Object.entries(value)){rejectSecret(k,secret);rejectSecret(v,secret);}
}

// Before isolating an incomplete Next contract, check both reads and any
// refused response. A missing reference must not hide a foreign row later.
export function checkNextReferences(reads:ReliableRead[],contract:string,sourceId:string) {
 let missing=false;
 for(const read of reads){
  if(read.reportId!=='6087051'&&read.reportId!=='6087105')continue;
  const material=read.reportId==='6087051';
  const check=(row:Record<string,unknown>)=>{
   const bill=contractNo(row[material?'ExpContractNo':'BillNo']);
   const id=material?sourceIdText(row.ExpContractID):'';
   if((bill&&bill!==contract)||(id&&id!==sourceId))
    refuse('REPORT.ROW_CONTRACT','foreign detail row',contract,'SOURCE','source_scope_mismatch');
   if(!bill)missing=true;
  };
  for(const page of read.pages)for(const row of page.rows)check(row.values);
  const rejected=read.rejectedResponse as {rows?:unknown}|undefined;
  if(Array.isArray(rejected?.rows))for(const row of rejected.rows)check(row);
 }
 return missing;
}

// A directory mismatch precedes normal detail validation. The Next worker
// also checks these proofs before it can classify that mismatch as transient.
export function checkContractReports<T extends {insideOrderNo:string}>(value:ReliableEnvelope,contract:string,scopedRow:T|undefined,cfg:CollectorConfig,now:number,nextSourceId?:string){
   const reads=value.reads.filter(r=>r.contract===contract);
   const missing=nextSourceId&&checkNextReferences(reads,contract,nextSourceId);
   for(const read of reads)checkRead(read,now);
   const unitKey=nextSourceId?nextUnitKey:text;
   const scopedUnits=new Set<string>();
   for(const read of reads.filter(r=>r.reportId==='6087051'))for(const p of read.pages)for(const row of p.rows){
    if(!nextSourceId&&contractNo(row.values.ExpContractNo)!==contract)refuse('REPORT.ROW_CONTRACT','foreign material row',contract,'SOURCE','source_scope_mismatch');
    const inside=unitKey(row.values.insideorderno),prefix=row.values.lx==='面料'?'fabric':row.values.lx==='辅料'?'trim':null;
    if(inside&&prefix){if(row.values.cgmxid)scopedUnits.add(canonical([prefix==='fabric'?'6086405':'6086408',{insideOrderNo:inside}]));if(row.values.rkmxid)scopedUnits.add(canonical([prefix==='fabric'?'6086875':'6086354',{insideOrderNo:inside}]));}
   }
   for(const read of reads){
    const expected=read.reportId==='6087105'||read.reportId==='6087051'?{salesContractNo:contract}:read.reportId==='6087050'&&scopedRow?{insideOrderNo:scopedRow.insideOrderNo}:null;
    if(expected?hash(read.queryContext)!==hash(expected):!scopedUnits.has(canonical([read.reportId,read.queryContext])))refuse('REPORT.QUERY_SCOPE',read.queryContext,'bound report query','SOURCE','selected_source_query_refused');
    if(!nextSourceId&&read.reportId==='6087105'&&read.pages.some(p=>p.rows.some(r=>contractNo(r.values.BillNo)!==contract)))refuse('REPORT.ROW_CONTRACT','foreign colour row',contract,'SOURCE','source_scope_mismatch');
   }
   const recorded=value.contractFailures[contract];
   if(recorded){const f=validateCaptureFailure(recorded,'CONTRACT');throw new SourceError(f.code,f);}
   if(missing)refuse('REPORT.CONTRACT_REFERENCE','missing contract reference',contract,'CONTRACT','report_contract_missing');
   const groups=new Map<string,ReliableRead[]>();
   for(const r of reads){const key=canonical([r.reportId,r.queryContext]);groups.set(key,[...(groups.get(key)??[]),r]);}
   if(!groups.size)refuse('CONTRACT.REPORT_SET','empty','required colour/material reports','CONTRACT','source_contract_incomplete');
   const primary:ReliableRead[]=[];
   for(const group of groups.values()){
    const a=group.filter(r=>r.phase==='primary'),b=group.filter(r=>r.phase==='verification');
    if(a.length!==1||b.length!==1)refuse('REPORT.EXACT_PAIR',group.length,'one primary and one verification','REPORT','report_incomplete');
    verifyReportPair(a[0],b[0]);primary.push(a[0]);
   }
   const row=scopedRow;
   if(!row)refuse('CONTRACT.DIRECTORY_MEMBERSHIP',contract,'visible contract','CONTRACT','source_contract_not_visible');
   const mainId=cfg.materialReport??'6087050',main=primary.filter(r=>r.reportId===mainId),colours=primary.filter(r=>r.reportId==='6087105');
   if(main.length!==1||colours.length!==1)refuse('CONTRACT.REQUIRED_REPORTS',{main:main.length,colours:colours.length},'one material and colour query','CONTRACT','source_contract_incomplete');
   const unitQueries=new Set<string>();
   if(mainId==='6087051')for(const p of main[0].pages)for(const r of p.rows){
    if(contractNo(r.values.ExpContractNo)!==contract)refuse('REPORT.ROW_CONTRACT',contractNo(r.values.ExpContractNo),contract,'SOURCE','source_scope_mismatch');
    const inside=unitKey(r.values.insideorderno),fabric=r.values.lx==='面料',trim=r.values.lx==='辅料';
    if(inside&&(fabric||trim)){
     if(r.values.cgmxid)unitQueries.add(canonical([fabric?'6086405':'6086408',{insideOrderNo:inside}]));
     if(r.values.rkmxid)unitQueries.add(canonical([fabric?'6086875':'6086354',{insideOrderNo:inside}]));
    }
   }
   for(const read of reads){
    const expectedQuery=read.reportId==='6087105'||read.reportId==='6087051'?{salesContractNo:contract}:read.reportId==='6087050'?{insideOrderNo:row.insideOrderNo}:null;
    if(expectedQuery?hash(read.queryContext)!==hash(expectedQuery):!unitQueries.has(canonical([read.reportId,read.queryContext])))
     refuse('REPORT.QUERY_SCOPE',read.queryContext,'fixed scoped query','SOURCE','selected_source_query_refused');
    if(read.reportId==='6087105'&&read.pages.some(p=>p.rows.some(r=>contractNo(r.values.BillNo)!==contract)))
     refuse('REPORT.ROW_CONTRACT','foreign colour row',contract,'SOURCE','source_scope_mismatch');
   }
   return {primary,colours,row};
}

export async function validateReliableScope(input:unknown,config:CollectorConfig,request:SelectedSourceRequest,now=Date.now(),window?:NextWindow){
 const cfg=parseCollectorConfig(config);
 if(!input||typeof input!=='object'||Buffer.byteLength(JSON.stringify(input))>32*1024*1024)refuse('CAPTURE.ENVELOPE_BYTES','invalid envelope','bounded object');
 inspect(input);rejectSecret(input,cfg.password);
 const value=structuredClone(input) as ReliableEnvelope;
 const requested=request.mode==='catalog-discovery'?[]:'contracts'in request?[...request.contracts].sort():request.targets.map(t=>t.salesContractNo).sort();
 if(requested.some(c=>typeof c!=='string'))refuse('CAPTURE.CONTRACT_IDS','invalid contract','nonempty strings');
 const selected=requested as string[];
 const wide=!!window&&request.mode==='catalog-discovery';
 if(value.nextWindow!==window?.key || window&&(
  !window.key||cfg.operatorUsername!=='next-material'||cfg.materialReport!=='6087051'||
  (wide?!!window.directory:request.mode!=='catalog-contracts'||selected.length!==1||!window.directory)))
  refuse('CAPTURE.NEXT_WINDOW','invalid window','live Next directory or scoped detail','SOURCE','selected_source_scope_mismatch');
 if(value.schemaVersion!==RELIABLE_CAPTURE_VERSION||value.mode!==request.mode||value.sourceFingerprint!==accountFingerprint(cfg)
  ||hash(value.selectedContracts)!==hash(selected)||value.pagination?.version!==(wide?'next-directory.v1':AINUOKE_PAGINATION.version)||value.pagination.pageSize!==(wide?1000:AINUOKE_PAGE_SIZE)
  ||value.databaseAccess!=='none'||value.sourceActivation!=='not-activated'||value.resumePolicy!=='fresh-report-only')
  refuse('CAPTURE.BOUND_SCOPE','mismatching envelope','bound source/account/contracts/pagination','SOURCE','selected_source_scope_mismatch');
 const m=value.metrics;
 if(!m||m.networkRetries!==0||![0,1].includes(m.authRenewals)||![0,1].includes(m.logins)||!Number.isSafeInteger(m.reportRequests)||m.reportRequests<0||m.reportRequests>AINUOKE_PAGINATION.reportRequestLimit
  ||m.httpAttempts!==m.logins+m.reportRequests||!Number.isSafeInteger(m.sourceRows)||m.sourceRows<0||m.sourceRows>AINUOKE_PAGINATION.sourceRowLimit
  ||!Array.isArray(value.reads)||value.reads.length>80||value.reads.reduce((n,r)=>n+r.requestCount,0)!==m.reportRequests||value.reads.reduce((n,r)=>n+r.rowsReceived,0)!==m.sourceRows)
  refuse('CAPTURE.AGGREGATE_BUDGET','inconsistent or exceeded metrics','bounded measured requests and received rows');
 if(wide&&([value,value.pagination,...value.reads].some(v=>Object.keys(directoryScope(v)).length)||
   value.reads.some((r,i)=>i>1||r.phase!==(i?'verification':'primary')||r.reportId!=='6086103'||r.contract!==null||hash(r.queryContext)!==hash({}))))
  refuse('DIRECTORY.NEXT_SCOPE','unexpected scope','ordered unfiltered directory reads','SOURCE','source_scope_mismatch');
 for(const read of value.reads){
  if(read.contract!==null&&!selected.includes(read.contract))refuse('REPORT.CONTRACT_SCOPE',read.contract,selected,'SOURCE','source_scope_mismatch');
  if(read.contract===null)checkRead(read,now,wide);
 }
 if(value.result==='failed'){
  const fault=validateCaptureFailure(value.failure,'BATCH');throw new SourceError(fault.code,fault);
 }
 if(value.result!=='complete'||value.failure!==null||!value.contractFailures||typeof value.contractFailures!=='object'||Array.isArray(value.contractFailures))refuse('CAPTURE.RESULT','invalid result','typed complete result');
 const directoryReads=value.reads.filter(r=>r.contract===null);
 let directory:Awaited<ReturnType<typeof previewCatalog>>;
 if(window?.directory){
  if(directoryReads.length)refuse('DIRECTORY.UNEXPECTED','extra reads','shared pair only');
  directory=sharedDirectory(window,value.sourceFingerprint,selected[0],now);
 }else{
 if(directoryReads.length!==2||directoryReads.some(r=>r.reportId!=='6086103'||Object.keys(r.queryContext).length))refuse('DIRECTORY.FULL_PAIR','missing/shared query','one complete before/after directory');
 const before=directoryReads.find(r=>r.phase==='primary'),after=directoryReads.find(r=>r.phase==='verification');
 if(!before||!after||before.outcome!=='complete'||after.outcome!=='complete')refuse('DIRECTORY.COMPLETE','missing read','complete directory pair');
 if(wide)checkNextDirectory(before,after);
 for(const read of [before,after]){
  const rows=read.pages.flatMap(p=>p.rows),ids=rows.map(r=>text(r.values.id)),bills=rows.map(r=>contractNo(r.values.BillNo));
  if(ids.some(v=>!v)||bills.some(v=>!v)||new Set(ids).size!==rows.length||new Set(bills).size!==rows.length)
   refuse('DIRECTORY.UNIQUE_IDENTITY','ambiguous directory identity','unique nonempty id/BillNo','SOURCE','catalog_identity_ambiguous');
 }
 // previewCatalog classifies business drift separately from identity/scope. It
 // also proves directory id/BillNo uniqueness; do not substitute a page hash.
 directory=await previewCatalog({schemaVersion:'ainuoke-order-addition-discovery.v1',discoveryBefore:before.pages,discoveryAfter:after.pages},now,{reliable:true});
 }
 return {value,directory,selected,cfg,m};
}

export async function validateReliableCapture(input:unknown,config:CollectorConfig,request:SelectedSourceRequest,now=Date.now(),window?:NextWindow){
 const {value,directory,selected,cfg,m}=await validateReliableScope(input,config,request,now,window);
 const {discoveryBefore,discoveryAfter}=directory.bundle;
 const contracts:Record<string,{code:string;failure:CaptureFailure}|{addition:AdditionBundle;candidates:Awaited<ReturnType<typeof previewAdditions>>;materials:Awaited<ReturnType<typeof validateBundle>>}>={};
 for(const key of Object.keys(value.contractFailures))if(!selected.includes(key))refuse('FAILURE.CONTRACT_SCOPE',key,selected,'SOURCE','source_scope_mismatch');
 for(const contract of selected){
  try{
   const scopedRow=directory.rows.find(r=>r.salesContractNo===contract);
   const {primary,colours,row}=checkContractReports(value,contract,scopedRow,cfg,now,window?.directory?scopedRow?.sourceId:undefined);
   const colourPages=colours[0].pages as unknown as AdditionBundle['colors'][string];
   const addition:AdditionBundle={...directory.bundle,schemaVersion:'ainuoke-order-addition.v1',colors:{[contract]:colourPages}};
   const collected=bindCollectedAddition(addition,{sourceKey:cfg.sourceKey,accountFingerprint:value.sourceFingerprint},contract);
   const candidates=await previewAdditions(addition,[contract],[],now,600000,{allowIncompleteHeader:true,collected});
   if(candidates.candidates.some(c=>c.colorDetailStatus!=='usable')&&!hasCompleteEmptyColorEvidence(colourPages,contract))throw new SourceError('source_color_incomplete');
   const materialPages=primary.filter(r=>r.reportId!=='6087105').flatMap(r=>r.pages);
   const materials=await validateBundle({schemaVersion:'ainuoke-server-source.v1',discoveryBefore,discoveryAfter,materials:{[contract]:materialPages}},
    [{id:row.sourceId,version:1,salesContractNo:contract,styleNo:row.styleNo,insideOrderNo:row.insideOrderNo}],now,600000,!!window?.directory);
   contracts[contract]={addition,candidates,materials};
  }catch(error){
   const f=captureFailure(error,{scope:'CONTRACT',ruleId:'CONTRACT.BUSINESS_VALIDATION',contract},[cfg.password,cfg.username]);
   if(f.scope==='SOURCE')throw new SourceError(f.code,f,{cause:error});
   contracts[contract]={code:f.code,failure:f};
  }
 }
 if(request.mode==='catalog-discovery')return {result:'complete' as const,mode:'catalog-discovery' as const,metrics:m,bundle:directory.bundle,preview:directory,integrity:true as const};
 if(request.mode!=='catalog-contracts')refuse('CAPTURE.MODE',request.mode,'catalog scoped reliability capture');
 return {result:'complete' as const,mode:'catalog-contracts' as const,metrics:m,directory,contracts,integrity:true as const};
}
