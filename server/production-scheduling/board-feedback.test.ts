import { test, mock } from "node:test";
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T03:00:00Z") });
const TODAY = "2026-12-30";
import assert from "node:assert/strict";
import { applyFeedback, defaultBalance, forecastFinish } from "../../features/production-scheduling/line-feedback.ts";
import { checkPlan, pendingQty } from "../../features/production-scheduling/line-plan.ts";
import { type Feedback, type Line, type Plan, type Seed } from "../../features/production-scheduling/line-types.ts";

const first: Line = {
  id: 1,
  order: 11,
  group: 1,
  start: "2027-01-02",
  end: "2027-01-09",
  q: 6000,
  daily: 1000,
  state: "planned",
  completed: 0,
};
const second: Line = { ...first, id: 2, order: 12, start: "2027-01-09", end: "2027-01-16" };
const source: Plan = {
  groups: [1, 2, 3].map((groupNo) => ({ groupNo, home: String(groupNo), name: String(groupNo) })),
  slots: [first, second],
  stocks: {},
  urgent: [],
  next: 10000,
};
const seeds = [11, 12].map((j) => ({ j, q: 6000, color: "黑色", d: "T" + j })) as Seed[];
const act = (p: Plan, input: Partial<Feedback> = {}, rows = seeds) =>
  applyFeedback(p, rows, { id: 1, action: "start", date: TODAY, completed: 0, ...input }, "2027-02-01");
const online = act(source);
const report = act(online, { action: "progress", completed: 5000, date: "2027-01-05" });
const pause: Partial<Feedback> = { action: "pause", date: "2027-01-05", completed: 5000, reason: "临时插单" };

test("同一组仅可上线队首一款，允许其他组同时生产", () => {
  assert.throws(() => act(source, { id: 2 }), /队首/);
  assert.throws(() => act(online, { id: 2 }), /在线款/);
  assert.throws(() => act(online), /重复/);
  for (const action of ["progress", "pause", "finish", "forecast"] as const) {
    assert.throws(() => act(source, { action }), /先确认上线/);
  }
  const two = act({ ...online, slots: [online.slots[0], { ...second, group: 2 }] }, { id: 2 });
  checkPlan(two, seeds);
  assert.equal(two.slots[1].state, "online");
});

test("上线不改后单，保留计划、实际与预估三组数值", () => {
  const a = online.slots[0];
  assert.equal(a.start, TODAY);
  assert.equal(a.actualStart, TODAY);
  assert.equal(a.plannedStart, first.start);
  assert.equal(a.plannedEnd, first.end);
  assert.equal(a.end, "2027-01-06");
  assert.equal(a.completed, 0);
  assert.equal(a.actualEnd, undefined);
  assert.equal(online.slots[1], source.slots[1]);
  assert.equal(first.state, "planned");
  assert.equal(report.slots[0].completed, 5000);
  assert.equal(report.slots[0].end, online.slots[0].end);
  assert.equal(report.slots[0].forecastEnd, "2027-01-07");
  checkPlan(report, seeds);
});

test("暂停 6000 件中的 5000 件，余量 1000 自动可排，原单继续受保护", () => {
  const p = act(report, pause);
  checkPlan(p, seeds);
  const s = p.slots[0];
  assert.equal(s.original, 6000);
  assert.equal(s.q, 5000);
  assert.equal(s.completed, 5000);
  assert.equal(s.state, "paused");
  assert.equal(s.actualEnd, pause.date);
  assert.equal(s.reason, "临时插单");
  assert.equal(s.details, "黑色余量");
  assert.equal(pendingQty(p, seeds[0]), 1000);
  assert.deepEqual(p.slots[1], second);
  assert.equal(report.slots[0].q, 6000);
  assert.throws(() => act(p, pause), /归档/);
  assert.throws(() => act(p, { id: 2, date: "2027-01-04" }), /冲突/);
  const handoff = act(p, { id: 2, date: "2027-01-05" });
  checkPlan(handoff, seeds);
  assert.equal(handoff.slots[1].actualStart, "2027-01-05");
});

