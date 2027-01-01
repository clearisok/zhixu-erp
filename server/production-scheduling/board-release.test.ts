import assert from "node:assert/strict";
import { test, mock } from "node:test";
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T03:00:00Z") });
const TODAY = "2026-12-30";
import { defaultPlace } from "../../features/production-scheduling/line-next.ts";
import { links, applyLink, returnRisk } from "../../features/production-scheduling/line-link.ts";
import {
  groupDirty,
  unallocated,
  conflict,
  applyEdit,
  booking,
  checkPlan,
  latestPause,
  pendingQty,
  type Place,
} from "../../features/production-scheduling/line-plan.ts";
import { applyFeedback } from "../../features/production-scheduling/line-feedback.ts";
import { type PauseRule, type Line, type Plan, type Seed } from "../../features/production-scheduling/line-types.ts";

const rows = Array.from({ length: 16 }, (_, i) => ({
  j: i + 1,
  groupNo: i + 1,
  home: "group" + (i + 1),
  d: "款" + (i + 1),
  q: 6000,
  p: 800,
  n: "2027-02-15",
  color: "藏蓝",
  stock: { qty: "", next: "" },
  start: "",
  end: "",
  gid: "",
  seq: 0,
  locked: false,
  oid: "order" + (i + 1),
  aid: null,
  c: "",
  version: 1,
  days: 8,
  daily: null,
})) satisfies Seed[];
const seed = rows[15],
  release = "2027-01-20";
function online(id: number, group: number, q: number): Line {
  return { id, order: 16, group, q, daily: 800, start: TODAY, end: release, completed: 0, state: "online", actualStart: TODAY };
}
const plan = (...slots: Line[]): Plan => ({
  groups: rows.map((r) => ({ ...r, name: String(r.groupNo) })),
  slots,
  next: 100,
  urgent: [],
  stocks: {},
});
const pause = (p: Plan, id: number, completed: number, date = release) =>
  applyFeedback(p, rows, { id, completed, action: "pause", date, reason: "插单" }, date);
const place = (q: number, group = 1, id = 0): Place => ({
  kind: "place",
  id,
  order: 16,
  group,
  q,
  daily: 500,
  before: null,
  earliest: TODAY,
  capacity: true,
  wait: false,
  details: "",
});
const edit = (p: Plan, q: number, group = 1, id = 0) => applyEdit(p, rows, place(q, group, id));
const slot = (p: Plan, id: number) => p.slots.find((s) => s.id === id)!;
const start = (p: Plan, id: number, date: string) => applyFeedback(p, rows, { id, action: "start", completed: 0, date }, date);
const initial = pause(plan(online(16, 16, 6000)), 16, 5000);

test("余量跨组推荐、手动插单、发布与实际上线受同一暂停日限制", () => {
  const choice = place(400);
  const trial = booking(initial, rows, choice, true);
  assert.equal(trial.releaseDate, release);
  assert.equal(trial.intent.earliest, release);
  assert.ok(trial.ranking.all.length && trial.ranking.all.every((item) => item.start >= release));
  const split = edit(edit(initial, 400), 600, 2);
  checkPlan(split, rows, true);
  assert.equal(pendingQty(split, seed), 0);
  assert.equal(slot(split, 100).start, release);
  assert.equal(slot(split, 101).releaseDate, release);
  assert.throws(() => start(split, 100, "2027-01-19"), /返排余量/);
  assert.equal(slot(start(split, 100, release), 100).actualStart, release);
  const invalid = structuredClone(split);
  slot(invalid, 101).start = "2027-01-19";
  assert.throws(() => checkPlan(invalid, rows, true), /暂停记录/);
  assert.throws(() => edit(split, 1), /可排数量/);
});

test("移动、紧接顺排和退回后重排不会提前释放余量", () => {
  let p = applyEdit(initial, rows, { ...place(1000), earliest: "2027-01-25" });
  assert.equal(slot(p, 100).start, "2027-01-25");
  p = edit(p, 1000, 2, 100);
  assert.equal(slot(p, 100).start, release);
  p = applyEdit(p, rows, { kind: "reflow", group: 2, advance: true });
  assert.equal(slot(p, 100).start, release);
  p = applyEdit(p, rows, { kind: "return", id: 100 });
  assert.equal(pendingQty(p, seed), 1000);
  assert.equal(slot(edit(p, 1000, 3), 101).start, release);
});

