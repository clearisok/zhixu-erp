import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {AsyncResource} from 'node:async_hooks';
import {resolve} from 'node:path';
import {parseCollectorConfig,type CollectorConfig} from './collector.js';
import {grantFor} from "./edge-policy.js";
import {SourceError,hash} from './contract.js';
import type {SelectedSourceRequest} from './selected-source-once.js';
import {validateCatalogCheckpointPage,type CatalogCollectionOptions} from './catalog-checkpoints.js';
import {validateRequestDiagnostics,type RequestDiagnostic} from './sync-diagnostics.js';

/** One owner per running worker, one in-flight capture. No token crosses stdout.
 * Transport uncertainty destroys the owner. A caller may replace it only inside
 * an explicitly bounded read-retry policy; creating an owner performs no login.
 */
export function createSessionCollector(start:typeof spawn=spawn, leased=false){
 let child:ChildProcessWithoutNullStreams|null=null,closed=false,identity:string|null=null;
 let directoryUntil=0, tail:{id:string;remaining:number}|undefined;
 let pending:{resolve:(v:unknown)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>;
  progress:Promise<void>;onPage?:CatalogCollectionOptions['onPage'];onRequest?:CatalogCollectionOptions['onRequest'];onRecapturePage?:CatalogCollectionOptions['onRecapturePage'];targets:number[];recaptured:unknown[];requests:RequestDiagnostic[];requestOpen:RequestDiagnostic|null;requestEvents:number;progressCount:number;progressBytes:number;finalReceived:boolean}|null=null;
 let buffered=Buffer.alloc(0),secret:string|null=null;
 const stop=(code='capture_session_stopped')=>{
  closed=true;const active=pending;pending=null;buffered=Buffer.alloc(0);
  if(active){clearTimeout(active.timer);active.reject(new SourceError(code));}
  child?.kill();
 };
 const collect=async(config:CollectorConfig,request:SelectedSourceRequest,options?:CatalogCollectionOptions & {nextCost?:string;nextWindow?:string;nextOrderOnly?:true;nextDemands?:boolean;nextLogistics?:'materials'|'invoices'|'declarations';nextIssues?:string;nextLedger?:{report:string;contracts:string[];issueRequest?:string}}):Promise<unknown>=>{
  const started=performance.now();
  const cfg=parseCollectorConfig(config);
  const grant=grantFor(cfg);
  const cost=options?.nextCost;
  const order=options?.nextOrderOnly;
  if(order!==undefined && (order!==true||grant?.phase!=='live'||!options?.nextWindow||
     request.mode!=='catalog-contracts'||request.contracts.length!==1||options.nextDemands!==undefined||
     cost!==undefined||options.nextLedger||options.nextLogistics||options.recapturePages||options.resumePages))
   throw new SourceError('selected_source_scope_invalid');
  if(cost!==undefined&&(grant?.phase!=="live"||request.mode!=="catalog-discovery"||!cost||cost.length>100||
     options?.nextWindow||options?.nextLedger||options?.nextLogistics||options?.nextDemands||options?.onPage||options?.onRequest))
    throw new SourceError("selected_source_scope_invalid");
  if(grant && (options?.capturePolicy!=="integrity-v2" || (!options.nextWindow && !options.nextLogistics && !cost)
    || (grant.phase==="verify" && options.nextLogistics))) throw new SourceError("selected_source_scope_invalid");
  if(closed||pending)throw new SourceError('capture_session_unavailable');
  if(request.mode!=='catalog-contracts'&&request.mode!=='catalog-discovery')throw new SourceError('selected_source_scope_invalid');
  if(!Array.isArray(request.contracts)||request.mode==='catalog-discovery'&&request.contracts.length!==0
   ||request.mode==='catalog-contracts'&&(request.contracts.length<1||request.contracts.length>25||new Set(request.contracts).size!==request.contracts.length
    ||request.contracts.some(c=>typeof c!=='string'||!/^[A-Z0-9][A-Z0-9/._-]{0,79}$/u.test(c))))throw new SourceError('selected_source_scope_invalid');
  if(options?.nextWindow!==undefined&&(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(options.nextWindow)
    ||cfg.operatorUsername!=='next-material'||cfg.materialReport!=='6087051'||options.capturePolicy!=='integrity-v2'||options.onPage||options.onRequest||options.nextLogistics
    ||(request.mode==='catalog-contracts'&&(!(options.nextDemands||order)||!child))))throw new SourceError('selected_source_scope_invalid');
  if(options?.nextDemands&&(options.capturePolicy!=='integrity-v2'||cfg.materialReport!=='6087051'||request.mode!=='catalog-contracts'||request.contracts.length!==1||cfg.operatorUsername!=='next-material'))throw new SourceError('selected_source_scope_invalid');
  if(options?.nextLogistics && (!['materials','invoices','declarations'].includes(options.nextLogistics)||options.capturePolicy!=='integrity-v2'||cfg.materialReport!=='6087051'||cfg.operatorUsername!=='next-material'||request.mode!=='catalog-discovery'||!child||options.onPage||options.onRequest))throw new SourceError('selected_source_scope_invalid');
  if(options?.nextLedger?.issueRequest!==undefined && (options.nextLedger.report!=='6087051'||
    process.env.WEAVEOPS_NEXT_DOMESTIC_ISSUES!=="1"||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(options.nextLedger.issueRequest)))
    throw new SourceError('selected_source_scope_invalid');
  if(options?.nextLedger&&(options.nextLogistics!=='materials'||!['6087051','6086257','6086259','6087047','6086875','6086354','6086930'].includes(options.nextLedger.report)
    ||!options.nextLedger.contracts.length||options.nextLedger.contracts.length>1400||options.nextLedger.contracts.some(k=>typeof k!=='string'||!k||k.length>120)))throw new SourceError('selected_source_scope_invalid');
  if(options?.nextIssues!==undefined && (process.env.WEAVEOPS_NEXT_DOMESTIC_ISSUES!=="1" ||
     options.nextLogistics!=="materials"||options.nextLedger||!tail||options.nextIssues!==tail.id))
   throw new SourceError('selected_source_scope_invalid');
  const binding=JSON.stringify([cfg.sourceKey,cfg.baseUrl,cfg.username,cfg.password,cfg.operatorUsername,cfg.materialReport,cfg.transportPolicy,grant&&hash(grant),options?.capturePolicy]);
  if(identity!==null&&identity!==binding){stop();throw new SourceError('source_account_mismatch');}identity=binding;
  if((options?.onPage||options?.resumePages)&&request.mode!=='catalog-discovery')throw new SourceError('selected_source_scope_invalid');
  const targets=options?.recapturePages??[];
  if(!Array.isArray(targets)||targets.length>28||new Set(targets).size!==targets.length||targets.some(p=>!Number.isSafeInteger(p)||p<1||p>28)
   ||targets.length&&(!options?.onRecapturePage||options.resumePages?.length))throw new SourceError('selected_source_scope_invalid');
  let timeout=options?.nextLogistics?320000:cost?218000:180000;
  if(options?.nextIssues!==undefined){
   // A stalled worker cannot use up the packing reserve or start a new window.
   timeout=Math.min(directoryUntil-started, tail!.remaining)-5000;
   tail=undefined;
   if(timeout<1000)throw new SourceError('source_timeout');
  }else if(options?.nextWindow && request.mode==='catalog-discovery'){
   directoryUntil=started+600000;
   tail=undefined;
  }else if(options?.nextLedger?.report==='6087051')tail=undefined;
  secret=cfg.password;
  if(!child){
   child=start(process.platform==='win32'?'python':'python3',['-m','ainuoke_bridge.session_worker'],{
    cwd:resolve('tools/ainuoke-bridge'),windowsHide:true,stdio:['pipe','pipe','pipe'],
    env:{...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1',
      ...(grant?{WEAVEOPS_EDGE_ROLE:grant.phase==="verify"?"verify":"public",WEAVEOPS_EDGE_GRANT:hash(grant)}:{})}});
   child.stderr.resume();child.on('error',()=>stop('source_collector_unavailable'));
   child.on('close',()=>{closed=true;if(pending&&!pending.finalReceived)stop('capture_session_closed');});child.stdin.on('error',()=>stop('capture_session_closed'));
   child.stdout.on('data',(chunk:Buffer)=>{
    if(!pending){stop('source_invalid');return;}
    buffered=Buffer.concat([buffered,chunk]);
    if(buffered.length>32*1024*1024){stop('source_limit');return;}
    let newline:number;
    while((newline=buffered.indexOf(10))>=0){
     const frame=buffered.subarray(0,newline);buffered=buffered.subarray(newline+1);
     try{
      const value=JSON.parse(frame.toString('utf8')),active=pending;
      if(!active||active.finalReceived)throw Error();
      if(value.schemaVersion==='ainuoke-request-event.v1'){
       if(!active.onRequest||Object.keys(value).sort().join(',')!=='diagnostic,phase,schemaVersion'||!['started','finished'].includes(value.phase)
        ||++active.requestEvents>162||frame.length>4096||secret&&frame.toString('utf8').includes(secret))throw Error();
       const d=validateRequestDiagnostics([value.diagnostic])[0];
       if(value.phase==='started'){if(active.requestOpen)throw Error();active.requestOpen=d;}
       else{if(!active.requestOpen||hash([d.kind,d.reportId,d.page])!==hash([active.requestOpen.kind,active.requestOpen.reportId,active.requestOpen.page]))throw Error();active.requestOpen=null;active.requests.push(d);}
       active.progress=active.progress.then(()=>active.onRequest!(value.phase,d));
       void active.progress.catch(()=>stop('sync_audit_progress_failed'));
      }else if(value.schemaVersion==='ainuoke-recapture-page.v1'){
       if(!active.onRecapturePage||Object.keys(value).sort().join(',')!=='page,schemaVersion'||secret&&frame.toString('utf8').includes(secret))throw Error();
       const page=validateCatalogCheckpointPage(value.page);
       if(page.page!==active.targets[active.recaptured.length])throw Error();
       active.recaptured.push(page);
       active.progress=active.progress.then(()=>active.onRecapturePage!(page));
       void active.progress.catch(()=>stop('catalog_diagnostic_write_failed'));
      }else if(value.schemaVersion==='ainuoke-catalog-page.v1'){
       if(!active.onPage||Object.keys(value).sort().join(',')!=='page,phase,schemaVersion'||!['before','after'].includes(value.phase)
        ||++active.progressCount>56||(active.progressBytes+=frame.length)>32*1024*1024||secret&&frame.toString('utf8').includes(secret))throw Error();
       const page=validateCatalogCheckpointPage(value.page);
       active.progress=active.progress.then(()=>active.onPage!(value.phase,page));
       void active.progress.catch(()=>stop('catalog_checkpoint_failed'));
      }else{
       if(value.schemaVersion!=='ainuoke-session-diagnostics.v1'||buffered.length||active.requestOpen
        ||active.onRequest&&hash(value.requests)!==hash(active.requests)
        ||active.targets.length&&hash(value.capture?.recapture)!==hash(active.recaptured))throw Error();
       active.finalReceived=true;
       void active.progress.then(()=>{if(pending!==active)return;pending=null;clearTimeout(active.timer);active.resolve(value);},()=>stop('catalog_checkpoint_failed'));
      }
     }catch{stop('source_invalid');return;}
    }
   });
  }
  return new Promise((resolveResult,reject)=>{
   pending={resolve:value=>{
     if(options?.nextLedger?.issueRequest)tail={id:options.nextLedger.issueRequest,remaining:300000-(performance.now()-started)};
     resolveResult(value);
    },reject,timer:setTimeout(()=>stop('source_timeout'),timeout),progress:Promise.resolve(),
    // The persistent child's stdout listener belongs to its first capture.
    // Bind durable callbacks to this capture's audit context before IPC arrives.
    onPage:options?.onPage?AsyncResource.bind(options.onPage):undefined,
    onRequest:options?.onRequest?AsyncResource.bind(options.onRequest):undefined,
    onRecapturePage:options?.onRecapturePage?AsyncResource.bind(options.onRecapturePage):undefined,
    targets:[...targets],recaptured:[],requests:[],requestOpen:null,requestEvents:0,progressCount:0,progressBytes:0,finalReceived:false};
   child!.stdin.write(JSON.stringify({baseUrl:cfg.baseUrl,username:cfg.username,password:cfg.password,contracts:request.contracts,
    mode:request.mode,...(order?{nextOrderOnly:true}:{}),...(cost?{nextCost:cost}:{}),...(options?.nextWindow?{nextWindow:options.nextWindow}:{}),...(options?.nextLogistics?{nextLogistics:options.nextLogistics}:{}),...(options?.nextLedger?{nextLedger:options.nextLedger}:{}),...(options?.nextIssues?{nextIssues:options.nextIssues}:{}),...(options?.nextDemands?{nextDemands:true}:{}),...(options?.capturePolicy?{capturePolicy:options.capturePolicy}:{}),...(cfg.materialReport&&request.mode==='catalog-contracts'?{materialReport:cfg.materialReport}:{}),
    ...(options?.onPage?{catalogProgress:true,catalogResume:options.resumePages??[]}:{}),
    ...(options?.onRequest?{auditProgress:true}:{}),
    ...(targets.length?{recapturePages:targets}:{}),
    ...(cfg.transportPolicy?{transportPolicy:cfg.transportPolicy}:{})})+'\n');
  });
 };
 return {collect,close:()=>stop(),available:()=>!closed,
  ...(leased?{interrupt:()=>{if(pending) stop("edge_lease_lost");}}:{})};
}
