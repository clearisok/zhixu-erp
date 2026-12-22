import {startCatalogFixture} from "./ainuoke-catalog-fixture.js";
import {createPersistedMaterialPorts} from "../ainuoke-source/reader.js";

import test from "node:test";
import assert from "node:assert/strict";
import {startContinuousFixture} from "./ainuoke-continuous-fixture.js";
import {resolve} from "node:path";
test("order alerts use persisted pending-zero colors and trusted fresh material facts",{timeout:120000},async()=>{
 const x=await startContinuousFixture(resolve("dist/client"),{orderAlerts:true});
 try{
  const unauth=await fetch(x.base+'/api/v1/sales-orders');assert.equal(unauth.status,401);
  const cookie=await x.login(x.users[0]);
  const read=async()=>{const r=await fetch(x.base+'/api/v1/sales-orders',{headers:{cookie}});assert.equal(r.status,200);assert.match(r.headers.get('cache-control')||'',/no-store/);return await r.json();};
  let queries=0;
  const originalQuery=x.pool.query;
  x.pool.query=function(this: typeof x.pool, ...args: unknown[]){queries++;return Reflect.apply(originalQuery,this,args);} as typeof x.pool.query;
  const data=await read(),item=data.salesOrders[0];
  x.pool.query=originalQuery;
  assert.ok(queries<20,`bounded batch query count: ${queries}`);
  assert.equal(item.colorCount,2);
  assert.deepEqual(item.alerts,[{code:'color_quantity_zero',count:1,pendingCount:1},{code:'material_unit_missing',count:1}]);
  for(const username of x.users.slice(1)){
   const roleCookie=await x.login(username);
   const r=await fetch(x.base+'/api/v1/sales-orders',{headers:{cookie:roleCookie}});
   assert.equal(r.status,200);assert.deepEqual((await r.json()).salesOrders[0].alerts,item.alerts);
  }
  assert.doesNotMatch(JSON.stringify(data),/purchaseUnitPrice|sourcePricing|QtyUnit|SupplierName/);
  const color=(await x.pool.query("SELECT quantity,source_metadata FROM ainuoke_sales_order_color_mirrors WHERE source_line_identity='synthetic-pending-color'")).rows[0];
  assert.equal(Number(color.quantity),0);assert.equal(color.source_metadata.sourceQuantity,null);assert.equal(color.source_metadata.quantityPendingConfirmation,true);
  x.setMode('stale');assert.deepEqual((await read()).salesOrders[0].alerts.map((a:{code:string})=>a.code),['color_quantity_zero','material_source_stale']);
  x.setMode('failed');await assert.rejects(x.capture());assert.deepEqual((await read()).salesOrders[0].alerts.map((a:{code:string})=>a.code),['color_quantity_zero','material_source_unavailable']);
  x.setMode('ready');await x.capture();assert.ok((await read()).salesOrders[0].alerts.some((a:{code:string})=>a.code==='material_unit_missing'));
  await assert.rejects(x.pool.query("UPDATE ainuoke_material_source_snapshots SET content_hash=$1",['0'.repeat(64)]),(error:unknown)=>(error as {code?:string}).code==='23514');
  assert.deepEqual((await read()).salesOrders[0].alerts.map((a:{code:string})=>a.code),['color_quantity_zero','material_unit_missing']);
  await x.pool.query("DELETE FROM app_role_permissions WHERE role_id='role-server-admin' AND permission_key='style_progress.read'");
  assert.deepEqual((await read()).salesOrders[0].alerts.map((a:{code:string})=>a.code),['color_quantity_zero']);
  assert.deepEqual(x.errors,[]);
 }finally{await x.close();}
});

test("RR material preparation deduplicates captures and bodies without sharing order results or failures", {timeout:120000}, async t=>{
 const x=await startCatalogFixture(undefined,{contracts:["SYN-SALES-1","SYN-SALES-2","SYN-SALES-3","SYN-SALES-4"]});
 t.after(()=>x.close());
 await x.tick();
 let chunkReads=0,bodyReads=0,now=Date.now(),fault="";
 // Corrupt returned copies only. Use the real transaction, profiles, queries and rollbacks.
 const pool=new Proxy(x.pool,{get(target,property){
  if(property!=="connect")return Reflect.get(target,property);
  return async()=>{
   const client=await target.connect();
   return new Proxy(client,{get(current,key){
    if(key==="query")return async(sql:string,params?:unknown[])=>{
     const result=await current.query(sql,params);
     if(sql.includes("FROM ainuoke_catalog_evidence_chunks"))chunkReads++;
     if(sql.includes("FROM ainuoke_contract_contents c JOIN")){
      bodyReads++;
      if(fault==="body")result.rows[0].body.groups=[];
     }
     if(sql.includes("FROM ainuoke_material_order_heads h JOIN")){
      const h=result.rows.at(-1);
      if(fault==="header")h.discovery_hash="0".repeat(64);
      if(fault==="account")h.account_fingerprint="0".repeat(64);
      if(fault==="capture")h.verified_material_manifest.captureHash="0".repeat(64);
      if(fault==="manifest")h.verified_material_manifest.manifest[0].group=-1;
     }
     return result;
    };
    const value=Reflect.get(current,key);return typeof value==="function"?value.bind(current):value;
   }});
  };
 }});
 const ports=createPersistedMaterialPorts(pool,{sourceKey:x.sourceKey,maxAgeMs:1800000},()=>now);
 const prepare=()=>ports.prepareBatch!(x.actor,x.orderIds);
 const batch=await prepare();
 assert.deepEqual([chunkReads,bodyReads],[2,4]);
 const orders=await Promise.all(x.orderIds.map(async id=>{
  const order=await batch.resolveVisibleOrder(x.actor,id);assert.ok(order);return order;
 }));
 // The full directory adapter emits one SHA-256 digest per successful adaptation.
 const digest=t.mock.method(crypto.subtle,"digest");
 const actual=await Promise.all(orders.map(order=>batch.loadSource!(order,x.actor)));
 const directoryCalls=digest.mock.calls.filter(call=>new TextDecoder().decode(call.arguments[1]).includes("ainuoke-order-discovery.v1"));
 assert.equal(directoryCalls.length,2,"parallel orders adapt each private capture once");
 digest.mock.restore();
 for(const [i,order] of orders.entries()){
  assert.ok(actual[i]?.snapshots.length);
  assert.deepEqual(actual[i],await ports.loadSource!(order,x.actor));
 }
 assert.deepEqual([chunkReads,bodyReads],[6,8],"independent requests read fresh evidence");
 const order=orders[0],original=structuredClone(actual[0]);
 actual[0]!.snapshots.length=0;
 assert.deepEqual(await batch.loadSource!(order,x.actor),original);
 order.version++;
 assert.equal(await batch.loadSource!(order,x.actor),null);
 assert.notEqual((await batch.resolveVisibleOrder(x.actor,order.id))?.version,order.version);
 await assert.rejects(batch.resolveVisibleOrder({...x.actor,userId:orders[1].id},order.id),/source_actor_unavailable/);
 now+=3600000;
 assert.equal((await batch.loadSource!(orders[1],x.actor))?.issue,"stale");
 for(const [key,code] of Object.entries({header:/source_snapshot_changed/,account:/source_snapshot_changed/,body:/content_integrity_failure/,capture:/content_capture_invalid/,manifest:/content_manifest_invalid/})){
  fault=key;
  await assert.rejects(prepare(),code);
 }
 fault="";
 assert.ok(await prepare(),"failure must not leak into the next transaction");
});
