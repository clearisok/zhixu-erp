import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {finishInitialBatch, startCatalogFixture} from './ainuoke-catalog-fixture.js';
import {locateSyncTarget} from '../ainuoke-source/sync-target.js';
import {accountFingerprint} from '../ainuoke-source/collector.js';
import {SourceError} from '../ainuoke-source/contract.js';
import {freezePhysicalOrderGroups,lockEffectiveAttribution,writeAttributionHeadInTransaction} from '../sales-orders/effective-attribution.js';
import {createSalesOrder} from '../sales-orders/repository.js';
import {boundOrders} from '../ainuoke-source/service.js';
import {runSyncTick} from '../ainuoke-source/sync-worker.js';
import {reliableWorkerFixture,selectedConfig} from './selected-source-fixture.js';
import {createPersistedMaterialPorts} from '../ainuoke-source/reader.js';
import type {AdditionBundle} from '../ainuoke-source/additions.js';
import {publishNextCatalog} from '../ainuoke-source/catalog.js';
import {validateCatalogDiagnostic} from '../ainuoke-source/sync-diagnostics.js';
import {captureCatalogOnce} from '../ainuoke-source/catalog-capture.js';
import {enqueueAutomaticSync, requestContractSync} from '../ainuoke-source/sync-queue.js';

// Historical bindings do not have to be visible in today's directory.
// Synthetic orders live exclusively in startCatalogFixture's disposable cluster.
async function addBindings(pool:Pool, count:number, offset=0) {
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`WITH seed AS (
    SELECT gen_random_uuid() AS id, (i+$2::int+3)::text AS tag FROM generate_series(1, $1::int) i
  ), orders AS (
    INSERT INTO sales_orders(id,creation_source) SELECT id,'ainuoke' FROM seed RETURNING id
  ), links AS (
    INSERT INTO sales_order_source_links(sales_order_id,source_system,source_entity_type,external_id,sales_contract_no)
      SELECT id,'ainuoke','sales_contract',tag,'SYN-SALES-' || tag FROM orders JOIN seed USING(id)
      RETURNING sales_order_id,external_id
  )
  INSERT INTO ainuoke_sales_order_contract_mirrors
    (sales_order_id,source_id,source_row_identity,sales_contract_no,inside_order_no,quantity,source_hash,fetched_at)
    SELECT sales_order_id,external_id,'cap-' || external_id,'SYN-SALES-' || external_id,'SYN-IN-' || external_id,1,repeat('a',64),now() FROM links`,[count,offset]);
    // Give the deferred cross-order constraints accurate fixture cardinalities before COMMIT.
    await c.query('SET LOCAL enable_nestloop = off');
    await c.query('ANALYZE sales_orders, sales_order_source_links, ainuoke_sales_order_contract_mirrors');
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally { c.release(); }
}