test("暂停允许零产量，必须说明原因，复杂批次还须确认余量归属", () => {
  const p = act(online, { action: "pause", reason: "停机" });
  checkPlan(p, seeds);
  assert.equal(p.slots[0].q, 0);
  assert.equal(pendingQty(p, seeds[0]), 6000);
  assert.throws(() => act(online, { action: "pause", reason: "  " }), /暂停原因/);
  assert.equal(defaultBalance({ ...seeds[0], color: "" }), "整单余量");
  const rows = [
    {
      ...seeds[0],
      batches: [
        { date: "2027-02-01", qty: 3000 },
        { date: "2027-02-15", qty: 3000 },
      ],
    },
  ];
  assert.equal(defaultBalance(rows[0]), "");
  assert.equal(defaultBalance({ ...seeds[0], color: "黑色3000+白色3000" }), "");
  assert.throws(() => act(report, pause, rows), /剩余明细/);
  assert.throws(() => act(report, { ...pause, details: "整单余量" }, rows), /剩余明细/);
  const d = "第二批，黑色 M 600 件、L 400 件";
  assert.equal(act(report, { ...pause, details: d }, rows).slots[0].details, d);
});

test("调整日产与手填下线只更新本款，不影响实绩和后单", () => {
  const p = act(report, { action: "forecast", date: "2027-01-05", completed: 5000, daily: 400 });
  assert.equal(p.slots[0].forecastEnd, "2027-01-08");
  assert.equal(p.slots[0].plannedDaily, 1000);
  assert.equal(p.slots[0].daily, 400);
  for (const end of ["2027-01-06", "2027-01-18"]) {
    const next = act(p, { action: "forecast", date: "2027-01-05", completed: 5000, end });
    assert.equal(next.slots[0].end, end);
    assert.equal(next.slots[0].plannedEnd, first.end);
    assert.equal(next.slots[0].completed, 5000);
    assert.equal(next.slots[0].actualEnd, undefined);
    assert.equal(next.slots[1], second);
    checkPlan(next, seeds);
  }
  assert.throws(() => act(online, { action: "forecast", completed: 20, daily: 400 }), /不改变实绩/);
});

test("足量仍需手动下线，实产不足也可结束且不能重复下线", () => {
  const ended = act(report, { action: "finish", completed: 5000, date: "2027-01-05" });
  assert.equal(ended.slots[0].endDifference, 1000);
  assert.equal(ended.slots[0].completed, 5000);
  assert.equal(pendingQty(ended, seeds[0]), pendingQty(report, seeds[0]));
  const full = act(report, { action: "progress", completed: 6000, date: "2027-01-06" });
  assert.equal(full.slots[0].state, "online");
  assert.throws(() => act(full, { ...pause, completed: 6000, date: "2027-01-06" }), /已全部完成/);
  const done = act(full, { action: "finish", completed: 6000, date: "2027-01-06" });
  checkPlan(done, seeds);
  assert.equal(done.slots[0].state, "done");
  assert.equal(done.slots[0].actualEnd, "2027-01-06");
  assert.equal(pendingQty(done, seeds[0]), 0);
  assert.throws(() => act(done, { action: "finish", completed: 6000 }), /归档/);
});

