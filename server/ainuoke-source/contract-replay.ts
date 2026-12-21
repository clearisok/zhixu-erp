import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {TrustedIdentity} from '../auth/session.js';
import {requirePermission} from '../auth/permissions.js';
import {appendOperationLog} from '../operation-logs/repository.js';
import {sourceActor} from './service.js';
import {hash,SourceError,sourceKeyValid} from './contract.js';

type Identity=Pick<TrustedIdentity,'internalUserId'|'userId'>;
async function view(c:PoolClient,sourceKey:string,sourceId:string){
 const row=(await c.query(`SELECT e.source_key,e.source_id,e.sales_contract_no,e.source_lifecycle_state,
  s.quarantined_job_id::text,p.account_fingerprint,ctl.enabled,ctl.paused_reason,ctl.version,
  f.failure,f.attempt_id::text,pe.evidence_hash
 FROM ainuoke_catalog_entries e JOIN ainuoke_source_profiles p USING(source_key)
 JOIN ainuoke_sync_controls ctl USING(source_key)
 JOIN ainuoke_contract_sync_state s USING(source_key,source_id)
 LEFT JOIN ainuoke_sync_failure_evidence f ON f.job_id=s.quarantined_job_id
 LEFT JOIN ainuoke_capture_protocol_evidence pe ON pe.attempt_id=f.attempt_id
 WHERE e.source_key=$1 AND e.source_id=$2`,[sourceKey,sourceId])).rows[0];
 if(!row?.quarantined_job_id)throw new SourceError('sync_quarantine_missing');
 return {...row,reviewHash:hash(row),sourceRequests:0};
}
/** Preview then explicitly replay one quarantined contract. No source call,
 * business write, worker activation or alteration of the failed receipt. */
export async function replayContract(pool:Pool,identity:Identity,input:{sourceKey:string;sourceId:string},approval?:{requestId:string;expectedHash:string;reason:string}){
 if(!sourceKeyValid(input.sourceKey)||typeof input.sourceId!=='string'||!input.sourceId||input.sourceId.length>200
  ||approval&&(!/^[a-f0-9-]{36}$/iu.test(approval.requestId)||!/^[a-f0-9]{64}$/u.test(approval.expectedHash)||approval.reason.trim().length<3||approval.reason.length>300))throw new SourceError('sync_replay_invalid');
 const c=await pool.connect();try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const locked=(await c.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked',['ainuoke-sync-worker:'+input.sourceKey])).rows[0].locked;
  if(!locked)throw new SourceError('sync_worker_busy');
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ainuoke-sync-queue:'+input.sourceKey]);
  const actor=await sourceActor(c,identity,true);requirePermission(actor.permissions,'ainuoke.bind');
  const digest=hash({input,approval});
  if(approval){
   const prior=(await c.query('SELECT payload_hash,job_id::text FROM ainuoke_sync_requests WHERE actor_id=$1 AND request_id=$2',[actor.internalUserId,approval.requestId])).rows[0];
   if(prior){if(prior.payload_hash!==digest)throw new SourceError('sync_request_conflict');await c.query('COMMIT');return {jobId:prior.job_id,replayed:true,sourceRequests:0};}
  }
  const snapshot=await view(c,input.sourceKey,input.sourceId);
  if(!approval){await c.query('COMMIT');return snapshot;}
  if(snapshot.reviewHash!==approval.expectedHash)throw new SourceError('sync_recovery_preview_changed');
  if(snapshot.paused_reason||!snapshot.enabled)throw new SourceError('sync_worker_paused');
  if(snapshot.source_lifecycle_state==='source_deleted')throw new SourceError('source_contract_deleted');
  const id=randomUUID();
  await c.query(`INSERT INTO ainuoke_sync_jobs(id,source_key,source_id,sales_contract_no,kind,status,requested_by)
   VALUES($1,$2,$3,$4,'manual','queued',$5)`,[id,input.sourceKey,input.sourceId,snapshot.sales_contract_no,actor.internalUserId]);
  await c.query('INSERT INTO ainuoke_sync_requests(actor_id,request_id,payload_hash,job_id) VALUES($1,$2,$3,$4)',[actor.internalUserId,approval.requestId,digest,id]);
  await c.query('UPDATE ainuoke_contract_sync_state SET quarantined_job_id=NULL WHERE source_key=$1 AND source_id=$2',[input.sourceKey,input.sourceId]);
  await appendOperationLog(c,actor,{module:'艾诺科同步',action:'采集艾诺科来源',entityType:'AinuokeCatalogRun',entityId:id,
   metadata:{sourceKey:input.sourceKey,previousJobId:snapshot.quarantined_job_id,reviewHash:approval.expectedHash,reason:approval.reason,sourceRequests:0}});
  await c.query('COMMIT');return {jobId:id,replayed:false,sourceRequests:0};
 }catch(error){await c.query('ROLLBACK').catch(()=>undefined);throw error;}finally{c.release();}
}