test("原有并行排段可照常开工，只有增加的数量受新退回量限制", () => {
  const old: Line = {
    id: 1,
    group: 1,
    order: 16,
    q: 2000,
    completed: 0,
    state: "planned",
    daily: 500,
    start: TODAY,
    end: "2027-01-05",
  };
  const paused = pause(plan(online(16, 16, 4000), old), 16, 3500);
  assert.equal(slot(start(paused, 1, TODAY), 1).actualStart, TODAY);
  assert.equal(slot(edit(paused, 2000, 2, 1), 1).start, TODAY);
  const larger = edit(paused, 2200, 2, 1);
  assert.deepEqual(slot(larger, 1).releases, [{ id: 16, q: 200 }]);
  assert.equal(slot(larger, 1).start, release);
  const smaller = edit(larger, 2000, 2, 1);
  assert.equal(slot(smaller, 1).releaseDate, undefined);
  assert.equal(slot(smaller, 1).start, TODAY);
  const split = edit(larger, 300, 3);
  assert.equal(pendingQty(split, seed), 0);
  assert.equal(slot(split, 100).start, release);
});

test("多次暂停按实际日期、同日按登记先后，不按组别排序", () => {
  const two = plan(online(10, 1, 3000), online(11, 16, 3000));
  const early = "2027-01-05";
  const p = pause(pause(two, 11, 2600, early), 10, 2400);
  assert.equal(latestPause(p, 16)?.id, 10);
  assert.equal(latestPause(p, 1), undefined);
  const tied = pause(pause(two, 11, 2600), 10, 2400);
  assert.equal(latestPause(tied, 16)?.id, 10);
  const split = edit(edit(p, 600, 2), 400, 3);
  assert.equal(slot(split, 100).start, release);
  assert.equal(slot(split, 101).start, early);
  assert.equal(pendingQty(split, seed), 0);
  const first = edit(pause(two, 11, 2600, early), 400, 3);
  const newer = pause(first, 10, 2400);
  assert.equal(slot(edit(newer, 400, 3, 100), 100).start, early);
  assert.equal(slot(start(newer, 100, early), 100).actualStart, early);
});

test("返排后再次暂停只释放未生产的部分，零产暂停也不重复占量", () => {
  const second = "2027-01-21";
  const a = start(edit(initial, 1000), 100, release);
  const b = pause(a, 100, 400, second);
  const c = edit(b, 600, 2);
  assert.deepEqual(slot(c, 101).releases, [{ id: 100, q: 600 }]);
  assert.equal(slot(c, 101).start, second);
  const d = pause(start(c, 101, second), 101, 0, "2027-01-22");
  assert.equal(pendingQty(d, seed), 600);
  const e = edit(d, 600, 3);
  assert.equal(slot(e, 102).start, "2027-01-22");
  assert.equal(pendingQty(e, seed), 0);
  checkPlan(e, rows, true);
  const invalid = structuredClone(e);
  slot(invalid, 102).releases = [{ id: 100, q: 600 }];
  slot(invalid, 102).releaseDate = second;
  assert.throws(() => checkPlan(invalid, rows), /分配/);
});

const pausedWith = (pauseRule: PauseRule, more: Line[] = []) =>
  applyFeedback(
    plan(online(16, 16, 6000), ...more),
    rows,
    { id: 16, completed: 5000, action: "pause", date: release, reason: "暂停", pauseRule },
    release,
  );