test("拒绝非法日期、回退报工、非整数、超量、重复标识与无效操作", () => {
  for (const date of ["2026-12-29", "2027-02-29", "2027-01-03", "2029-01-01", "", "  "])
    assert.throws(() => act(source, { date }));
  for (const completed of [-1, 0.5, 6001, Infinity, NaN, "0" as unknown as number])
    assert.throws(() => act(online, { action: "progress", completed }));
  for (const daily of [0, -1, 1.5, 100001, NaN, Infinity]) assert.throws(() => act(online, { action: "forecast", daily }));
  assert.throws(() => act(report, { action: "progress", completed: 4000, date: "2027-01-05" }), /少于/);
  assert.throws(() => act(report, { action: "progress", completed: 5000, date: "2027-01-04" }), /早于/);
  assert.throws(() => act(report, { action: "forecast", date: "2027-01-05", completed: 5000, end: "2027-01-03" }));
  assert.throws(() => act(source, { action: "cancel" as Feedback["action"] }));
  assert.throws(() => act(source, { id: 123 }));
  assert.throws(() => act({ ...source, slots: [first, first] }));
  assert.throws(() => act(source, { date: "2028-12-30" }), /未来/);
  assert.throws(
    () => applyFeedback(source, seeds, { id: 1, action: "start", date: "9999-12-30", completed: 0 }, "9999-12-30"),
    /超出/,
  );
});

test("交接半产、周日休、奇数日产、短单和手填未来日期", () => {
  assert.equal(forecastFinish("2027-01-02", 500, 1000, true), "2027-01-02");
  assert.equal(forecastFinish("2027-01-02", 501, 1000, true), "2027-01-04");
  assert.equal(forecastFinish("2027-01-02", 501, 1001, true), "2027-01-02");
  assert.equal(forecastFinish("2027-01-02", 501, 1001, false), "2027-01-05");
  assert.equal(forecastFinish("2027-01-02", 0, 1000, false), "2027-01-02");
  assert.equal(act(source, { date: "2027-01-02" }).slots[0].end, "2027-01-09");
});

test("暂停后保留续料日期，余量需重新核实库存", () => {
  const original = { ...report, stocks: { 11: { qty: "5000", next: "2027-01-07" }, 12: { qty: "1000", next: "" } } };
  const after = act(original, pause);
  assert.deepEqual(after.stocks[11], { qty: "", next: "2027-01-07" });
  assert.deepEqual(after.stocks[12], original.stocks[12]);
  assert.equal(original.stocks[11].qty, "5000");
});

import {
  onlineProgress,
  factoryDate,
  elapsedShifts,
  composition,
  parseParts,
} from "../../features/production-scheduling/line-board-display.ts";
const sample: Line = { ...first, actualStart: "2026-12-30", start: "2026-12-30", q: 2000, daily: 200, state: "online" };
test("金边日期按已结束的生产日估算，上线半产，次日 100，第三天 300，周日不累加", () => {
  assert.equal(factoryDate(new Date("2026-12-30T16:59:59Z")), "2026-12-30");
  assert.equal(factoryDate(new Date("2026-12-30T17:00:00Z")), "2026-12-31");
  assert.equal(elapsedShifts("2027-01-03", "2027-01-04"), 0);
  assert.deepEqual(
    ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-03", "2027-01-04", "2027-01-05", "2027-03-01"].map(
      (d) => onlineProgress(sample, d).quantity,
    ),
    [0, 0, 100, 300, 700, 700, 900, 1900],
  );
  assert.equal(sample.completed, 0);
  assert.equal(sample.state, "online");
});
test("报工优先，下一完整工作日后续算，零产量也是反馈，修正日产不追溯改写", () => {
  const plan = { ...source, slots: [sample] };
  const progress = act(plan, { action: "progress", completed: 155, date: "2026-12-31" });
  const line = progress.slots[0];
  assert.deepEqual(onlineProgress(line, "2027-01-01"), { quantity: 155, estimated: false });
  assert.equal(onlineProgress(line, "2027-01-02").quantity, 355);
  assert.equal(onlineProgress(act(plan, { action: "progress", completed: 0 }).slots[0], "2026-12-31").quantity, 0);
  const changed = act(progress, { action: "forecast", completed: 155, daily: 300, date: "2027-01-02" }).slots[0];
  assert.equal(onlineProgress(changed, "2027-01-04").quantity, 655);
  assert.equal(changed.completed, 155);
  assert.equal(onlineProgress({ ...line, state: "paused" }, "2027-01-15").quantity, 155);
  assert.equal(onlineProgress(online.slots[0], "2026-12-31").quantity, 500);
});
test("排量按整单、分段区分，颜色号不误当件数，分段不挪用整单配色", () => {
  const parts = [
    { name: "蓝", qty: 1200 },
    { name: "绿", qty: 800 },
  ];
  const row = { ...seeds[0], q: 2000, color: "523色1200+822色800", colorPlan: { qty: 2000, shared: false, parts } };
  assert.equal(composition(row, sample, false).type, "整单排产");
  assert.deepEqual(composition(row, sample, false).parts, parts);
  assert.deepEqual(parseParts(row.color, 2000), [
    { name: "523色", qty: 1200 },
    { name: "822色", qty: 800 },
  ]);
  assert.deepEqual(parseParts("色号2000", 2000), []);
  assert.deepEqual(parseParts("色号1000/色号1000", 2000), []);
  assert.deepEqual(parseParts("麻灰:3700/黄色3600/粉色3300", 10600), [
    { name: "麻灰", qty: 3700 },
    { name: "黄色", qty: 3600 },
    { name: "粉色", qty: 3300 },
  ]);
  assert.deepEqual(parseParts("800黑色（81105/81112）", 10000), []);
  assert.deepEqual(parseParts("黑色1200+绿色810", 2000), []);
  assert.deepEqual(composition(row, { ...sample, q: 600 }, true).parts, []);
  assert.deepEqual(composition(row, { ...sample, q: 600, details: "蓝:300+绿:300" }, true).parts, [
    { name: "蓝", qty: 300 },
    { name: "绿", qty: 300 },
  ]);
});