test('single-contract publication and failure receipts survive 1001 accumulated bindings',{timeout:180000},async()=>{
  const f=await startCatalogFixture();
  try {
    await finishInitialBatch(f);
    const {pool,actor,sourceKey}=f;
    const [order]=await boundOrders(pool);
    const sourceId=(await pool.query('SELECT source_id FROM ainuoke_sales_order_contract_mirrors WHERE sales_order_id=$1',[order.sourceOwnerOrderId])).rows[0].source_id;
    await addBindings(pool,999);
    await assert.rejects(boundOrders(pool),/source_order_limit/);
    const enqueue=()=>requestContractSync(pool,actor,{sourceKey,sourceId,requestId:randomUUID()});
    const first=await enqueue();
    await f.tick();
    const job=async(id:string)=>(await pool.query('SELECT status,result FROM ainuoke_sync_jobs WHERE id=$1',[id])).rows[0];
    const saved=await job(first.jobId);
    assert.equal(saved.status,'complete',JSON.stringify(saved.result));
    assert.equal(saved.result.orderId,order.id);
    assert.equal(saved.result.publicationStatus,'published');
    const second=await enqueue();
    f.failNextCapture();
    await f.tick();
    assert.equal((await job(second.jobId)).status,'failed');
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_sync_failure_evidence WHERE job_id=$1',[second.jobId])).rowCount,1);
    const head=(await pool.query('SELECT last_error_code,run_id FROM ainuoke_material_order_heads WHERE sales_order_id=$1',[order.id])).rows[0];
    assert.ok(head.last_error_code);
    assert.equal(head.run_id,saved.result.publicationRunId);
    const retries=()=>pool.query('SELECT id FROM ainuoke_sync_jobs WHERE retry_of=$1',[second.jobId]);
    assert.equal((await retries()).rowCount,1);
    const abandoned=(await retries()).rows[0].id;
    await pool.query("UPDATE ainuoke_sync_jobs SET status='running',started_at=now() WHERE id=$1",[abandoned]);
    const count=f.captures();
    assert.equal((await f.tick()).status,'paused');
    assert.equal((await job(abandoned)).status,'unknown');
    assert.equal((await f.tick()).status,'paused');
    assert.equal(f.captures(),count);
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_sync_failure_evidence WHERE job_id=$1',[abandoned])).rowCount,1);
    assert.equal((await pool.query("SELECT 1 FROM ainuoke_sync_jobs WHERE status='running' OR retry_of=$1",[abandoned])).rowCount,0);
  } finally { await f.close(); }
});

test('partial binding cannot cause adoption, wrong heads, or loss of the first failure',{timeout:120000},async()=>{
  const f=await startCatalogFixture();
  try {
    await finishInitialBatch(f);
    const {pool,actor,sourceKey}=f;
    const [order]=await boundOrders(pool);
    const entry=(await pool.query("SELECT source_id FROM ainuoke_catalog_entries WHERE sales_contract_no='SYN-SALES-3'")).rows[0];
    const {jobId}=await requestContractSync(pool,actor,{sourceKey,sourceId:entry.source_id,requestId:randomUUID()});
    // Real link, missing mirror, wrong bill. It must never be interpreted as absence.
    const partial=(await pool.query("INSERT INTO sales_orders(creation_source) VALUES('ainuoke') RETURNING id")).rows[0];
    await pool.query(`INSERT INTO sales_order_source_links(sales_order_id,source_system,source_entity_type,external_id,sales_contract_no)
      VALUES ($1,'ainuoke','sales_contract',$2,'SYN-OTHER')`,[partial.id,entry.source_id]);
    const heads=async()=>(await pool.query('SELECT * FROM ainuoke_material_order_heads ORDER BY sales_order_id')).rows;
    const before=await heads();
    await runSyncTick(pool,actor,selectedConfig,{automatic:false,adoptNewOrders:true,
      collect:async(_config,r)=>{assert.equal(r.mode,'catalog-contracts');return reliableWorkerFixture('catalog-contracts','',r.contracts);}});
    const job=(await pool.query('SELECT status,result FROM ainuoke_sync_jobs WHERE id=$1',[jobId])).rows[0];
    assert.equal(job.status,'failed');
    assert.equal(job.result.code,'source_binding_conflict');
    assert.equal(job.result.targetConflict,job.result.code);
    assert.equal((await pool.query('SELECT count(*)::int n FROM sales_orders')).rows[0].n,3);
    assert.deepEqual(await heads(),before);
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_contract_sync_state WHERE source_id=$1 AND quarantined_job_id=$2',[entry.source_id,jobId])).rowCount,1);
    // Contract conflict with no safe head must still fence the matching reader alone.
    const ports=()=>createPersistedMaterialPorts(pool,{sourceKey,maxAgeMs:600000}).prepareBatch!(actor,f.orderIds);
    assert.ok(await (await ports()).resolveVisibleOrder(actor,order.id));
    await pool.query(`UPDATE ainuoke_contract_sync_state SET last_error_code='source_binding_conflict'
      WHERE source_id=(SELECT source_id FROM ainuoke_sales_order_contract_mirrors WHERE sales_order_id=$1)`,[order.sourceOwnerOrderId]);
    const view=await ports();
    assert.equal(await view.resolveVisibleOrder(actor,order.id),null);
    assert.ok(await view.resolveVisibleOrder(actor,f.orderIds.find(id=>id!==order.id)!));
  } finally { await f.close(); }
});

