import test from "node:test";
import assert from "node:assert/strict";
import { createQuoteMasterServerClient } from "../../features/basic-settings/server/quote-master-server-client";
import { createServerQuoteMasterDependencies } from "../../features/basic-settings/server/quote-master-dependencies";
import { setSessionReadScope, clearSessionReads, navigationReadCache } from "../../features/server-auth/session-read-cache";
import { createQuoteServerClient } from "../../features/quote-center/server/quote-server-client";
import { createSalesOrderServerClient } from "../../features/order-center/server/sales-order-server-client";

test("real master adapters share seven reads instead of seventeen and invalidate after writes", async()=>{
 setSessionReadScope("synthetic:all");const paths:string[]=[];
 const client=createQuoteMasterServerClient({applicationCache:true,fetchImpl:(async(url,init)=>{
  const path=String(url);paths.push(path);
  if(init?.method==="POST")return Response.json({trim:{id:"synthetic"}});
  return Response.json({brands:[],customerSalespeople:[],fabrics:[],trims:[],settings:null,suppliers:[],manufacturingPresets:[]});
 }) as typeof fetch});
 const dependencies=createServerQuoteMasterDependencies(["quote.view","settings.trim.edit"],client);
 await dependencies.load();assert.equal(paths.length,7);assert.equal(new Set(paths).size,7);
 await dependencies.load();assert.equal(paths.length,7);
 await client.createTrim({name:"Synthetic",specification:"",supplier:"",unit:"个",defaultLossRate:null,unitPrice:null});
 await dependencies.load();assert.equal(paths.length,15);
 setSessionReadScope(null);
});
test("quote and order preload uses the exact query once; subsequent visits revalidate",async()=>{
 setSessionReadScope("synthetic:reader");let quotes=0,orders=0;
 const q=createQuoteServerClient({applicationCache:true,fetchImpl:(async()=>{quotes++;return Response.json({quotes:[],page:{limit:25,offset:0,count:0,total:0}});}) as typeof fetch});
 const o=createSalesOrderServerClient({applicationCache:true,fetchImpl:(async()=>{orders++;return Response.json({salesOrders:[],page:{limit:50,offset:0,total:0,hasMore:false}});}) as typeof fetch});
 const query={limit:25,offset:0};await q.list(query,{preload:true});await q.list(query);assert.equal(quotes,1);await q.list(query);assert.equal(quotes,2);
 await o.list({limit:50},{preload:true});await o.list({limit:50});assert.equal(orders,1);await o.list({limit:50});assert.equal(orders,2);
 clearSessionReads();await q.list(query);assert.equal(quotes,3);setSessionReadScope(null);
});

const emptyList = () => Response.json({salesOrders:[],page:{limit:50,offset:0,total:0,hasMore:false}});

test("order list has one 15 second deadline across fetch and JSON, then can retry", async t => {
 t.mock.timers.enable({apis:["setTimeout"]});
 for (const phase of ["fetch","body"]) {
  let signal: AbortSignal | null | undefined;
  let attempts=0;
  const client=createSalesOrderServerClient({fetchImpl:async(_,init)=>{
   signal=init?.signal;
   if (attempts++) return emptyList();
   if (phase==="fetch") return new Promise<Response>(()=>{});
   return new Response(new ReadableStream());
  }});
  const first=client.list();
  await Promise.resolve();
  const failure=assert.rejects(first,{code:"order_list_timeout"});
  t.mock.timers.tick(14999);
  assert.equal(signal?.aborted,false);
  t.mock.timers.tick(1);
  await failure;
  assert.equal(signal?.aborted,true);
  assert.equal((await client.list()).page.total,0);
 }
});

test("navigation preload ownership, A → B → A, session replacement and concurrent subscribers",async t=>{
 setSessionReadScope("user-a:full");
 t.after(()=>setSessionReadScope(null));
 const requests:AbortSignal[]=[];
 const client=createSalesOrderServerClient({applicationCache:true,fetchImpl:async(_,init)=>{
  requests.push(init!.signal!);
  return new Promise<Response>(()=>{});
 }});
 const preload=client.list({search:"A"},{preload:true});
 const visit=async(search:string)=>{
  const controller=new AbortController();
  const failure=assert.rejects(client.list({search},{signal:controller.signal}),{name:"AbortError"});
  await Promise.resolve();
  return {controller,failure};
 };
 const a=await visit("A");
 assert.equal(requests.length,1);
 navigationReadCache.beginNavigation();
 assert.equal(requests[0].aborted,false,"navigation intent alone must not fail the still-mounted page");
 a.controller.abort();
 assert.equal(requests[0].aborted,true);
 const b=await visit("B");
 b.controller.abort();
 const again=await visit("A"), concurrent=await visit("A");
 assert.equal(requests.length,3);
 again.controller.abort();
 assert.equal(requests[2].aborted,false);
 setSessionReadScope("user-a:restricted");
 assert.equal(requests[2].aborted,true);
 const downgraded=await visit("A");
 setSessionReadScope("user-b:full");
 const changed=await visit("A");
 setSessionReadScope(null);
 await Promise.all([assert.rejects(preload,{name:"AbortError"}),a.failure,b.failure,again.failure,concurrent.failure,downgraded.failure,changed.failure]);
 assert.ok(requests.every(s=>s.aborted));
});

test("401 and 403 are authoritative even with a stalled body",async()=>{
 for(const status of [401,403]){
  const client=createSalesOrderServerClient({fetchImpl:async()=>new Response(new ReadableStream(),{status})});
  await assert.rejects(client.list(),{status});
 }
});