import { productionDays, dailyRate } from "../../features/production-scheduling/line-board-display.ts";
import { dailyTotal } from "../../features/production-scheduling/line-feedback.ts";
import { changesBetween } from "../../features/production-scheduling/line-diff.ts";
const dailyPlan: Plan = { ...source, slots: [{ ...sample, daily: 400, end: "2027-01-06" }] };
const outputFor = (p: Plan, date: string, output: number, replaceOutput?: number, today = "2027-01-06") =>
  applyFeedback(
    p,
    seeds,
    { id: 1, date, output, replaceOutput, completed: dailyTotal(p.slots[0], date, output), action: "progress" },
    today,
  );
test("日报含今天、止于下线，进度不提前累计今天的预计产量，周日显示零", () => {
  const s = dailyPlan.slots[0];
  assert.equal(productionDays(s, "2026-12-29").length, 0);
  assert.deepEqual(productionDays(s, "2026-12-31"), [
    { date: "2026-12-30", quantity: 200, basis: "预计日产" },
    { date: "2026-12-31", quantity: 400, basis: "预计日产" },
  ]);
  assert.equal(onlineProgress(s, "2026-12-31").quantity, 200);
  assert.deepEqual(productionDays(s, "2027-01-03").at(-1), { date: "2027-01-03", quantity: 0, basis: "假期" });
  assert.equal(productionDays(s, "2027-02-01").at(-1)?.date, s.end);
  assert.equal(
    productionDays(s, "2027-02-01").reduce((n, d) => n + d.quantity, 0),
    s.q,
  );
  assert.deepEqual(productionDays(first, "2027-01-06"), []);
});
test("先填今天、再补昨天，已报按原值确认覆盖，报零与未报不同，累计可纠错", () => {
  const a = outputFor(dailyPlan, "2026-12-31", 320),
    b = outputFor(a, TODAY, 395);
  assert.equal(b.slots[0].completed, 715);
  assert.equal(b.slots[0].lastReport, "2026-12-31");
  assert.equal(onlineProgress(a.slots[0], "2026-12-31").quantity, 520);
  assert.equal(onlineProgress(b.slots[0], "2026-12-31").quantity, 715);
  for (const previous of [undefined, 0, 394]) assert.throws(() => outputFor(b, TODAY, 310, previous), /确认覆盖/);
  const c = outputFor(b, TODAY, 310, 395);
  assert.equal(c.slots[0].completed, 630);
  assert.equal(b.slots[0].completed, 715);
  assert.equal(c.slots[0].actualByDate?.["2026-12-31"], 320);
  const zero = outputFor(c, TODAY, 0, 310);
  assert.equal(zero.slots[0].completed, 320);
  assert.equal(productionDays(zero.slots[0], TODAY)[0].basis, "实际生产");
  assert.throws(() => outputFor(zero, TODAY, 150), /确认覆盖/);
  assert.equal(outputFor(zero, TODAY, 150, 0).slots[0].completed, 470);
  assert.throws(() => act(c, { action: "progress", date: "2026-12-31", completed: 700 }), /逐日/);
  const d = outputFor(outputFor(c, TODAY, 320, 310), "2026-12-31", 310, 320);
  assert.equal(changesBetween(c, d).length, 1);
});
test("日报校验实际上线日、未来日期、超量、伪造累计，允许补报计划起点前的实际工作日", () => {
  const old = { ...dailyPlan, slots: [{ ...dailyPlan.slots[0], start: "2026-12-16", actualStart: "2026-12-16" }] };
  assert.equal(outputFor(old, "2026-12-16", 60).slots[0].completed, 60);
  assert.throws(() => outputFor(old, "2026-12-15", 60));
  assert.throws(() => outputFor(old, "2026-12-19", 50, 10));
  assert.throws(() => outputFor(dailyPlan, "2027-01-01", 100, undefined, "2026-12-31"), /未来/);
  for (const q of [0.1, -5, 2001, Infinity, NaN]) assert.throws(() => outputFor(dailyPlan, TODAY, q));
  assert.throws(() => outputFor(outputFor(dailyPlan, TODAY, 1500), "2026-12-31", 501));
  assert.throws(() => act(dailyPlan, { action: "progress", date: TODAY, completed: 50, output: 80 }), /重新核对/);
});
test("日产按生效日分段，不改早期预计和任何已报产量；更早补报不丢失改产记录", () => {
  const a = outputFor(dailyPlan, "2027-01-01", 120);
  const p = act(a, { action: "forecast", date: "2026-12-31", daily: 300, completed: 120 });
  const s = p.slots[0];
  assert.deepEqual(
    productionDays(s, "2027-01-04").map((x) => x.quantity),
    [200, 300, 120, 300, 0, 300],
  );
  assert.equal(dailyRate(s, TODAY), 400);
  assert.equal(dailyRate(s, "2027-01-01"), 300);
  const b = outputFor(p, TODAY, 150);
  assert.deepEqual(
    productionDays(b.slots[0], "2027-01-02").map((x) => x.quantity),
    [150, 300, 120, 300],
  );
  assert.equal(onlineProgress(b.slots[0], "2027-01-02").quantity, 570);
  const c = act(b, { action: "forecast", date: "2027-01-02", daily: 250, completed: 270 });
  assert.deepEqual(
    productionDays(c.slots[0], "2027-01-02").map((x) => x.quantity),
    [150, 300, 120, 250],
  );
});
test("旧累计不摊到某一天或重复记入，暂停保留日报，按实盘释放余量", () => {
  const a = act(dailyPlan, { action: "progress", date: TODAY, completed: 280 });
  assert.throws(() => outputFor(a, TODAY, 150), /旧版累计/);
  const b = outputFor(a, "2026-12-31", 320);
  assert.equal(b.slots[0].completed, 600);
  assert.equal(onlineProgress(b.slots[0], "2027-01-02").quantity, 1000);
  const s = applyFeedback(
    b,
    seeds,
    {
      id: 1,
      action: "pause",
      completed: 650,
      date: "2027-01-01",
      reason: "换款",
      registered: 1000,
      differenceReason: "核对实盘",
    },
    "2027-01-01",
  ).slots[0];
  assert.equal(s.original! - s.completed, 1350);
  assert.deepEqual(
    productionDays(s, "2027-01-05").map((x) => x.quantity),
    [320, 400],
  );
  assert.equal(onlineProgress(s, "2027-01-05").quantity, 650);
});