test('lost acknowledgement rechecks the committed receipt; a real evidence failure rolls back',{timeout:120000},async()=>{
  const f=await startCatalogFixture();
  try {
    await finishInitialBatch(f);
    const {pool,actor,sourceKey}=f;
    const sourceId=(await pool.query('SELECT source_id FROM ainuoke_sales_order_contract_mirrors LIMIT 1')).rows[0].source_id;
    const request=()=>requestContractSync(pool,actor,{sourceKey,sourceId,requestId:randomUUID()});
    const {jobId}=await request();
    let lost=false, omitReceipt=false, checked=0;
    const uncertain=new Proxy(pool,{get(db,key){
      if(key!=='connect'){
        const prop=Reflect.get(db,key);
        return typeof prop==='function'?prop.bind(db):prop;
      }
      return async()=>{
        const c=await pool.connect();
        let published=false;
        return new Proxy(c,{get(client,property){
          if(property!=='query'){
            const prop=Reflect.get(client,property);
            return typeof prop==='function'?prop.bind(client):prop;
          }
          return async(sql:string,params?:unknown[])=>{
            const result=await client.query(sql,params);
            if(lost&&sql.includes('SELECT 1 FROM ainuoke_material_source_snapshots')){
              checked++;
              if(omitReceipt)return {...result,rows:[],rowCount:0};
            }
            if(sql.includes("UPDATE ainuoke_sync_jobs SET status='complete'"))published=true;
            if(sql==='COMMIT'&&published&&!lost){lost=true;throw Error('synthetic lost response');}
            return result;
          };
        }});
      };
    }});
    const exercise=()=>runSyncTick(uncertain,actor,selectedConfig,{automatic:false,collect:async(_config,r)=>{
      assert.equal(r.mode,'catalog-contracts');
      return reliableWorkerFixture('catalog-contracts','',r.contracts);
    }});
    const result=await exercise();
    assert.equal(lost,true);
    assert.equal(checked,1);
    assert.equal(result.jobs[0].status,'complete');
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_contract_observations WHERE job_id=$1',[jobId])).rowCount,1);
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_sync_failure_evidence WHERE job_id=$1',[jobId])).rowCount,0);
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_sync_jobs WHERE retry_of=$1',[jobId])).rowCount,0);

    // A completed status without a verifiable snapshot cannot be presented as success.
    lost=false;omitReceipt=true;
    const missing=await request();
    await assert.rejects(exercise(),/sync_result_unknown/);
    assert.equal(checked,2);
    assert.equal((await pool.query('SELECT status FROM ainuoke_sync_jobs WHERE id=$1',[missing.jobId])).rows[0].status,'complete');
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_sync_jobs WHERE retry_of=$1',[missing.jobId])).rowCount,0);

    const next=await request();
    await pool.query('ALTER TABLE ainuoke_sync_failure_evidence ADD CONSTRAINT synthetic_fault CHECK(false) NOT VALID');
    f.failNextCapture();
    await assert.rejects(f.tick(),e=>{
      assert(e instanceof SourceError&&e.code==='sync_result_unknown'&&e.failure);
      assert.match(String(e.cause),/synthetic_fault/);
      return true;
    });
    assert.equal((await pool.query('SELECT status FROM ainuoke_sync_jobs WHERE id=$1',[next.jobId])).rows[0].status,'running');
    await pool.query('ALTER TABLE ainuoke_sync_failure_evidence DROP CONSTRAINT synthetic_fault');
    assert.equal((await f.tick()).status,'paused');
    assert.equal((await pool.query('SELECT status FROM ainuoke_sync_jobs WHERE id=$1',[next.jobId])).rows[0].status,'unknown');
  } finally { await f.close(); }
});

