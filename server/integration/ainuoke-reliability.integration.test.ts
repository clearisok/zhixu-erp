import {exportIntegrityBaselines} from '../ainuoke-source/integrity-export.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startCatalogFixture} from './ainuoke-catalog-fixture.js';
import {reliableWorkerFixture,selectedConfig} from './selected-source-fixture.js';
import {runSyncTick} from '../ainuoke-source/sync-worker.js';
import {requestContractSync} from '../ainuoke-source/sync-queue.js';
import {replayContract} from '../ainuoke-source/contract-replay.js';
import {readFailureEvidence} from '../ainuoke-source/failure-evidence.js';
import type {ReliableRead} from '../ainuoke-source/reliable-capture.js';

test('one bad contract cannot replace its trusted head or block four peers; evidence and reviewed replay are durable',{timeout:180000},async()=>{
 const contracts=Array.from({length:5},(_,i)=>`SYN-SALES-${i+1}`),f=await startCatalogFixture(undefined,{contracts});
 try{
  const entries=(await f.pool.query('SELECT source_id,sales_contract_no FROM ainuoke_catalog_entries WHERE sales_contract_no=ANY($1) ORDER BY sales_contract_no',[contracts])).rows;
  for(const entry of entries){
   await requestContractSync(f.pool,f.actor,{sourceKey:f.sourceKey,sourceId:entry.source_id,requestId:randomUUID()});
   const seeded=await runSyncTick(f.pool,f.actor,selectedConfig,{automatic:false,collect:async(_cfg,r)=>{if(r.mode!=='catalog-contracts')assert.fail();return reliableWorkerFixture('catalog-contracts','',r.contracts,5);}});
   assert.equal(seeded.jobs[0].status,'complete',JSON.stringify(seeded));
  }
  const heads=()=>f.pool.query('SELECT sales_order_id,run_id FROM ainuoke_material_order_heads ORDER BY sales_order_id');
  const before=(await heads()).rows;
  assert.equal(before.length,5);
  const exported=await exportIntegrityBaselines(f.pool,f.sourceKey,contracts);assert.equal(exported.missingContracts.length,0);assert.equal(exported.sourceWrites,0);assert.ok(exported.artifacts.length>=10);assert.ok(exported.artifacts.every(a=>a.rows.length>0));
  assert.deepEqual((await heads()).rows,before);
  // Queue synthetic automatic jobs together, without invoking a real worker.
  await f.pool.query("UPDATE ainuoke_contract_sync_state SET last_success_at=now()-interval '30 days',last_automatic_attempt_at=now()-interval '30 days'");
  for(const entry of entries)await f.pool.query(`INSERT INTO ainuoke_sync_jobs(id,source_key,source_id,sales_contract_no,kind,status,requested_by,scheduled_slot) VALUES($1,$2,$3,$4,'automatic','queued',$5,now())`,[randomUUID(),f.sourceKey,entry.source_id,entry.sales_contract_no,f.actor.internalUserId]);
  const tick=await runSyncTick(f.pool,f.actor,selectedConfig,{automatic:false,batchSize:5,now:()=>Date.now()+1000,collect:async(_cfg,request)=>{
   if(request.mode!=='catalog-contracts')assert.fail();
   const raw=reliableWorkerFixture('catalog-contracts','',request.contracts,5) as {capture:{reads:ReliableRead[]}};
   raw.capture.reads.find(r=>r.contract===contracts[0]&&r.reportId==='6087050'&&r.phase==='verification')!.pages[0].pageSize=50;
   return raw;
  }});
  assert.equal(tick.status,'processed',JSON.stringify(tick));
  assert.equal(tick.jobs.filter(j=>j.status==='complete').length,4,JSON.stringify(tick));
  const bad=tick.jobs.find(j=>j.status==='failed')!;assert.ok(bad);
  const failure=await readFailureEvidence(f.pool,f.actor,bad.id);
  assert.equal(failure.sales_contract_no,contracts[0]);assert.equal(failure.failure.ruleId,'REPORT.EXACT_PAGE');
  assert.equal(failure.pause_triggered,false);assert.ok(failure.attempt_id&&failure.batch_id&&failure.evidence_hash);
  assert.ok(!JSON.stringify(failure).includes(selectedConfig.password));
  assert.equal((await f.pool.query('SELECT paused_reason FROM ainuoke_sync_controls')).rows[0].paused_reason,null);
  assert.equal((await f.pool.query('SELECT quarantined_job_id::text FROM ainuoke_contract_sync_state WHERE source_id=$1',[entries[0].source_id])).rows[0].quarantined_job_id,bad.id);
  const badOrder=(await f.pool.query('SELECT sales_order_id FROM sales_order_source_links WHERE sales_contract_no=$1',[contracts[0]])).rows[0].sales_order_id;
  assert.equal((await heads()).rows.find(h=>h.sales_order_id===badOrder).run_id,before.find(h=>h.sales_order_id===badOrder).run_id);
  await assert.rejects(requestContractSync(f.pool,f.actor,{sourceKey:f.sourceKey,sourceId:entries[0].source_id,requestId:randomUUID()}),/sync_contract_quarantined/);
  await assert.rejects(f.pool.query('UPDATE ainuoke_sync_failure_evidence SET failure=failure'),/append only/);
  const input={sourceKey:f.sourceKey,sourceId:entries[0].source_id};
  const preview=await replayContract(f.pool,f.actor,input);assert.ok('reviewHash'in preview);
  const approval={requestId:randomUUID(),expectedHash:preview.reviewHash,reason:'Synthetic reviewed complete restart'};
  const first=await replayContract(f.pool,f.actor,input,approval),again=await replayContract(f.pool,f.actor,input,approval);
  assert.equal(first.jobId,again.jobId);assert.equal(again.replayed,true);
  const replay=await runSyncTick(f.pool,f.actor,selectedConfig,{automatic:false,collect:async(_cfg,r)=>{
   if(r.mode!=='catalog-contracts')assert.fail();return reliableWorkerFixture('catalog-contracts','',r.contracts,5);
  }});assert.equal(replay.jobs[0].status,'complete',JSON.stringify(replay));
  assert.equal((await readFailureEvidence(f.pool,f.actor,bad.id)).job_id,bad.id);
 }finally{await f.close();}
});