import { registeredTotal } from "../../features/production-scheduling/line-board-display.ts";
test("截至所选日含今天预计，实盘另计差额，日报金额不被反写", () => {
  const a = outputFor(dailyPlan, TODAY, 350);
  const date = "2026-12-31";
  assert.deepEqual(registeredTotal(a.slots[0], date, date), { through: date, registered: 750, estimated: 400, reported: 350 });
  assert.equal(onlineProgress(a.slots[0], date).quantity, 350);
  const stop: Feedback = { id: 1, action: "pause", date, completed: 700, registered: 750, reason: "插单" };
  assert.throws(() => applyFeedback(a, seeds, stop, date), /差异原因/);
  assert.throws(() => applyFeedback(a, seeds, { ...stop, registered: 800, differenceReason: "差异" }, date), /合计已变化/);
  const p = applyFeedback(a, seeds, { ...stop, differenceReason: "盘点" }, date),
    s = p.slots[0];
  assert.deepEqual(s.settlement, {
    through: date,
    registered: 750,
    estimated: 400,
    reported: 350,
    difference: -50,
    reason: "盘点",
  });
  assert.deepEqual(
    productionDays(s, "2027-01-06").map((d) => d.quantity),
    [350, 400],
  );
  assert.equal(s.completed, 700);
  assert.equal(s.original! - s.q, 1300);
  assert.match(changesBetween(a, p)[0].reason, /盘点差异原因/);
});
test("已报 1600 件盘点 1550 件，按实盘返排 450，保留两天原始日报及原因", () => {
  const date = "2026-12-31";
  const a = outputFor(outputFor(dailyPlan, TODAY, 800), date, 800);
  const pause: Feedback = { id: 1, action: "pause", completed: 1550, registered: 1600, reason: "临时插单", date };
  assert.throws(() => applyFeedback(a, seeds, pause, date), /差异原因/);
  const rows = [{ ...seeds[0], q: 2000 }];
  const p = applyFeedback(a, rows, { ...pause, differenceReason: "复检剔除 50 件" }, date);
  checkPlan(p, rows);
  assert.equal(p.slots[0].settlement?.difference, -50);
  assert.deepEqual(
    productionDays(p.slots[0], date).map((d) => d.quantity),
    [800, 800],
  );
  assert.equal(pendingQty(p, rows[0]), 450);
  assert.equal(onlineProgress(p.slots[0], date).quantity, 1550);
  const finish: Feedback = { id: 1, action: "finish", date, registered: 1600, completed: 2000 };
  assert.throws(() => applyFeedback(a, rows, finish, date), /差异原因/);
  const done = applyFeedback(a, rows, { ...finish, differenceReason: "补点" }, date).slots[0];
  assert.equal(done.settlement?.difference, 400);
  assert.equal(done.state, "done");
});
test("周日及额外假期先确认加班，原有实产再次改动仍需确认覆盖", () => {
  const date = "2027-01-03";
  const overtime: Feedback = { id: 1, action: "progress", date, output: 100, completed: 100 };
  assert.throws(() => applyFeedback(dailyPlan, seeds, overtime, date), /确认加班/);
  const p = applyFeedback(dailyPlan, seeds, { ...overtime, overtime: true }, date);
  assert.equal(productionDays(p.slots[0], date).at(-1)?.basis, "实际生产");
  assert.equal(p.slots[0].completed, 100);
  assert.throws(() => applyFeedback(p, seeds, { ...overtime, overtime: true }, date), /确认覆盖/);
  assert.equal(outputFor(p, date, 170, 100).slots[0].completed, 170);
  const dayOff = { ...overtime, date: TODAY, output: 0, completed: 0, holiday: true };
  const paused = applyFeedback(dailyPlan, seeds, dayOff, date);
  assert.deepEqual(productionDays(paused.slots[0], TODAY), [{ date: TODAY, quantity: 0, basis: "假期" }]);
  assert.throws(() => outputFor(paused, TODAY, 150), /确认加班/);
  const extra = applyFeedback(paused, seeds, { ...overtime, date: TODAY, overtime: true }, date);
  assert.deepEqual(productionDays(extra.slots[0], TODAY), [{ date: TODAY, quantity: 100, basis: "实际生产" }]);
  assert.throws(() => applyFeedback(extra, seeds, dayOff, date));
});

