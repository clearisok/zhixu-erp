import { cancelledOrder } from "./cancellation-policy.js";
import {AINUOKE_PAGE_SIZE} from '../../features/ainuoke-api/model/ainuoke-pagination.js';
import {captureFailure,sourceWideFailure} from './capture-failure.js';
import {retainCaptureProtocol,recordJobFailure} from './failure-evidence.js';
import type {CaptureFailure} from '../../features/ainuoke-api/model/ainuoke-capture-failure.js';
import {syncTier} from './sync-schedule.js';
import {withSyncAudit,auditAcquired,auditCaptureFailure,auditPublished,auditPublicationFailure,commitWithSyncAudit,auditRequestHandler,auditMetrics} from './sync-audit.js';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { TrustedIdentity } from '../auth/session.js';
import { appendOperationLog } from '../operation-logs/repository.js';
import { accountFingerprint, parseCollectorConfig, type CollectorConfig } from './collector.js';
import { hash, SourceError, validateBundle,sourceIdText,sourceUuidValid } from './contract.js';
import {locateSyncTarget, syncOrder} from './sync-target.js';
import { boundOrders, sourceActor, publishMaterialSnapshotsInTransaction } from './service.js';
import { requireAdditionProfile } from './additions.js';
import { refreshCollectedBoundOrderInTransaction } from './bound-order-refresh.js';
import { claimSyncJobs, enqueueAutomaticSync, type SyncJob } from './sync-queue.js';
import { validateSelectedSourceOnce, type SelectedSourceRequest } from './selected-source-once.js';
import { captureCatalogOnce } from './catalog-capture.js';
import {catalogScanDue,type CatalogCollectionOptions} from './catalog-checkpoints.js';
import { HttpError } from '../http/errors.js';
import {requirePermission} from '../auth/permissions.js';
import {createAinuokeSalesOrderInTransaction} from '../sales-orders/service.js';
import {lockEffectiveAttribution} from '../sales-orders/effective-attribution.js';
import { saveCatalogEvidence } from './catalog-evidence.js';
import { saveSharedPages, supportsSharedContent, businessDigest,type PackedPages } from './shared-content.js';
import {saveManualColorEvidence} from './manual-source-evidence.js';
import {CatalogConsistencyError,type CatalogChangeDiagnostic} from './catalog-consistency.js';
import {retainCatalogDifferences,recapturePagesFor,loadRecapturePages,recordStableRetry} from './catalog-diagnostics.js';
import { CatalogDiagnosticValidationError, collectCatalogDiagnostic, validateCatalogDiagnostic, diagnosticSummary, finishCaptureAttempt, retryDelayMs, retryableCapture, type RequestDiagnostic } from './sync-diagnostics.js';

type Identity = Pick<TrustedIdentity,'internalUserId'|'userId'>;
type Captured = Extract<Awaited<ReturnType<typeof validateSelectedSourceOnce>>, {mode:'catalog-contracts'}>;
type ContractCapture=Exclude<Captured['contracts'][string],{code:string}>;