test("品质、缺料和未安排急单冻结，明确放行后才推荐，部分返排不重复计算", () => {
  for (const kind of ["quality", "supply", "rush"] as const) {
    const p = pausedWith({ kind });
    assert.equal(booking(p, rows, place(1000), true).ranking.all.length, 0);
    assert.throws(() => edit(p, 1000), /待/);
    const cleared = applyEdit(p, rows, { kind: "clearHold", id: 16, day: release });
    const taken = edit(cleared, 400);
    assert.equal(unallocated(taken, slot(taken, 16)), 600);
    assert.match(returnRisk(taken, rows, slot(taken, 16)), /下线/);
    const full = edit(taken, 600, 2);
    assert.equal(returnRisk(full, rows, slot(full, 16)), "");
    checkPlan(full, rows, true);
  }
});
test("转组排除原组，指定到料日后推荐、手排、实际上线使用相同限制", () => {
  const p = pausedWith({ kind: "transfer" });
  const options = booking(p, rows, place(1000), true).ranking.all;
  assert.ok(options.length && options.every((l) => l.no !== 16));
  assert.throws(() => edit(p, 1000, 16), /其他组|生产组/);
  const supply = pausedWith({ kind: "supply", resume: "2027-01-22" });
  const saved = edit(supply, 1000);
  assert.ok(slot(saved, 100).start >= "2027-01-22");
  assert.throws(() => start(saved, 100, release), /最早/);
});
const rush: Line = {
  id: 15,
  group: 16,
  order: 15,
  q: 6000,
  daily: 800,
  state: "planned",
  completed: 0,
  start: release,
  end: "2027-01-29",
};
test("急单优先，已排余量遇急单延期保留实绩，发布前必须衔接", () => {
  const p = pausedWith({ kind: "rush", rushId: 15 }, [rush]);
  assert.throws(() => applyEdit(p, rows, { ...place(1000, 16), before: 15 }), /急单/);
  const booked = edit(p, 1000, 16);
  assert.ok(slot(booked, 100).start >= rush.end);
  const live = start(booked, 15, release);
  const delay = applyFeedback(
    live,
    rows,
    { id: 15, action: "forecast", completed: 0, date: release, end: "2027-02-05" },
    release,
  );
  checkPlan(delay, rows);
  assert.ok(conflict(delay, 16));
  assert.throws(() => checkPlan(delay, rows, true), /暂停余量|冲突/);
  const view = links(delay, rows, 16, true, release);
  assert.ok(view.best.effects.length);
  assert.throws(() => applyLink(delay, rows, 16, { policy: "smart", signature: "old" }, release), /预览/);
  const after = applyLink(delay, rows, 16, { policy: "smart", signature: view.best.signature }, release);
  checkPlan(after, rows, true);
  assert.ok(slot(after, 100).start >= "2027-02-05");
});
test("上线校验只看本组排单，其他组草稿和加急标志不拦截", () => {
  const p = plan(rush),
    draft = edit(p, 1000, 1);
  assert.equal(groupDirty(p, draft, 1), true);
  assert.equal(groupDirty(p, draft, 16), false);
  assert.equal(groupDirty(p, { ...draft, urgent: [15] }, 16), false);
  assert.ok(groupDirty(p, { ...draft, slots: [{ ...rush, daily: 600 }] }, 16));
});

test("已指定急单只占本组，跨组推荐、手排、发布和实际上线无需等急单结束", () => {
  const p = pausedWith({ kind: "rush", rushId: 15 }, [rush]);
  const opts = defaultPlace(p, seed, 16);
  assert.equal(opts.earliest, release);
  const { ranking } = booking(p, rows, opts, true);
  assert.equal(new Set(ranking.all.map((a) => a.no)).size, 16);
  assert.ok(ranking.all.filter((a) => a.no !== 16).every((a) => a.start === release));
  assert.ok(ranking.all.filter((a) => a.no === 16).every((a) => a.start >= rush.end && a.before !== rush.id));
  const x = edit(p, 1000, 14);
  checkPlan(x, rows, true);
  assert.equal(slot(x, 100).start, release);
  assert.equal(slot(x, 15).start, release);
  assert.equal(slot(x, 15).end, rush.end);
  assert.equal(pendingQty(x, seed), 0);
  assert.equal(slot(start(x, 100, release), 100).state, "online");
  const both = start(start(x, 15, release), 100, release);
  checkPlan(both, rows, true);
  assert.equal(slot(both, 15).state, "online");
});
test("跨组仍遵守暂停恢复日；急单延期只引起同组冲突", () => {
  const p = pausedWith({ kind: "rush", rushId: 15, resume: "2027-01-22" }, [rush]);
  const x = edit(edit(p, 400, 14), 600, 16);
  assert.equal(slot(x, 100).start, "2027-01-22");
  assert.throws(() => start(x, 100, release), /放行/);
  const live = start(x, 15, release);
  const delay = applyFeedback(
    live,
    rows,
    { id: 15, action: "forecast", date: release, completed: 0, end: "2027-02-04" },
    release,
  );
  assert.equal(conflict(delay, 14), false);
  assert.equal(conflict(delay, 16), true);
  assert.equal(slot(start(delay, 100, "2027-01-22"), 100).state, "online");
});
test("急单未排仍冻结，指定后余量卡片与跨组推荐一致", () => {
  const p = pausedWith({ kind: "rush", rushId: 15 }, [rush]);
  const tight = rows.map((r) => (r === seed ? { ...r, n: "2027-01-23" } : r));
  const best = booking(p, tight, defaultPlace(p, tight[15], 16), true).preferred!;
  assert.ok(best.no !== 16 && best.late === 0);
  const risk = returnRisk(p, tight, slot(p, 16));
  assert.equal(risk, "跨组试算 " + best.end.slice(5).replace("-", "/") + " 下线 · 可按期");
  const held = pausedWith({ kind: "rush" });
  assert.equal(returnRisk(held, rows, slot(held, 16)), "待急单安排");
});
