import assert from "node:assert/strict";
import test from "node:test";
import { monthlyFixture } from "./next-monthly-fixture.mjs";
import { monthlyObservation, verifyMonthlyLedger } from "../production-scheduling/monthly-executions.ts";
import { createProductionPlanClient } from "../../features/production-scheduling/server/production-plan-client.ts";

test("N2 monthly workshop review through real PostgreSQL, trusted session, stable owners and strict projection", {timeout:120000}, async t =>{
  const f = await monthlyFixture(t);
  const url = f.base+"/api/v1/production-scheduling/monthly-executions";
  const get = (extra="",cookie=f.reader.cookie,method="GET") => fetch(url+"?month="+f.month+extra,{method,headers:cookie?{Cookie:cookie}:{}});
  const logs = async () => (await f.pool.query("SELECT count(*)::int AS n FROM operation_logs")).rows[0].n;
  const before = await logs();
  const response = await get(), data = await response.json();
  assert.equal(response.status,200,JSON.stringify(data.error)+JSON.stringify(f.errors));
  assert.equal(data.total,4);
  assert.equal(data.groups.length,2);
  const actual = data.items.find(item => item.assignmentId===f.completed.assignmentId);
  assert.deepEqual(actual.history.map(row=>row.completedQuantity),["12","24","22"]);
  assert.equal(actual.groupName,"一组");
  assert.equal(actual.siteName,"缝制车间");
  assert.equal(actual.orderId,f.completed.orderId);
  assert.equal(monthlyObservation(f.month,f.today,actual.history).trial,"22");
  const cross = data.items.find(item=>item.assignmentId===f.cross.assignmentId);
  assert.equal(monthlyObservation(f.month,f.today,cross.history).trial,null);
  assert.ok(data.items.find(item=>item.assignmentId===f.cancelled.assignmentId)?.cancelled);
  assert.ok(!data.items.some(item=>[f.outside.assignmentId,f.planned.assignmentId].includes(item.assignmentId)));
  assert.doesNotMatch(JSON.stringify(data),/currency|price|labor|salePrice|commodity|commercial|requestId|resourceFacts|plannedQuantity|developmentCost|后改名称/iu);
  const previous = await fetch(url+"?month="+f.previous.slice(0,7),{headers:{Cookie:f.reader.cookie}});
  const old = await previous.json();
  assert.equal(old.total,1);
  assert.equal(old.items[0].assignmentId,f.cross.assignmentId);
  assert.equal(monthlyObservation(old.query.month,f.today,old.items[0].history).trial,null);
  const page = await (await get("&limit=1&groupId="+f.one.id)).json();
  const next = await (await get("&limit=1&offset=1&groupId="+f.one.id)).json();
  assert.equal(page.total,2);
  assert.equal(page.groups.length,2);
  assert.notEqual(page.items[0].assignmentId,next.items[0].assignmentId);
  assert.equal((await (await get("&search="+encodeURIComponent("缝制车间 White 一组"))).json()).total,1);
  assert.equal((await (await get("&search="+actual.assignmentId)).json()).total,1);
  assert.equal((await (await get("&search=SYN-CLOSE-STYLE-1")).json()).total,1);
  assert.equal((await (await get("&groupId="+f.one.id+"&search="+encodeURIComponent("二组"))).json()).total,0);
  for(const bad of ["&month=2020-01","&limit=26","&amount=42","&groupId=1","&scope=all","&offset=-1"])
    assert.equal((await get(bad)).status,400);
  assert.equal((await get("",null)).status,401);
  assert.equal((await get("",f.denied.cookie)).status,403);
  assert.equal((await get("",f.reader.cookie,"POST")).status,405);
  const params = new URLSearchParams({month:f.month});
  const client = createProductionPlanClient((_,init)=>fetch(url+"?"+params,{...init,headers:{cookie:f.reader.cookie}}));
  assert.deepEqual(await client.monthlyExecutions(params),data);
  await assert.rejects(()=>client.monthlyExecutions(params,()=>false));
  for (const forge of [
    d=>d.items[0].history.pop(), d=>d.items[0].history[0].completedQuantity="-1", d=>d.items[0].history[0].version=99,
    d=>d.items[0].commercial={}, d=>d.items[0].groupId=f.planned.assignmentId, d=>d.items[0].history[0].amount=0,
    d=>d.items[0].assignmentId=d.items[1].assignmentId,d=>d.query.month="1900-01",d=>d.items.pop(), d=>d.total++
  ]) {
    const forged = structuredClone(data);
    forge(forged);
    assert.throws(()=>verifyMonthlyLedger(forged,data.query));
    const fake = createProductionPlanClient(async()=>Response.json(forged));
    await assert.rejects(()=>fake.monthlyExecutions(params));
  }
  await f.pool.query("DELETE FROM app_role_permissions WHERE role_id=$1 AND permission_key='schedule.view'",[f.reader.role]);
  assert.equal((await get()).status,403);
  assert.equal(await logs(),before);
  assert.deepEqual(f.errors,[]);
});