async function publishContract(pool:Pool,identity:Identity,config:CollectorConfig,job:SyncJob,captured:ContractCapture&{directory:Captured['directory']},now:number,adoptNewOrders=false) {
  const c=await pool.connect();
  try {
    await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");await c.query("SET LOCAL statement_timeout='30s'");
    await lockEffectiveAttribution(c);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ainuoke-source:'+config.sourceKey]);
    const actor=await sourceActor(c,identity,true);
    await requireAdditionProfile(c,config.sourceKey,accountFingerprint(config),true);
    const settings=(await c.query('SELECT enabled,paused_reason,operator_id::text FROM ainuoke_sync_controls WHERE source_key=$1 FOR SHARE',[config.sourceKey])).rows[0];
    if(!settings?.enabled||settings.paused_reason||settings.operator_id!==actor.internalUserId)throw new SourceError('sync_worker_paused');
    const current=(await c.query('SELECT status,source_key,source_id,sales_contract_no,requested_by::text FROM ainuoke_sync_jobs WHERE id=$1 FOR UPDATE',[job.id])).rows[0];
    if(current?.status!=='running'||current.source_key!==config.sourceKey||current.source_key!==job.source_key||current.source_id!==job.source_id||current.sales_contract_no!==job.sales_contract_no)throw new SourceError('sync_job_changed');
    const requester=(await c.query('SELECT public_id::text FROM app_users WHERE id=$1',[current.requested_by])).rows[0];
    await sourceActor(c,{internalUserId:current.requested_by,userId:requester?.public_id??''},true);
    if((await c.query(`SELECT 1 FROM ainuoke_catalog_entries e
      WHERE e.source_key=$1 AND e.source_id=$2 AND ${cancelledOrder}`, [config.sourceKey,job.source_id])).rowCount)
      throw new SourceError('sync_contract_not_available');
    const observed=captured.directory.rows.find(r=>r.sourceId===job.source_id&&r.salesContractNo===job.sales_contract_no);
    if(!observed)throw new SourceError('source_visibility_changed');
    const saved=(await c.query('SELECT sales_contract_no FROM ainuoke_catalog_entries WHERE source_key=$1 AND source_id=$2 FOR UPDATE',[config.sourceKey,job.source_id])).rows[0];
    if(saved?.sales_contract_no!==job.sales_contract_no)throw new SourceError('catalog_identity_changed');
    let target=await syncOrder(c,job,accountFingerprint(config));
    if(!target&&adoptNewOrders){
      requirePermission(actor.permissions,'ainuoke.bind');
      const candidate=captured.candidates.candidates.find(item=>item.source.salesContractNo===job.sales_contract_no);
      if(!candidate||candidate.source.sourceId!==job.source_id)throw new SourceError('catalog_identity_changed');
      await createAinuokeSalesOrderInTransaction(c,actor,candidate,{materialPublication:'same_transaction',sourceEvidence:()=>saveManualColorEvidence(c,
       {sourceKey:config.sourceKey,accountFingerprint:accountFingerprint(config),sourceId:job.source_id,contract:job.sales_contract_no},captured.addition)});
      target=await syncOrder(c,job,accountFingerprint(config));
      if(!target)throw new SourceError('material_recovery_binding_missing');
    }
    // The collector already validated a single color scope. Preserve the
    // original object for the private receipt checked by the second preview.
    const singleAddition=captured.addition;
    const keys=Object.keys(singleAddition.colors);
    if(keys.length!==1||keys[0]!==job.sales_contract_no)throw new SourceError('addition_color_scope_mismatch');
    let orderId:string|null=null;
    let publicationRunId:string|null=null;
    let publicationCaptureId:string|null=null;
    let publicationMaterial:PackedPages|null=null;
    if(target) {
      // Only an existing trusted binding can update business Source mirrors.
      const result=await refreshCollectedBoundOrderInTransaction(pool,c,actor,
        {sourceKey:config.sourceKey,accountFingerprint:accountFingerprint(config),salesOrderId:target.id},singleAddition,job.id,now,job.kind==='automatic');
      orderId=result.orderId;
      const refreshed=await boundOrders(c,true,[target.id]);
      const next=refreshed[0];
      if(refreshed.length!==1||next.sourceLinkId!==target.sourceLinkId||next.sourceOwnerOrderId!==target.sourceOwnerOrderId
        ||next.salesContractNo!==job.sales_contract_no||next.attributionVersion!==target.attributionVersion
        ||next.attributionChangeId!==target.attributionChangeId)throw new SourceError('source_binding_conflict');
      target=next;
      const materialBundle={...captured.materials.bundle,materials:{[job.sales_contract_no]:captured.materials.bundle.materials[job.sales_contract_no]}};
      const materials=await validateBundle(materialBundle,refreshed,now,600000);
      publicationRunId=await publishMaterialSnapshotsInTransaction(c,actor,config.sourceKey,materials,refreshed);
      const published=await c.query(`SELECT to_jsonb(h)->>'verified_capture_id' AS verified_capture_id,to_jsonb(h)->'verified_material_manifest' AS verified_material_manifest FROM ainuoke_material_order_heads h
        JOIN ainuoke_material_source_snapshots s ON s.run_id=h.run_id AND s.sales_order_id=h.sales_order_id
        WHERE h.source_key=$1 AND h.sales_order_id=$2 AND h.run_id=$3 AND h.last_error_code IS NULL
        AND s.sales_contract_no=$4 AND s.source_link_id=$5 AND s.captured_order_version=$6`,
        [config.sourceKey,target.id,publicationRunId,job.sales_contract_no,refreshed[0].sourceLinkId,refreshed[0].version]);
      if(published.rowCount!==1)throw new SourceError('material_publication_not_readable');
      publicationCaptureId=published.rows[0].verified_capture_id;
      publicationMaterial=published.rows[0].verified_material_manifest;
    }
    const observationId=randomUUID(),directoryId=randomUUID();
    const captureId=publicationCaptureId??await saveCatalogEvidence(c,config.sourceKey,accountFingerprint(config),captured.directory.bundle);
    const shared=await supportsSharedContent(c);
    const scope={sourceKey:config.sourceKey,accountFingerprint:accountFingerprint(config),sourceId:job.source_id,contract:job.sales_contract_no};
    const colorContent=shared?await saveSharedPages(c,{...scope,kind:'colors'},singleAddition.colors[job.sales_contract_no]):null;
    const materialContent=shared?(publicationMaterial??await saveSharedPages(c,{...scope,kind:'materials'},captured.materials.bundle.materials[job.sales_contract_no])):null;
    const evidence=shared?{schemaVersion:'ainuoke-contract-observation.v3',captureId,contract:job.sales_contract_no,sourceId:job.source_id,colors:colorContent,materials:materialContent}
     :{schemaVersion:'ainuoke-contract-observation.v2',captureId,colors:singleAddition.colors,materials:captured.materials.bundle.materials[job.sales_contract_no]};
    await c.query(`INSERT INTO ainuoke_catalog_runs(id,source_key,account_fingerprint,request_id,actor_user_id,captured_at,discovery,content_hash,capture_evidence_id)
      VALUES($1,$2,$3,$4,$5,$6,'[]'::jsonb,$7,$8)`,[directoryId,config.sourceKey,accountFingerprint(config),job.id,actor.internalUserId,captured.directory.capturedAt,
      captured.directory.contentHash,captureId]);
    // Only this contract's current catalogue row is refreshed. The full directory
    // capture is retained as identity evidence, not silently published for others.
    await c.query(`UPDATE ainuoke_catalog_entries SET inside_order_no=$3,style_no=$4,customer_name=$5,brand_name=$6,quantity=$7,
      contract_date=$8,delivery_date=$9,lifecycle_status_raw=$10,visible=true,observed_run_id=$11 WHERE source_key=$1 AND source_id=$2`,
      [config.sourceKey,job.source_id,observed.insideOrderNo,observed.styleNo,observed.customerName,observed.brandName,observed.quantity,observed.contractDate,observed.deliveryDate,observed.lifecycleStatusRaw,directoryId]);
    const observationValues=[observationId,config.sourceKey,job.source_id,job.id,new Date(now),JSON.stringify(evidence),hash(evidence),captureId];
    let businessChanged=true;
    if(shared){
      const stateHash=businessDigest({schemaVersion:'ainuoke-contract-state.v1',scope,materials:materialContent!.contentId,colors:colorContent!.contentId,
       directory:captured.directory.bundle.discoveryAfter.flatMap(p=>p.rows).filter(r=>sourceIdText(r.values.id)===job.source_id).map(r=>r.values),
       target:target??null});
      const prior=(await c.query(`SELECT o.business_hash FROM ainuoke_contract_sync_state s JOIN ainuoke_contract_observations o ON o.id=s.observation_id WHERE s.source_key=$1 AND s.source_id=$2`,[config.sourceKey,job.source_id])).rows[0];
      businessChanged=prior?.business_hash!==stateHash;
      await c.query(`INSERT INTO ainuoke_contract_observations(id,source_key,source_id,job_id,captured_at,evidence,content_hash,capture_evidence_id,business_hash,record_kind)
       VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10)`,[...observationValues,stateHash,prior?.business_hash===stateHash?'confirmation':'change']);
    }else await c.query(`INSERT INTO ainuoke_contract_observations(id,source_key,source_id,job_id,captured_at,evidence,content_hash,capture_evidence_id) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,observationValues);
    if(shared){
      // Set structured references at INSERT time; immutable observations cannot be patched afterwards.
      // The database trigger validates the manifest references and their full trusted scope.
      if(target)await c.query('UPDATE ainuoke_material_order_heads SET verified_observation_id=$3 WHERE source_key=$1 AND sales_order_id=$2',[config.sourceKey,target.id,observationId]);
    }
    await c.query(`INSERT INTO ainuoke_contract_sync_state(source_key,source_id,observation_id,last_success_at,last_attempt_at,last_error_code,last_diagnostic) VALUES($1,$2,$3,$4,$4,NULL,NULL)
      ON CONFLICT(source_key,source_id) DO UPDATE SET observation_id=excluded.observation_id,last_success_at=excluded.last_success_at,last_attempt_at=excluded.last_attempt_at,last_error_code=NULL,last_diagnostic=NULL`,[config.sourceKey,job.source_id,observationId,new Date(now)]);
    const result={code:'complete',orderId,publicationRunId,publicationStatus:orderId?'published':'catalog_only',observedAt:new Date(now).toISOString(),contract:job.sales_contract_no,businessChanged,
      colorLines:captured.candidates.candidates.find(c=>c.source.salesContractNo===job.sales_contract_no)?.colors.length??0,
      materialRows:captured.materials.bundle.materials[job.sales_contract_no]
        .filter(p=>p.reportId==='6087050'||p.reportId==='6087051').reduce((n,p)=>n+p.rows.length,0)};
    await c.query("UPDATE ainuoke_sync_jobs SET status='complete',finished_at=$2,result=$3::jsonb WHERE id=$1",[job.id,new Date(now),JSON.stringify(result)]);
    await appendOperationLog(c,actor,{module:'艾诺科同步',action:'采集艾诺科来源',entityType:'AinuokeCatalogRun',entityId:directoryId,
      metadata:{sourceOnly:true,sourceKey:config.sourceKey,automatic:job.kind==='automatic',jobId:job.id,requestedBy:current.requested_by},afterData:{objectName:job.sales_contract_no,values:{result:'同步成功'}}});
    await auditPublished(c,config.sourceKey,observationId,singleAddition.colors[job.sales_contract_no],job.sales_contract_no,target?undefined:['ainuoke_contract_observations']);
    if(!target)await auditPublished(c,config.sourceKey,observationId,captured.materials.bundle.materials[job.sales_contract_no],job.sales_contract_no,['ainuoke_contract_observations']);
    await auditPublished(c,config.sourceKey,directoryId,captured.directory.bundle,'',['ainuoke_catalog_capture_evidence','ainuoke_catalog_runs','ainuoke_catalog_entries']);
    await commitWithSyncAudit(c);return result;
  }catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;}finally{c.release();}
}
async function failJob(pool:Pool,fingerprint:string,job:SyncJob,code:string,unknown=false,options:{diagnostics?:RequestDiagnostic[]|null;catalogChange?:CatalogChangeDiagnostic;recapturePages?:number[];diagnosticsPersisted?:boolean;retry?:boolean;pauseCapture?:boolean;fault?:CaptureFailure;now?:number}={}) {
  const fault=options.fault??captureFailure(new SourceError(code),{scope:unknown?'SOURCE':'CONTRACT',ruleId:unknown?'PUBLICATION.COMMIT_UNKNOWN':'CONTRACT.FAILURE',contract:job.sales_contract_no});
  const c=await pool.connect();try {
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout='5s'");
    await lockEffectiveAttribution(c);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ainuoke-sync-queue:'+job.source_key]);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ainuoke-source:'+job.source_key]);
    // A lost COMMIT response is checked before recording failure; a completed
    // job and its business publications share one transaction.
    const state=(await c.query(`SELECT status,result FROM ainuoke_sync_jobs
      WHERE id=$1 AND source_key=$2 AND source_id=$3 AND sales_contract_no=$4 FOR UPDATE`,
      [job.id,job.source_key,job.source_id,job.sales_contract_no])).rows[0];
    if(!state||state.status==='queued')throw new SourceError('sync_job_changed');
    if(state.status==='complete'){
      // Acknowledgement loss is rare. Check the original immutable records,
      // never a head that a later refresh may already have advanced.
      const receipt=state.result;
      const published=receipt?.publicationStatus==='published'
        &&sourceUuidValid(receipt.orderId)&&sourceUuidValid(receipt.publicationRunId);
      const observedOnly=receipt?.publicationStatus==='catalog_only'
        &&receipt.orderId===null&&receipt.publicationRunId===null;
      if(receipt?.contract!==job.sales_contract_no||(!published&&!observedOnly))
        throw new SourceError('sync_result_unknown');
      const observed=await c.query(`SELECT 1 FROM ainuoke_contract_observations
        WHERE job_id=$1 AND source_key=$2 AND source_id=$3`,[job.id,job.source_key,job.source_id]);
      if(observed.rowCount!==1)throw new SourceError('sync_result_unknown');
      if(published){
        const snapshot=await c.query(`SELECT 1 FROM ainuoke_material_source_snapshots
          WHERE run_id=$1 AND sales_order_id=$2 AND sales_contract_no=$3`,
          [receipt.publicationRunId,receipt.orderId,job.sales_contract_no]);
        if(snapshot.rowCount!==1)throw new SourceError('sync_result_unknown');
      }
    }
    if(state.status!=='running'){await c.query('COMMIT');return state;}
    const target=await locateSyncTarget(c,job,fingerprint);
    const targetConflict=target.kind==='conflict'?target.code:null;
    const pause=unknown||!!options.pauseCapture||sourceWideFailure(code)||!!(targetConflict&&sourceWideFailure(targetConflict));
    const failure={code,failure:fault,...(targetConflict?{targetConflict}:{}),...(options.catalogChange?{catalogChange:options.catalogChange}:{}),
     ...(options.recapturePages?.length?{recapturePages:options.recapturePages,diagnosticPageSize:fault.ruleId==='DIRECTORY.CONCURRENT_BUSINESS_CHANGE'?AINUOKE_PAGE_SIZE:undefined}:{}),
     ...(options.diagnosticsPersisted!==undefined?{diagnosticsPersisted:options.diagnosticsPersisted}:{})};
    const updated=await c.query("UPDATE ainuoke_sync_jobs SET status=$2,finished_at=now(),result=$3::jsonb WHERE id=$1 AND status='running'",[job.id,unknown?'unknown':'failed',JSON.stringify(failure)]);
    if(updated.rowCount!==1)throw new SourceError('sync_job_changed');
    await recordJobFailure(c,job,fault,pause);
    const now=options.now??Date.now(),transport=diagnosticSummary(options.diagnostics??null);
    const summary=options.catalogChange?{...(transport??{}),catalogChange:options.catalogChange}:transport;
    await c.query(`INSERT INTO ainuoke_contract_sync_state(source_key,source_id,last_error_code,last_attempt_at,last_diagnostic) VALUES($1,$2,$3,$4,$5::jsonb)
      ON CONFLICT(source_key,source_id) DO UPDATE SET last_error_code=excluded.last_error_code,last_attempt_at=excluded.last_attempt_at,last_diagnostic=excluded.last_diagnostic`,[job.source_key,job.source_id,targetConflict?'source_binding_conflict':code,new Date(now),summary?JSON.stringify(summary):null]);
    if(target.kind==='bound')await c.query(`INSERT INTO ainuoke_material_order_heads(source_key,sales_order_id,last_error_code) VALUES($1,$2,$3)
      ON CONFLICT(source_key,sales_order_id) DO UPDATE SET last_error_code=excluded.last_error_code,last_attempt_at=now()`,[job.source_key,target.order.id,code]);
    if(pause)await c.query('UPDATE ainuoke_sync_controls SET paused_reason=$2 WHERE source_key=$1',
      [job.source_key,targetConflict&&sourceWideFailure(targetConflict)?targetConflict:code]);
    let retry:null|{jobId:string;at:string;attempt:number}=null;
    const delay=retryDelayMs(job.attempt_number);
    if(!pause&&!targetConflict&&options.retry&&delay!==null){
      const child=randomUUID(),at=new Date(now+delay);
      const inserted=await c.query(`INSERT INTO ainuoke_sync_jobs(id,source_key,source_id,sales_contract_no,kind,status,requested_by,retry_of,root_job_id,attempt_number,available_at,requested_at)
        VALUES($1,$2,$3,$4,$5,'queued',$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id`,
        [child,job.source_key,job.source_id,job.sales_contract_no,job.kind,job.requested_by,job.id,job.root_job_id??job.id,job.attempt_number+1,at,new Date(now)]);
      if(inserted.rowCount)retry={jobId:child,at:at.toISOString(),attempt:job.attempt_number+1};
    }
    if(!retry&&!unknown&&fault.scope!=='SOURCE')await c.query('UPDATE ainuoke_contract_sync_state SET quarantined_job_id=$3 WHERE source_key=$1 AND source_id=$2',[job.source_key,job.source_id,job.id]);
    await c.query('COMMIT');return {status:unknown?'unknown':'failed',result:failure,retry};
  }catch(cause){
    await c.query('ROLLBACK').catch(()=>undefined);
    // The original incident and the error writing its receipt are distinct.
    // Never announce an unverified failure as a persisted result.
    throw new SourceError('sync_result_unknown',fault,{cause});
  }finally{c.release();}
}
/** One wake handles a bounded group. Caller decides when to wake, backs up or
 * stops. No implicit activation, retries, credential changes or infinite loops. */
export async function runSyncTick(pool:Pool,identity:Identity,raw:CollectorConfig,options:{
  automatic?:boolean;batchSize?:number;now?:()=>number;sourceIds?:readonly string[];adoptNewOrders?:boolean;
  collect?:(config:CollectorConfig,request:SelectedSourceRequest,options?:CatalogCollectionOptions)=>Promise<unknown>;
}={}) {
  const batchSize=options.batchSize??5;
  if(!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>25)throw new SourceError('sync_batch_invalid');
  const config=parseCollectorConfig(raw),now=options.now??Date.now,lease=await pool.connect();let locked=false;
  try {
    locked=(await lease.query('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked',['ainuoke-sync-worker:'+config.sourceKey])).rows[0].locked;
    if(!locked)return {status:'busy' as const,jobs:[]};
    await sourceActor(pool,identity,true);await requireAdditionProfile(pool,config.sourceKey,accountFingerprint(config));
    // A previous worker died while an upstream call was in flight. Never repeat
    // that call automatically or pretend no response means no side effect.
    const orphaned=(await pool.query("SELECT * FROM ainuoke_sync_jobs WHERE source_key=$1 AND status='running'",[config.sourceKey])).rows as SyncJob[];
    if(orphaned.length){
      const resolved=[];
      for(const job of orphaned){
        const outcome=await failJob(pool,accountFingerprint(config),job,'sync_result_unknown',true);
        resolved.push({id:job.id,status:outcome.status});
      }
      return {status:resolved.some(r=>r.status==='unknown')?'paused' as const:'processed' as const,jobs:resolved};
    }
    await pool.query('UPDATE ainuoke_sync_controls SET heartbeat_at=$2 WHERE source_key=$1',[config.sourceKey,new Date(now())]);
    const currentControl=(await pool.query('SELECT enabled,paused_reason,catalog_retry_at FROM ainuoke_sync_controls WHERE source_key=$1',[config.sourceKey])).rows[0];
    if(currentControl&&(!currentControl.enabled||currentControl.paused_reason))return {status:'paused' as const,jobs:[]};
    const manualQueued=Boolean((await pool.query("SELECT 1 FROM ainuoke_sync_jobs WHERE source_key=$1 AND kind='manual' AND status='queued' LIMIT 1",[config.sourceKey])).rowCount);
    if(!manualQueued&&currentControl?.catalog_retry_at&&new Date(currentControl.catalog_retry_at).getTime()>now())return {status:'catalog_retry_wait' as const,jobs:[],retryAt:currentControl.catalog_retry_at};
    if(options.automatic!==false){
      const settings=(await pool.query('SELECT enabled,paused_reason,policy,catalog_failure_count,catalog_retry_at FROM ainuoke_sync_controls WHERE source_key=$1',[config.sourceKey])).rows[0];
      if(!settings?.enabled||settings.paused_reason)throw new SourceError('sync_worker_paused');
      const latest=(await pool.query('SELECT status,created_at FROM ainuoke_catalog_requests WHERE source_key=$1 ORDER BY created_at DESC LIMIT 1',[config.sourceKey])).rows[0];
      if(latest?.status==='unknown'||latest?.status==='running'&&now()-new Date(latest.created_at).getTime()>300000){
        await pool.query("UPDATE ainuoke_sync_controls SET paused_reason='catalog_result_unknown' WHERE source_key=$1",[config.sourceKey]);throw new SourceError('catalog_result_unknown');
      }
      const catalogRetryDue=settings.catalog_retry_at&&new Date(settings.catalog_retry_at).getTime()<=now();
      if(latest?.status!=='running'&&(catalogRetryDue||!settings.catalog_retry_at&&await catalogScanDue(pool,config.sourceKey,settings.policy.catalogMinutes,now()))){
        try{
          await captureCatalogOnce(pool,identity,config,randomUUID(),options.collect,lease,options.adoptNewOrders);
          await pool.query('UPDATE ainuoke_sync_controls SET catalog_failure_count=0,catalog_retry_at=NULL WHERE source_key=$1',[config.sourceKey]);
        }catch(error){
          const code=error instanceof SourceError?error.code:'catalog_result_unknown';
          const trace=(await pool.query("SELECT requests FROM ainuoke_sync_capture_attempts WHERE source_key=$1 AND mode='catalog-discovery' ORDER BY started_at DESC,id DESC LIMIT 1",[config.sourceKey])).rows[0]?.requests??null;
          if(!retryableCapture(code,trace))throw error;
          const count=Math.min(3,settings.catalog_failure_count+1),delay=retryDelayMs(count),at=delay===null?null:new Date(now()+delay);
          await pool.query("UPDATE ainuoke_sync_controls SET catalog_failure_count=$2::smallint,catalog_retry_at=$3,paused_reason=CASE WHEN $2::smallint=3 THEN 'catalog_retries_exhausted' ELSE paused_reason END WHERE source_key=$1",[config.sourceKey,count,at]);
          return count===3?{status:'paused' as const,jobs:[]}:{status:'catalog_retry_wait' as const,jobs:[],retryAt:at};
        }
      }
      await enqueueAutomaticSync(pool,identity,config.sourceKey,now());
    }
    const jobs=await claimSyncJobs(pool,identity,config.sourceKey,batchSize,now(),options.sourceIds);
    if(!jobs.length)return {status:'idle' as const,jobs:[]};
    const auditTiers=new Set(jobs.map(j=>syncTier(j.delivery_date??null,now(),j.contract_date??null)).map(t=>t==='date-review'?'frequent':t));
    const attemptId=randomUUID();
    return await withSyncAudit(pool,{id:attemptId,sourceKey:config.sourceKey,reports:['6086103','6087105',config.materialReport??'6087050'],frequencies:[...auditTiers],type:jobs.some(j=>j.retry_of)?'retry':jobs.some(j=>j.kind==='manual')?'manual':auditTiers.size===1?[...auditTiers][0]:'mixed',contracts:jobs.map(j=>j.sales_contract_no),jobIds:jobs.map(j=>j.id),retries:Math.max(...jobs.map(j=>j.attempt_number-1))},async()=>{
    const request:SelectedSourceRequest={mode:'catalog-contracts',contracts:jobs.map(j=>j.sales_contract_no).sort()};
    const startedAt=now();
    await pool.query(`INSERT INTO ainuoke_sync_capture_attempts(id,source_key,account_fingerprint,actor_id,mode,job_ids,status,started_at)
      VALUES($1,$2,$3,$4,'catalog-contracts',$5::uuid[],'running',$6)`,[attemptId,config.sourceKey,accountFingerprint(config),identity.internalUserId,jobs.map(j=>j.id),new Date(startedAt)]);
    await pool.query('UPDATE ainuoke_sync_jobs SET capture_attempt_id=$2 WHERE id=ANY($1::uuid[]) AND status=\'running\'',[jobs.map(j=>j.id),attemptId]);
    let captured:Captured;
    let diagnostics:RequestDiagnostic[]|null=null,metrics:unknown=null,rawCapture:unknown;
    let evidenceSaved=false;
    const retryCount=Math.max(...jobs.map(j=>j.attempt_number-1));
    const recapturePages:number[]=[];
    const captureOptions:CatalogCollectionOptions={capturePolicy:'integrity-v2',onRequest:auditRequestHandler(pool)};
    try {
      // v1 page indexes are evidence only; a v2 retry always restarts whole reports.
      captureOptions.recapturePages=recapturePages;
      let response;
      if(options.collect){
        const raw=await options.collect(config,request,captureOptions);
        rawCapture=raw;
        if(raw&&typeof raw==='object'&&'schemaVersion' in raw&&['ainuoke-request-diagnostics.v1','ainuoke-session-diagnostics.v1'].includes(String(raw.schemaVersion))){
          const checked=await validateCatalogDiagnostic(raw,config,request,now(),[],recapturePages);response=checked.capture;diagnostics=checked.diagnostics;
        }else response=await validateSelectedSourceOnce(raw,config,request,now(),false,[],recapturePages);
      }else {const checked=await collectCatalogDiagnostic(config,request,now(),{...captureOptions,onCapture:async raw=>{rawCapture=raw;}});response=checked.capture;diagnostics=checked.diagnostics;}
      if(response.result!=='complete')throw new SourceError(response.code);
      if(!('integrity' in response)||response.integrity!==true)throw new SourceError('capture_integrity_unproven');
      metrics=response.metrics;await auditMetrics(pool,metrics);
      if(response.mode!=='catalog-contracts')throw new SourceError('selected_source_invalid');captured=response;
      await retainCaptureProtocol(pool,attemptId,config,rawCapture,Object.values(captured.contracts).some(c=>'code'in c));evidenceSaved=true;
      // These writes precede every business transaction. Failure here is known
      // not submitted, never an unknown publication or an orphan running job.
      const priorJobs=jobs.flatMap(j=>j.retry_of?[j.retry_of]:[]);
      const targets=await loadRecapturePages(pool,config.sourceKey,accountFingerprint(config),priorJobs,AINUOKE_PAGE_SIZE);
      await recordStableRetry(pool,retryCount,targets,captured.directory,{prior_jobs:priorJobs},now);
      await auditAcquired(pool,captured.directory.bundle,diagnostics);
      for(const [contract,single] of Object.entries(captured.contracts))if(!('code' in single)){
        await auditAcquired(pool,single.addition.colors[contract],diagnostics,contract);
        await auditAcquired(pool,single.materials.bundle.materials[contract],diagnostics,contract);
      }
      await finishCaptureAttempt(pool,attemptId,null,diagnostics,metrics,now());
    }catch(e){
      if(rawCapture&&!evidenceSaved){try{await retainCaptureProtocol(pool,attemptId,config,rawCapture,true);evidenceSaved=true;}catch(cause){e=cause;}}
      if(e instanceof CatalogDiagnosticValidationError)diagnostics=e.diagnostics;
      const change=e instanceof CatalogDiagnosticValidationError||e instanceof CatalogConsistencyError?e:undefined;
      const mutable=e instanceof SourceError&&e.code==='catalog_business_content_changed';
      const code=mutable&&retryCount>=2?'mutable_field_unstable':e instanceof SourceError?e.code:'source_capture_failed';
      const diagnosticsPersisted=code==='catalog_diagnostic_write_failed'?false:change?.differences.length?await retainCatalogDifferences(pool,change.differences,diagnostics,retryCount,code):undefined;
      await auditCaptureFailure(pool,code,diagnostics);
      await finishCaptureAttempt(pool,attemptId,code,diagnostics,metrics,now());
      const results=[];
      const fault=captureFailure(e,{scope:'BATCH',ruleId:'CAPTURE.VALIDATION',retryable:retryableCapture(code,diagnostics)},[config.password,config.username]);
      const retry=diagnosticsPersisted!==false&&fault.retryable;
      const pause=fault.scope==='SOURCE'||diagnosticsPersisted===false||['sync_audit_progress_failed','catalog_diagnostic_write_failed','failure_evidence_write_failed'].includes(code);
      // Refusing a retry child is insufficient: the next tick could claim a new
      // contract or a new scheduled slot. Unsafe captures require explicit recovery.
      for(const job of jobs)results.push({id:job.id,...await failJob(pool,accountFingerprint(config),job,code,false,{diagnostics,retry,
        catalogChange:change?.catalogChange,recapturePages:change?recapturePagesFor(change.differences):undefined,diagnosticsPersisted,pauseCapture:pause,fault,now:now()})});
      return {status:'failed' as const,retryScheduled:results.some(r=>r.retry),jobs:results};
    }
    const results=[];
    for(const job of jobs) {
      const single=captured.contracts[job.sales_contract_no];
      if(!single||'code' in single){const fault=single&&'failure'in single?single.failure as CaptureFailure:undefined;await auditPublicationFailure(pool,job.sales_contract_no,single?.code??'source_contract_missing');results.push({id:job.id,...await failJob(pool,accountFingerprint(config),job,single?.code??'source_contract_missing',false,{fault,retry:fault?.retryable,now:now()})});continue;}
      try{results.push({id:job.id,status:'complete',result:await publishContract(pool,identity,config,job,{...single,directory:captured.directory},now(),options.adoptNewOrders)});}
      catch(e){
        const code=e instanceof SourceError||e instanceof HttpError?e.code:'sync_publish_failed';
        const fault=captureFailure(e,{scope:'CONTRACT',ruleId:'PUBLICATION.TRANSACTION',contract:job.sales_contract_no},[config.password,config.username]);
        const result=await failJob(pool,accountFingerprint(config),job,code,fault.ruleId==='PUBLICATION.COMMIT_ACK',{fault,pauseCapture:fault.scope==='SOURCE'});
        if(result.status!=='complete')await auditPublicationFailure(pool,job.sales_contract_no,code);
        results.push({id:job.id,...result});
      }
    }
    return {status:'processed' as const,jobs:results};
    });
  }finally{if(locked)await lease.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',['ainuoke-sync-worker:'+config.sourceKey]).catch(()=>undefined);lease.release();}
}