type Fixture=Awaited<ReturnType<typeof startCatalogFixture>>;
async function sizedTick(f:Fixture,total:number,mutation='',adoptNewOrders=false){
  return runSyncTick(f.pool,f.actor,selectedConfig,{automatic:false,adoptNewOrders,collect:async(_cfg,request)=>{
    assert.equal(request.mode,'catalog-contracts');
    return reliableWorkerFixture(request.mode,mutation,request.contracts,total);
  }});
}
async function refresh(f:Fixture, sourceId:string, total:number, mutation='', adopt=false){
  const {jobId}=await requestContractSync(f.pool,f.actor,{sourceKey:f.sourceKey,sourceId,requestId:randomUUID()});
  await sizedTick(f,total,mutation,adopt);
  return (await f.pool.query('SELECT status,result FROM ainuoke_sync_jobs WHERE id=$1',[jobId])).rows[0];
}
const bindingCount=async(pool:Pool)=>(await pool.query("SELECT count(*)::int n FROM sales_order_source_links WHERE source_system='ainuoke' AND source_entity_type='sales_contract'")).rows[0].n;

test('joint A01/A02a: directory and accumulated bindings vary independently, including worker adoption',{timeout:180000},async()=>{
  const f=await startCatalogFixture();
  try {
    await finishInitialBatch(f);
    const {pool}=f;
    await addBindings(pool,997);
    // Move the entire first identity to the last page on BOTH reads.
    const last=`if report == 6086103:
        def swap(rows):
            for r in rows:
                i=int(r["id"])
                if i in (1,1001):
                    j=str(1002-i)
                    r.update(id=j,BillNo="SYN-SALES-"+j,InsideOrderNo="SYN-IN-"+j,GoodsDesc="SYN-STYLE-"+j)
        mutate_rows(payload,swap)`;
    const head=async()=>(await pool.query(`SELECT h.run_id,h.verified_observation_id,h.last_error_code,
        o.captured_at,s.last_success_at FROM ainuoke_material_order_heads h
        JOIN ainuoke_contract_observations o ON o.id=h.verified_observation_id
        JOIN ainuoke_contract_sync_state s ON s.source_key=o.source_key AND s.observation_id=o.id
        WHERE o.source_id='1'`)).rows[0];
    for(const [directory,bindings] of [[1001,999],[1000,1000],[999,1001]]){
      if(bindings===1000)await addBindings(pool,1,997);
      assert.equal(await bindingCount(pool),bindings);
      const before=await head();
      const job=await refresh(f,'1',directory,directory===1001?last:'');
      assert.equal(job.status,'complete',JSON.stringify(job.result));
      assert.equal(job.result.publicationStatus,'published');
      assert.ok(job.result.colorLines>0 && job.result.materialRows>0);
      const after=await head();
      assert.equal(after.run_id,job.result.publicationRunId);
      assert.notEqual(after.verified_observation_id,before.verified_observation_id);
      assert.ok(after.last_success_at>before.last_success_at);
      assert.equal(after.last_error_code,null);
      if(bindings===999){
        const again=await refresh(f,'1',directory,last);
        assert.equal(again.status,'complete',JSON.stringify(again.result));
        assert.equal(await bindingCount(pool),bindings);
        assert.notEqual((await head()).verified_observation_id,after.verified_observation_id);
      }
      if(bindings===1000){
        const adopted=await refresh(f,'3',1001,'',true);
        assert.equal(adopted.status,'complete',JSON.stringify(adopted.result));
        assert.equal(adopted.result.publicationStatus,'published');
        assert.equal(await bindingCount(pool),1001);
        assert.equal((await refresh(f,'3',1001,'',true)).result.orderId,adopted.result.orderId);
      }
    }
    const invalid=await refresh(f,'2',999,
      "if report == 6087105: mutate_rows(payload, lambda rows: rows[0].update(CnColor=''))");
    assert.equal(invalid.status,'failed');
    assert.equal(invalid.result.code,'source_color_incomplete');
    const before=await head(),bad=await refresh(f,'1',1401);
    assert.equal(bad.status,'failed');
    assert.equal(bad.result.code,'selected_source_row_limit');
    assert.equal((await head()).verified_observation_id,before.verified_observation_id);
    assert.equal((await head()).last_error_code,bad.result.code);
  } finally {await f.close();}
});