import { awaitingFinish } from "../../features/production-scheduling/line-board-display.ts";
import { applyEdit } from "../../features/production-scheduling/line-plan.ts";
test("首班半产向上取整、末班只算余量，估满保持在线等待确认", () => {
  const s = { ...dailyPlan.slots[0], q: 901, daily: 401, end: "2027-01-01" };
  assert.deepEqual(
    productionDays(s, "2027-01-02").map((x) => x.quantity),
    [201, 401, 299],
  );
  assert.equal(awaitingFinish(s, "2027-01-01"), false);
  assert.equal(awaitingFinish(s, "2027-01-02"), true);
  assert.equal(s.state, "online");
  assert.equal(s.completed, 0);
  assert.equal(awaitingFinish({ ...s, state: "done", completed: 901 }, "2027-01-02"), false);
  assert.equal(productionDays({ ...s, q: 150 }, TODAY)[0].quantity, 150);
  assert.deepEqual(
    productionDays({ ...s, holidays: [TODAY] }, "2027-01-01").map((x) => x.quantity),
    [0, 201, 401],
  );
  const zero = outputFor(dailyPlan, TODAY, 0).slots[0];
  assert.deepEqual(
    productionDays(zero, "2026-12-31").map((x) => x.quantity),
    [0, 400],
  );
});
const shortRows = [{ ...seeds[0], q: 2000 }];
const shortInput: Feedback = {
  id: 1,
  action: "finish",
  date: "2026-12-31",
  completed: 1900,
  registered: 600,
  differenceReason: "盘点补记",
  shortClose: { reason: "约定少出", confirmedBy: "跟单甲" },
};
const closeWith = (input: Partial<Feedback> = {}) =>
  applyFeedback(dailyPlan, shortRows, { ...shortInput, ...input }, shortInput.date);
