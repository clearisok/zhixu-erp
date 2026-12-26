import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { closingFixture } from "./closing-fixture.ts";
import { readOrderProductionPlans, previewProductionPlan, executeProductionPlan } from "../production-scheduling/service.ts";
import { previewProductionExecution, executeProductionExecution } from "../production-scheduling/execution-service.ts";
import { monthDates } from "../production-scheduling/monthly-executions.ts";

export async function monthlyFixture(t, ui = false) {
  const f = await closingFixture(t, false, true, ui ? { staticDirectory:resolve("dist/client") } : {});
  const today = (await f.pool.query("SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date::text AS day")).rows[0].day;
  const month = today.slice(0,7), { first, previous } = monthDates(month);
  const calendar = await f.resource("calendars",{name:"车间演练日历", enabled:true, remark:"",workingWeekdays:[1,2,3,4,5],exceptions:[]});
  const site = await f.resource("sites",{name:"缝制车间",enabled:true,remark:"",countryCode:null,productionCalendarId:calendar.id,preProductionSampleLeadDays:0});
  const group = async name => f.resource("groups",{...f.groupData,name,shortName:name,productionSiteId:site.id});
  const one = await group("一组"), two = await group("二组");
  const external = await f.resource("factories",{name:"外部工厂",enabled:true,remark:"",shortName:"外部",contactPerson:"",phone:""});
  const plan = async intent => {
    const preview = await previewProductionPlan(f.pool,f.editor.actor,intent);
    const saved = await executeProductionPlan(f.pool,f.editor.actor,{requestId:randomUUID(),intent:preview.intent,previewHash:preview.previewHash});
    assert.equal(saved.status,"applied");
    return saved;
  };
  const create = async (executor = one, color = "Blue") => {
    const {id:orderId} = await f.order(false);
    const state = await readOrderProductionPlans(f.pool,f.editor.actor,orderId);
    const colorId = state.order.colors.find(row => row.colorName === color).id;
    const outside = executor === external;
    const saved = await plan({action:"create",orderId,assignmentId:null,expectedVersion:0,expectedPlanVersion:state.order.planVersion,
      data:{executionType:outside?"outsource":"internal",executorId:executor.id,colorId,plannedQuantity:"30",
      duration:{mode:"workdays",workdays:2},dates:outside?{mode:"manual_fixed",startDate:"2027-01-04",endDate:"2027-01-05"}:{mode:"auto_queue",startDate:"2027-01-04"},remark:""}});
    return { orderId,assignmentId:saved.assignments.find(row=>row.orderId===orderId).id };
  };
  const record = async ({orderId,assignmentId},completedQuantity,actualStartDate,actualCompletedDate,reason="") => {
    const state = await readOrderProductionPlans(f.pool,f.editor.actor,orderId);
    const intent = {action:"record_execution",orderId,assignmentId,expectedAssignmentVersion:state.assignments.find(row=>row.id===assignmentId).version,
      expectedExecutionVersion:state.executions[assignmentId]?.version??0,expectedPlanVersion:state.order.planVersion,
      data:{status:actualCompletedDate?"completed":"in_progress",completedQuantity,actualStartDate,actualCompletedDate},reason,replan:null};
    const preview = await previewProductionExecution(f.pool,f.editor.actor,intent);
    const saved = await executeProductionExecution(f.pool,f.editor.actor,{requestId:randomUUID(),intent:preview.intent,previewHash:preview.previewHash});
    assert.equal(saved.status,"applied");
  };
  const completed = await create();
  await record(completed,"12",first,null);
  await record(completed,"24",first,today);
  await record(completed,"22",first,today,"复核成品，扣回重复登记 2 件");
  const cross = await create(one,"White");
  await record(cross,"35",previous,today);
  const active = await create(two);
  await record(active,"9.75",first,null);
  const cancelled = await create(two,"White");
  await record(cancelled,"4",null,null);
  const state = await readOrderProductionPlans(f.pool,f.editor.actor,cancelled.orderId);
  await plan({action:"cancel",...cancelled,expectedVersion:state.assignments[0].version,expectedPlanVersion:state.order.planVersion,reason:"剩余计划另行安排"});
  const planned = await create();
  const outside = await create(external);
  await record(outside,"18",first,today);
  await f.resource("groups",{...f.groupData,name:"后改名称",shortName:"后改",productionSiteId:site.id},one.id,one.version);
  const reader = await f.user("monthly.reader",["order.view","schedule.view"]);
  const denied = await f.user("monthly.denied",["schedule.view"]);
  return { ...f, month, today, first, previous, one, two, completed, cross, active, cancelled, planned, outside, reader, denied, record, create };
}