test('joint A01/A02a: catalogue intake crosses 1000 once and 1400 mixed group retains good orders',{timeout:180000},async()=>{
  const f=await startCatalogFixture();
  try {
    await finishInitialBatch(f);
    const {pool,actor,sourceKey}=f;
    await addBindings(pool,998);
    const discover=()=>captureCatalogOnce(pool,actor,selectedConfig,randomUUID(),
      async()=>reliableWorkerFixture('catalog-discovery','',[],1001),undefined,true);
    await discover();
    assert.equal(await bindingCount(pool),1001);
    await discover();
    assert.equal(await bindingCount(pool),1001);
    const third=await refresh(f,'3',1001);
    assert.equal(third.status,'complete',JSON.stringify(third.result));
    assert.equal(third.result.publicationStatus,'published');
    await addBindings(pool,399,998);
    assert.equal(await bindingCount(pool),1400);
    await pool.query(`UPDATE ainuoke_contract_sync_state SET last_success_at=now()-interval '1 hour',
      last_automatic_attempt_at=now()-interval '1 hour' WHERE source_key=$1`,[sourceKey]);
    await enqueueAutomaticSync(pool,actor,sourceKey);
    const before=(await pool.query("SELECT last_success_at FROM ainuoke_contract_sync_state WHERE source_id='1'")).rows[0];
    const broken=`if report == 6086103:
        def move(rows):
            for r in rows:
                i=int(r["id"])
                if i in (1,2,1399,1400):
                    j=str(1401-i)
                    r.update(id=j,BillNo="SYN-SALES-"+j,InsideOrderNo="SYN-IN-"+j,GoodsDesc="SYN-STYLE-"+j)
        mutate_rows(payload,move)
    if report == 6087105:
        mutate_rows(payload, lambda rows: [r.update(CnColor="") for r in rows if r["BillNo"]=="SYN-SALES-1"])`;
    const result=await runSyncTick(pool,actor,selectedConfig,{automatic:false,sourceIds:['1','2'],collect:async(_cfg,r)=>{
      assert.equal(r.mode,'catalog-contracts');
      assert.deepEqual(r.contracts,['SYN-SALES-1','SYN-SALES-2']);
      return reliableWorkerFixture(r.mode,broken,r.contracts,1400);
    }});
    assert.deepEqual(result.jobs.map(j=>j.status).sort(),['complete','failed']);
    const state=(await pool.query("SELECT * FROM ainuoke_contract_sync_state WHERE source_id IN ('1','2') ORDER BY source_id")).rows;
    assert.equal(state[0].last_error_code,'source_color_incomplete');
    assert.deepEqual(state[0].last_success_at,before.last_success_at);
    assert.equal(state[1].last_error_code,null);
    assert.ok(state[1].last_success_at>before.last_success_at);
    assert.equal((await refresh(f,'2',1400)).status,'complete');
    assert.equal(await bindingCount(pool),1400);
  } finally {await f.close();}
});