test("同一段实盘 1900，短装 100 不返排，暂停则返排 100，两者都保留盘点差异", () => {
  const done = closeWith(),
    pause = closeWith({ action: "pause", reason: "插单", shortClose: undefined });
  for (const p of [done, pause]) {
    checkPlan(p, shortRows);
    const s = p.slots[0];
    assert.equal(s.original, 2000);
    assert.equal(s.completed, 1900);
    assert.equal(s.q, 1900);
    assert.equal(s.settlement?.difference, 1300);
  }
  assert.equal(done.slots[0].state, "done");
  assert.deepEqual(done.slots[0].shortClose, { quantity: 100, reason: "约定少出", confirmedBy: "跟单甲" });
  assert.equal(pendingQty(done, shortRows[0]), 0);
  assert.equal(pendingQty(pause, shortRows[0]), 100);
  assert.match(changesBetween(dailyPlan, done)[0].reason, /短装 100 件.*跟单甲.*约定少出.*盘点补记/);
  assert.throws(() => applyFeedback(done, shortRows, shortInput, shortInput.date), /已归档/);
  assert.throws(() => applyEdit(done, shortRows, { kind: "return", id: 1 }));
});
test("短装仅限本段，另一组已排和其余未排均不受影响", () => {
  const rows = [{ ...seeds[0], q: 3000 }];
  const other = { ...first, id: 2, group: 2, q: 600 };
  const plan = { ...dailyPlan, slots: [...dailyPlan.slots, other] };
  const done = applyFeedback(plan, rows, shortInput, shortInput.date);
  checkPlan(done, rows);
  assert.deepEqual(done.slots[1], other);
  assert.equal(pendingQty(done, rows[0]), 400);
  assert.equal(pendingQty(done, rows[0], 2), 1000);
  const reopened = applyEdit(done, rows, { kind: "return", id: 2 });
  assert.equal(pendingQty(reopened, rows[0]), 1000);
});
test("拒绝空跟单、无原因、未对账、零件或足量短装和伪造余量", () => {
  const info = shortInput.shortClose!;
  assert.throws(() => closeWith({ shortClose: { ...info, confirmedBy: " " } }), /跟单/);
  assert.throws(() => closeWith({ shortClose: { ...info, reason: " " } }), /短装原因/);
  for (const v of [
    { completed: 0 },
    { completed: 2000 },
    { action: "pause" as const, reason: "临时插单" },
    { registered: undefined },
    { registered: 599 },

  ])
    assert.throws(() => closeWith(v));
  const done = closeWith();
  done.slots[0].shortClose!.quantity = 50;
  assert.throws(() => checkPlan(done, shortRows), /短装/);
});

