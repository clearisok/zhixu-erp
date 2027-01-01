import assert from "node:assert/strict";
import test from "node:test";
import { monthDates, monthlyObservation, parseMonthlyExecutionQuery, type MonthlyEntry } from "./monthly-executions.js";

function entry(version:number, recordedDate:string, completedQuantity:string, actualStartDate:string|null,
  actualCompletedDate:string|null = null, reason=""): MonthlyEntry {
  return { version, recordedDate, completedQuantity, actualStartDate, actualCompletedDate, reason,
    status: actualCompletedDate ? "completed" : "in_progress" };
}
const feb = (...rows:MonthlyEntry[]) => monthlyObservation("2028-02","2028-05-12",rows);
const started = entry(1,"2028-02-03","7.1","2028-02-01");
const finished = entry(2,"2028-02-09","10.3","2028-02-01","2028-02-09");
const carry = entry(1,"2028-01-31","10.009","2028-01-20");
const end = entry(2,"2028-02-29","40.01","2028-01-20");

test("N2 requires a real month, bounded offsets, a single stable group, and no amounts or write actions", () => {
  assert.deepEqual(monthDates("2028-02"),{first:"2028-02-01",last:"2028-02-29",previous:"2028-01-31"});
  assert.equal(monthDates("2027-01").previous,"2026-12-31");
  assert.equal(monthDates("2100-02").last,"2100-02-28");
  for (const invalid of ["","month=2028","month=2028-13","month=2028-00","month=2028-02&month=2028-02",
    "month=2028-02&groupId=car","month=2028-02&search="+ "a".repeat(201),"month=2028-02&offset=-2",
    "month=2028-02&limit=26","month=2028-02&amount=5","month=2028-02&action=approve"]) {
    assert.throws(()=>parseMonthlyExecutionQuery(new URLSearchParams(invalid)));
  }
});

test("N2 open and finish within a month give one cumulative value, not the sum of versions", () => {
  const value = feb(started, finished);
  assert.equal(value.trial,"10.3");
  assert.equal(value.end?.version,2);
  assert.equal(value.before,null);
  assert.deepEqual(value.blocks,[]);
  assert.equal(feb(started).trial,null);
  assert.equal(feb({...started,actualStartDate:null}).trial,null);
  assert.equal(feb({...finished,version:1,actualStartDate:null}).trial,null);
  assert.equal(feb().trial,null);
});

test("N2 corrections including an explicit zero retain all revisions, no silent substitution", () => {
  const reduced = entry(3,"2028-02-09","0","2028-02-01","2028-02-09","冲回重复登记");
  assert.equal(feb(started,finished,reduced).trial,"0");
  assert.equal(feb(started,finished,reduced).changes.length,1);
  assert.equal(feb(started,finished,{...reduced,reason:""}).trial,null);
  assert.equal(feb(started,finished,{...reduced,recordedDate:"2028-03-05"}).trial,null);
  assert.equal(feb(started,{...finished,version:3}).trial,null);
  assert.equal(feb(started,{...finished,recordedDate:"2028-02-01"}).trial,null);
  assert.equal(feb({...started,recordedDate:"2028-02-08"}, {...finished,recordedDate:"2028-02-07",actualCompletedDate:"2028-02-07"}).trial,null);
});

test("N2 both calendar observations allow an exact registration difference, never monthly production",()=>{
  const value = feb(carry,end);
  assert.equal(value.observedChange,"30.001");
  assert.equal(value.trial,null);
  assert.deepEqual(value.blocks,["cross_month"]);
  assert.equal(feb(carry,{...end,completedQuantity:"10.009"}).observedChange,"0");
  assert.equal(feb(carry,{...end,completedQuantity:"9",reason:"上月重复"}).observedChange,null);
  assert.equal(feb({...carry,recordedDate:"2028-01-30"},end).observedChange,null);
  assert.equal(feb(carry,{...end,recordedDate:"2028-02-28"}).observedChange,null);
  assert.equal(monthlyObservation("2028-02","2028-02-29",[carry,end]).observedChange,null);
  assert.equal(feb(carry,end,entry(3,"2028-03-02","45","2028-01-20")).observedChange,"30.001");
  assert.equal(feb(carry,end,entry(3,"2028-03-02","39","2028-01-20",null,"跨期更正")).observedChange,null);
  assert.equal(feb({...carry,completedQuantity:"98765432109876543210.000000000001"},
    {...end,completedQuantity:"98765432109876543210.000000000002"}).observedChange,"0.000000000001");
});

test("N2 later backfill and ambiguous start or completion evidence never become current-month output",()=>{
  assert.ok(feb({...finished,version:1,recordedDate:"2028-03-01"}).blocks.includes("late_change"));
  assert.ok(feb({...finished,version:1,actualStartDate:"2028-01-15"}).blocks.includes("opening_missing"));
  assert.ok(feb({...started,actualStartDate:"2028-02-10"},finished).blocks.includes("dates"));
  assert.ok(feb(carry).blocks.includes("closing_missing"));
  assert.equal(feb(carry).end,null);
  assert.equal(feb({...finished,version:1,actualStartDate:"2028-01-18",actualCompletedDate:"2028-01-26"}).trial,null);
});

test("N2 moving a reported start across a month or reopening a completion keeps the original boundary in review",()=>{
  const previous = {...started,actualStartDate:"2028-01-31"};
  const moved = {...finished,reason:"开工日期改到二月"};
  const result = feb(previous,moved);
  assert.ok(result.blocks.includes("correction"));
  assert.equal(result.trial,null);
  assert.equal(result.startedHere,false);
  const reopen = entry(3,"2028-02-11","10.3","2028-02-01",null,"重新开工");
  const again = entry(4,"2028-02-14","12","2028-02-01","2028-02-14");
  assert.equal(feb(started,finished,reopen,again).trial,null);
  assert.equal(feb(started,{...finished,actualStartDate:"2028-02-02",reason:"核实本月日期"}).trial,"10.3");
});