for(const duplicate of [false,true]){
  test('effective target rechecks '+(duplicate?'both original bindings before the deferred database check':'the current physical owner and snapshot'),{timeout:120000},async()=>{
    const f=await startCatalogFixture();
    try {
      await finishInitialBatch(f);
      const {pool,actor}=f;
      const orders=await boundOrders(pool);
      const first=orders.find(o=>o.salesContractNo==='SYN-SALES-1'),peer=orders.find(o=>o.salesContractNo==='SYN-SALES-2');
      assert(first&&peer);
      const primary=duplicate?peer.id:(await createSalesOrder(pool,{creationSource:'manual'})).id;
      const pair=[first.id,primary].sort();
      const c=await pool.connect();
      try{
        await c.query('BEGIN');
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended('order-effective-attribution',0))");
        const caseId=(await c.query(`INSERT INTO sales_order_normalization_cases
          (first_order_id,second_order_id,created_by,request_id,payload_hash) VALUES($1,$2,$3,$4,$5) RETURNING id`,
          [...pair,actor.internalUserId,randomUUID(),'a'.repeat(64)])).rows[0].id;
        await c.query(`INSERT INTO sales_order_normalization_case_events
          (case_id,version,actor_id,request_id,payload_hash,event_type,reason,evidence) VALUES($1,1,$2,$3,$4,'opened','synthetic','{}')`,
          [caseId,actor.internalUserId,randomUUID(),'b'.repeat(64)]);
        const change=(await c.query(`INSERT INTO sales_order_attribution_changes
          (case_id,case_version,change_type,actor_id,request_id,payload_hash,evidence_hash,evidence_basis,reason)
          VALUES($1,1,'normalize',$2,$3,$4,$4,'{}','synthetic') RETURNING id`,
          [caseId,actor.internalUserId,randomUUID(),'c'.repeat(64)])).rows[0].id;
        for(const id of pair)await c.query(`INSERT INTO sales_order_attribution_members
          (change_id,sales_order_id,effective_order_id,previous_version) VALUES($1,$2,$3,0)`,[change,id,primary]);
        for(const id of pair)await writeAttributionHeadInTransaction(c,change,id);
        if(duplicate){
          // Inspect the inconsistent mapping in this transaction only. PostgreSQL
          // independently refuses to persist it at the deferred constraint.
          await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ainuoke-source:'+f.sourceKey]);
          const sourceJob=(await c.query("SELECT * FROM ainuoke_sync_jobs WHERE source_id='1' FOR UPDATE")).rows[0];
          assert.deepEqual(await locateSyncTarget(c,sourceJob,accountFingerprint(selectedConfig)),
            {kind:'conflict',code:'source_binding_conflict'});
          await assert.rejects(c.query('COMMIT'),/distinct trusted contracts cannot share one effective SO/);
        }else await c.query('COMMIT');
      }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
      if(duplicate){
        assert.equal((await boundOrders(pool)).length,2);
        return;
      }
      const job=await refresh(f,'1',3,'',true);
      assert.equal(await bindingCount(pool),2);
      assert.equal(job.status,'complete',JSON.stringify(job.result));
      assert.equal(job.result.orderId,primary);
      const snapshot=await pool.query(`SELECT 1 FROM ainuoke_material_source_snapshots
        WHERE run_id=$1 AND sales_order_id=$2 AND source_link_id=$3 AND attribution_change_id IS NOT NULL`,
        [job.result.publicationRunId,primary,first.sourceLinkId]);
      assert.equal(snapshot.rowCount,1);
    }finally{await f.close();}
  });
}

test('competing workers cannot take a live lease and a failed material write rolls back order intake',{timeout:120000},async()=>{
  const f=await startCatalogFixture();
  try{
    await finishInitialBatch(f);
    const {pool,actor,sourceKey}=f;
    const request=()=>requestContractSync(pool,actor,{sourceKey,sourceId:'3',requestId:randomUUID()});
    const {jobId}=await request();
    const before=(await pool.query('SELECT id FROM sales_orders ORDER BY id')).rows;
    await pool.query('ALTER TABLE ainuoke_material_source_snapshots ADD CONSTRAINT simulated_snapshot_failure CHECK(false) NOT VALID');
    let busy=false;
    const result=await runSyncTick(pool,actor,selectedConfig,{automatic:false,adoptNewOrders:true,collect:async(_cfg,req)=>{
      assert.equal(req.mode,'catalog-contracts');
      busy=(await f.tick()).status==='busy';
      return reliableWorkerFixture(req.mode,'',req.contracts,1001);
    }});
    assert.equal(busy,true);
    assert.equal(result.jobs[0].status,'failed');
    assert.equal((await pool.query('SELECT result FROM ainuoke_sync_jobs WHERE id=$1',[jobId])).rows[0].result.code,'sync_publish_failed');
    assert.deepEqual((await pool.query('SELECT id FROM sales_orders ORDER BY id')).rows,before);
    assert.equal(await bindingCount(pool),2);
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_contract_observations WHERE job_id=$1',[jobId])).rowCount,0);
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_sync_failure_evidence WHERE job_id=$1',[jobId])).rowCount,1);
  }finally{await f.close();}
});

