import type {Pool,PoolClient} from 'pg';
import type {CollectorConfig} from './collector.js';
import type {CaptureFailure} from '../../features/ainuoke-api/model/ainuoke-capture-failure.js';
import type {SyncJob} from './sync-queue.js';
import {hash,SourceError} from './contract.js';
import {redactFailureValue} from './capture-failure.js';
import {currentSyncAudit} from './sync-audit.js';
import {sourceActor} from './service.js';
import {requirePermission} from '../auth/permissions.js';
import type {TrustedIdentity} from '../auth/session.js';

type DB=Pick<Pool|PoolClient,'query'>;
/** Persist once before validation/publication. Never a login/HTTP envelope:
 * only the credential-free collector protocol is accepted, then scrubbed again. */
export async function retainCaptureProtocol(db:DB,attemptId:string,cfg:CollectorConfig,raw:unknown,fullFailureEvidence=false){
 try{
  if(!raw||typeof raw!=='object')throw Error('protocol_object_required');
  const wrapper=raw as {capture?:unknown},input=wrapper.capture??raw;
  const protocol=input as {schemaVersion?:string;pagination?:unknown;reads?:unknown[];metrics?:unknown};
  const evidence=redactFailureValue(fullFailureEvidence?{evidenceKind:'failure-capture',protocol:input}:{evidenceKind:'validated-summary',schemaVersion:protocol.schemaVersion,pagination:protocol.pagination,metrics:protocol.metrics,
   reads:protocol.reads?.map(r=>{const read=r as {pages?:Array<{rows?:unknown[]}>};return {...read,pages:read.pages?.map(p=>{const {rows,...metadata}=p;return {...metadata,rowCount:rows?.length};})};})},[cfg.password,cfg.username]);
  if(Buffer.byteLength(JSON.stringify(evidence))>32*1024*1024)throw Error('protocol_evidence_limit');
  const result=await db.query(`INSERT INTO ainuoke_capture_protocol_evidence(attempt_id,source_key,evidence,evidence_hash)
   SELECT id,source_key,$3::jsonb,$4 FROM ainuoke_sync_capture_attempts WHERE id=$1 AND source_key=$2 AND status='running'
   ON CONFLICT DO NOTHING RETURNING attempt_id`,[attemptId,cfg.sourceKey,JSON.stringify(evidence),hash(evidence)]);
  if(!result.rowCount)throw Error('protocol_attempt_context_mismatch');
 }catch(cause){throw new SourceError('failure_evidence_write_failed',undefined,{cause});}
}
export async function recordJobFailure(db:DB,job:SyncJob,failure:CaptureFailure,pause:boolean){
 const ctx=currentSyncAudit();
 if(ctx&&ctx.sourceKey!==job.source_key)throw new SourceError('failure_evidence_context_mismatch');
 const clean=redactFailureValue(failure);
 const result=await db.query(`INSERT INTO ainuoke_sync_failure_evidence(job_id,attempt_id,batch_id,source_key,sales_contract_no,failure,retry_number,pause_triggered,pause_basis)
 SELECT j.id,j.capture_attempt_id,$2,j.source_key,j.sales_contract_no,$3::jsonb,j.attempt_number-1,$4,$5
 FROM ainuoke_sync_jobs j WHERE j.id=$1 AND j.source_key=$6 AND j.sales_contract_no=$7
 ON CONFLICT DO NOTHING RETURNING job_id`,[job.id,ctx?.id??null,JSON.stringify(clean),pause,pause?failure.scope==='SOURCE'?'confirmed_source_safety':'diagnostics_or_publication_uncertain':null,job.source_key,job.sales_contract_no]);
 if(!result.rowCount)throw new SourceError('failure_evidence_context_mismatch');
}
/** Server-only RBAC read. No evidence is exposed through the ordinary reader. */
export async function readFailureEvidence(pool:Pool,identity:Pick<TrustedIdentity,'internalUserId'|'userId'>,jobId:string){
 const actor=await sourceActor(pool,identity,true);requirePermission(actor.permissions,'ainuoke.bind');
 return (await pool.query(`SELECT f.*,p.evidence_hash,p.evidence FROM ainuoke_sync_failure_evidence f
 LEFT JOIN ainuoke_capture_protocol_evidence p ON p.attempt_id=f.attempt_id WHERE f.job_id=$1`,[jobId])).rows[0]??null;
}