test("按柬埔寨生产日拦截提前报工、上下线、暂停与未来生效的日产", () => {
  const date = "2027-01-01",
    today = "2026-12-31";
  for (const action of ["start", "progress", "pause", "finish", "forecast"] as const) {
    assert.throws(
      () => applyFeedback(action === "start" ? source : dailyPlan, seeds, { id: 1, date, action, completed: 0 }, today),
      /不能提前/,
    );
  }
});
test("日报保留已确定的计划下线日，显式采用才按推算重新衔接", () => {
  const date = "2026-12-31";
  const plan = applyFeedback(
    dailyPlan,
    seeds,
    { id: 1, date, completed: 0, action: "forecast", daily: 400, end: "2027-01-07" },
    date,
  );
  const newer = outputFor(plan, date, 400, undefined, date);
  const line = newer.slots[0];
  assert.equal(line.end, "2027-01-07");
  assert.ok(line.manualEnd);
  assert.equal(line.forecastEnd, "2027-01-05");
  const adopted = applyFeedback(
    plan,
    seeds,
    { id: 1, date, completed: 400, output: 400, action: "progress", adopt: true },
    date,
  );
  assert.equal(adopted.slots[0].end, line.forecastEnd);
  assert.equal(adopted.slots[0].manualEnd, undefined);
});

test("排入 1000 实产 980：下线留痕，暂停释放 20，其他段不受影响", () => {
  const slot = { ...dailyPlan.slots[0], q: 1000, completed: 980, actualByDate: {"2026-12-30": 980} };
  const p = { ...dailyPlan, slots:[slot] };
  const rows = [{...shortRows[0],q:1000}];
  const input = {id:slot.id, date:"2026-12-30", completed:980,registered:980};
  const finish = applyFeedback(p,rows,{...input,action:"finish"},input.date);
  const paused = applyFeedback(p,rows,{...input,action:"pause",reason:"插单",details:"剩余20件"},input.date);
  checkPlan(finish,rows);
  checkPlan(paused,rows);
  assert.equal(pendingQty(finish,rows[0]),0);
  assert.equal(pendingQty(paused,rows[0]),20);
  const ended=finish.slots[0];
  assert.equal(ended.completed,980);
  assert.equal(ended.original,1000);
  assert.equal(ended.endDifference,20);
  assert.equal(ended.shortClose,undefined);
  assert.equal(ended.settlement?.difference,0);
  assert.match(changesBetween(p,finish)[0].reason,/结束差额 20 件/);
  ended.endDifference=1;
  assert.throws(()=>checkPlan(finish,rows),/结束差额/);
});