test('verified Next order details publish from a 1001-row directory without losing the original capture proof',{timeout:120000},async t=>{
  const key='WEAVEOPS_NEXT_ORDER_DETAILS',previous=process.env[key];
  t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
  process.env[key]='1';
  const {pool,sourceKey,close}=await startCatalogFixture();
  try {
    await addBindings(pool,998);
    const {capture}=await validateCatalogDiagnostic(
      reliableWorkerFixture('catalog-discovery','',[],1001),selectedConfig,
      {mode:'catalog-discovery',contracts:[]},Date.now());
    assert.equal(capture.mode,'catalog-discovery');
    const contract='SYN-SALES-3';
    const {capture:{reads}}=reliableWorkerFixture('catalog-contracts','',[contract]) as {
      capture:{reads:{reportId:string;phase:string;pages:AdditionBundle['colors'][string]}[]};
    };
    const pages=(phase:string)=>reads.find(r=>r.reportId==='6087105'&&r.phase===phase)!.pages;
    const requestId=randomUUID();
    const publish=()=>publishNextCatalog(pool,sourceKey,accountFingerprint(selectedConfig),requestId,capture.bundle,{
      version:1,phase:'automatic',reads:[{contract,pages:pages('primary'),verification:pages('verification')}],
    });
    await publish();
    assert.equal((await publish()).replayed,true);
    const {rows}=await pool.query(`SELECT metadata->'results'->0 AS result FROM operation_logs
      WHERE entity_type='AinuokeCatalogRun' AND metadata->>'code'='next_order_details_v1' AND metadata->>'requestId'=$1`,[requestId]);
    assert.equal(rows.length,1);
    assert.equal(rows[0].result.status,'applied');
  } finally {await close();}
});

test('manual refresh can lock its mirror while the sync worker waits for the physical order',{timeout:30000},async()=>{
  const f=await startCatalogFixture();
  const manual=await f.pool.connect(),worker=await f.pool.connect();
  let manualOpen=true;
  try {
    await manual.query('BEGIN');
    await worker.query('BEGIN');
    await worker.query("SET LOCAL lock_timeout='10s'");
    const job=(await worker.query("SELECT * FROM ainuoke_sync_jobs WHERE source_id='1' FOR UPDATE")).rows[0];
    const owner=(await manual.query("SELECT sales_order_id FROM ainuoke_sales_order_contract_mirrors WHERE source_id=$1",[job.source_id])).rows[0].sales_order_id;
    const pid=(await worker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    await freezePhysicalOrderGroups(manual,[owner]);
    await lockEffectiveAttribution(worker);
    await worker.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",['ainuoke-source:'+f.sourceKey]);
    const pending=locateSyncTarget(worker,job,accountFingerprint(selectedConfig)).catch((error:unknown)=>({kind:'error' as const,error}));
    try {
      // Wait for a real lock dependency, not a timing guess. NOWAIT keeps a
      // regression from turning into a deadlock in the disposable database.
      const until=Date.now()+5000;
      while(!(await manual.query('SELECT pg_backend_pid()=ANY(pg_blocking_pids($1)) AS waiting',[pid])).rows[0].waiting){
        assert.ok(Date.now()<until,'worker should be waiting on the manual refresh');
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      for(const table of ['ainuoke_sales_order_contract_mirrors','sales_order_source_links']){
        const row=await manual.query(`SELECT sales_order_id FROM ${table} WHERE sales_order_id=$1 FOR UPDATE NOWAIT`,[owner]);
        assert.equal(row.rowCount,1);
      }
    } finally {
      await manual.query('ROLLBACK');
      manualOpen=false;
      const target=await pending;
      if(target.kind==='error')throw target.error;
      assert.equal(target.kind,'bound');
      assert.equal(target.order.sourceOwnerOrderId,owner);
    }
  } finally {
    if(manualOpen)await manual.query('ROLLBACK');
    await worker.query('ROLLBACK');
    manual.release();worker.release();await f.close();
  }
});
