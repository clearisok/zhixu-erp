import assert from "node:assert/strict";
import { test, mock } from "node:test";
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T03:00:00Z") });
import { continuity } from "../../features/production-scheduling/line-continuity.ts";
import { demand, materialCheck, workday } from "../../features/production-scheduling/planning-stock.ts";
import { propose, type PlanningRow } from "../../features/production-scheduling/planning-engine.ts";

const start = "2026-12-30";
const step = (date: string, qty: number) => ({ date, qty });

test("累计量按日生效，最终足量不能补回较早的断料", () => {
  const steps = [step("2027-01-03", 500), step("2027-01-02", 290), step("2027-01-02", 270)];
  const original = structuredClone(steps);
  assert.deepEqual(continuity(start, 100, 500, 250, steps), {
    need: 250,
    atStart: 250,
    deadline: "2027-01-02",
    gap: "2027-01-02",
    short: 60,
    covered: 500,
    finish: "2027-01-05",
  });
  assert.deepEqual(steps, original);
  assert.equal(continuity(start, 100, 500, 250, [...steps, step("2027-01-02", 350)]).gap, "");
});

test("仅现料的缺口日与预计到料后的缺口日分开，临界当天可用", () => {
  const progress = continuity(start, 100, 500, 0, [
    step("2026-12-29", 110),
    step(start, 250),
    step("2027-01-02", 350),
    step("2027-01-04", 420),
  ]);
  assert.deepEqual(progress, {
    need: 250,
    atStart: 250,
    deadline: start,
    gap: "2027-01-04",
    short: 30,
    covered: 420,
    finish: "2027-01-05",
  });
  assert.equal(continuity(start, 100, 500, 450, []).short, 50);
  assert.equal(continuity(start, 100, 500, 450, [step("2027-01-05", 500)]).gap, "");
});

test("交接前须核对三日备料，即使续料按天无缺口", () => {
  const trial = continuity(start, 100, 500, 50, [step("2026-12-31", 500)]);
  assert.equal(trial.need, 250);
  assert.equal(trial.atStart, 50);
  assert.equal(trial.deadline, "2026-12-31");
  assert.equal(trial.gap, "");
  assert.equal(trial.short, 0);
});

test("周日交接顺移至周一，到货按周一开工前汇总", () => {
  const trial = continuity("2027-01-03", 100, 500, 50, [
    step("2027-01-03", 200),
    step("2027-01-04", 250),
    step("2027-01-05", 300),
  ]);
  assert.deepEqual(trial, {
    need: 250,
    atStart: 250,
    deadline: "2027-01-05",
    gap: "2027-01-07",
    short: 50,
    covered: 300,
    finish: "2027-01-09",
  });
  assert.equal(continuity("2028-02-28", 100, 100, 50, []).finish, "2028-02-29");
});

test("未知不作零算，未排日保留需求和可靠的累计量", () => {
  assert.deepEqual(continuity("", 100, 500, 150, [step("2027-01-09", 400)]), {
    need: 250,
    atStart: null,
    deadline: "",
    gap: "",
    short: 0,
    covered: 400,
    finish: "",
  });
  assert.deepEqual(continuity(start, 100, 500, null, []), {
    need: 250,
    atStart: null,
    deadline: "",
    gap: "",
    short: 0,
    covered: null,
    finish: "2027-01-05",
  });
  const unknown = continuity(start, 100, 500, null, [step("2027-01-03", 300)]);
  assert.equal(unknown.covered, 300);
  assert.equal(unknown.atStart, null);
  assert.equal(unknown.gap, "");
  const knownAtHandoff = continuity(start, 100, 500, null, [step(start, 300)]);
  assert.equal(knownAtHandoff.atStart, 300);
  assert.equal(knownAtHandoff.deadline, "");
  assert.equal(knownAtHandoff.gap, "2027-01-02");
  assert.equal(continuity(start, 100, 500, 0, []).short, 50);
});

test("非法日期和数量不会贡献现料、生成错误日期或触发超长推算", () => {
  const invalid = [step("2027-02-29", 100), step(start, -30), step(start, 30.5), step(start, Infinity)];
  assert.equal(continuity(start, 100, 500, -1, invalid).covered, null);
  assert.equal(continuity("2027-02-29", 100, 500, 250, invalid).atStart, null);
  for (const bad of [-1, 0, 0.4, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    for (const result of [continuity(start, bad, 500, 100, []), continuity(start, 100, bad, 100, [])]) {
      assert.equal(result.need, 0);
      assert.equal(result.finish, "");
      assert.equal(result.gap, "");
    }
  }
  const extreme = continuity(start, 1, Number.MAX_SAFE_INTEGER, 0, []);
  assert.equal(extreme.finish, "");
  assert.equal(extreme.deadline, start);
  assert.equal(extreme.short, 1);
  assert.equal(continuity("9999-12-31", 100, 500, 250, []).finish, "");
});

test("半日产、非整日产和奇数日产的下线日与排单引擎一致", () => {
  for (const daily of [1, 3, 99, 100, 701]) {
    for (const q of [1, Math.max(1, Math.floor(daily / 2)), Math.floor(daily / 2) + 1, daily, daily + 1, daily * 3]) {
      const row: PlanningRow = { j: 1, gid: "", seq: 0, locked: false, start: "", end: "", q, p: daily, n: "" };
      const proposed = propose([row], { j: 1, gid: "g", before: null, earliest: start, daily });
      assert.equal(proposed.error, "");
      const result = continuity(start, daily, q, q, []);
      assert.equal(result.finish, proposed.changes[0].end);
      assert.equal(result.need, demand(q, daily, 3));
      assert.equal(result.gap, "");
      assert.equal(result.deadline, "");
    }
  }
});

test("不同交接日、首批量和到料批次，与逐工作日独立检查一致", () => {
  for (const date of [start, "2027-01-02", "2027-01-03", "2028-02-28"]) {
    for (const daily of [1, 3, 97, 100]) {
      for (const q of [1, daily, daily * 3 + 1, daily * 8]) {
        for (const now of [0, Math.ceil(daily / 2), daily, Math.min(q, Math.ceil(daily * 2.5)), q]) {
          for (const offset of [0, 1, 3, 5]) {
            const steps = [step(workday(date, offset), Math.min(q, 3 * daily)), step(workday(date, offset + 2), q)];
            const result = continuity(date, daily, q, now, steps);
            const initial = materialCheck(q, daily, date, { qty: String(now), next: "" });
            assert.equal(result.deadline, initial.deadline);
            let gap = "",
              short = 0;
            for (let i = 0; i <= Math.ceil(q / daily); i++) {
              const day = workday(date, i);
              const available = Math.max(now, ...steps.filter((a) => a.date <= day).map((a) => a.qty));
              const required = demand(q, daily, i + 1);
              if (required > available) {
                gap = day;
                short = required - available;
                break;
              }
            }
            assert.deepEqual([result.gap, result.short], [gap, short]);
          }
        }
      }
    }
  }
});
