import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {finishInitialBatch, startCatalogFixture} from './ainuoke-catalog-fixture.js';
import {boundOrders} from '../ainuoke-source/service.js';
import {runSyncTick} from '../ainuoke-source/sync-worker.js';
import {reliableWorkerFixture,selectedConfig} from './selected-source-fixture.js';
import {createPersistedMaterialPorts} from '../ainuoke-source/reader.js';
import {requestContractSync} from '../ainuoke-source/sync-queue.js';

// Historical bindings do not have to be visible in today's directory.
// Synthetic orders live exclusively in startCatalogFixture's disposable cluster.
async function addBindings(pool:Pool, count:number, offset=0) {
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`WITH seed AS (
    SELECT gen_random_uuid() AS id, 'CAP-' || (i+$2::int) AS tag FROM generate_series(1, $1::int) i
  ), orders AS (
    INSERT INTO sales_orders(id,creation_source) SELECT id,'ainuoke' FROM seed RETURNING id
  ), links AS (
    INSERT INTO sales_order_source_links(sales_order_id,source_system,source_entity_type,external_id,sales_contract_no)
      SELECT id,'ainuoke','sales_contract',tag,tag FROM orders JOIN seed USING(id)
      RETURNING sales_order_id,external_id
  )
  INSERT INTO ainuoke_sales_order_contract_mirrors
    (sales_order_id,source_id,source_row_identity,sales_contract_no,inside_order_no,quantity,source_hash,fetched_at)
    SELECT sales_order_id,external_id,external_id,external_id,external_id,1,repeat('a',64),now() FROM links`,[count,offset]);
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
    let lost=false;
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
            if(sql.includes("UPDATE ainuoke_sync_jobs SET status='complete'"))published=true;
            if(sql==='COMMIT'&&published&&!lost){lost=true;throw Error('synthetic lost response');}
            return result;
          };
        }});
      };
    }});
    const result=await runSyncTick(uncertain,actor,selectedConfig,{automatic:false,collect:async(_config,r)=>{
      assert.equal(r.mode,'catalog-contracts');
      return reliableWorkerFixture('catalog-contracts','',r.contracts);
    }});
    assert.equal(lost,true);
    assert.equal(result.jobs[0].status,'complete');
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_contract_observations WHERE job_id=$1',[jobId])).rowCount,1);
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_sync_failure_evidence WHERE job_id=$1',[jobId])).rowCount,0);
    assert.equal((await pool.query('SELECT 1 FROM ainuoke_sync_jobs WHERE retry_of=$1',[jobId])).rowCount,0);

    const next=await request();
    await pool.query('ALTER TABLE ainuoke_sync_failure_evidence ADD CONSTRAINT synthetic_fault CHECK(false) NOT VALID');
    f.failNextCapture();
    await assert.rejects(f.tick(),/synthetic_fault/);
    assert.equal((await pool.query('SELECT status FROM ainuoke_sync_jobs WHERE id=$1',[next.jobId])).rows[0].status,'running');
    await pool.query('ALTER TABLE ainuoke_sync_failure_evidence DROP CONSTRAINT synthetic_fault');
    assert.equal((await f.tick()).status,'paused');
    assert.equal((await pool.query('SELECT status FROM ainuoke_sync_jobs WHERE id=$1',[next.jobId])).rows[0].status,'unknown');
  } finally { await f.close(); }
});
