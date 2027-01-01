import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { workload } from "./benchmark.ts";
import { calculate, type Result } from "./engine.ts";
import { createPlanner } from "./incremental.ts";
import { plus, policies, type Input } from "./model.ts";
import { sample } from "./sample.ts";

function check(plan: (input: Input) => Result, input: Input) {
  const expected = calculate(input);
  const actual = plan(input);
  assert.deepEqual({ ...actual, time: expected.time }, expected);
  assert.deepEqual(Object.keys(actual.stocks), Object.keys(expected.stocks));
}

test("隔离计算结果，重复调用刷新时间，不能因编辑上一份返回值污染下一个用户", async () => {
  const p = sample(),
    plan = createPlanner(),
    other = createPlanner();
  const before = structuredClone(p);
  const a = plan(p);
  const old = a.time;
  a.rows[0].flows[0].before = 999999;
  a.warnings.length = 0;
  a.advice.reverse();
  a.summary[0].limit.push("污染");
  a.stocks.F01.opening = -1;
  await sleep(3);
  assert.ok(Date.parse(plan(p).time) > Date.parse(old));
  check(plan, p);
  check(other, p);
  assert.deepEqual(p, before);
});

test("跨分量同日排序、预警顺序及所有分配口径与全算逐字段一致", () => {
  const p = sample(),
    plan = createPlanner();
  for (const policy of policies) {
    p.policy = policy;
    for (const basis of ["expected", "confirmed", "simulation"] as const) {
      p.basis = basis;
      check(plan, p);
      p.segments.reverse();
      p.orders.reverse();
      p.usage.reverse();
      p.materials.reverse();
      p.events.reverse();
      check(plan, p);
    }
  }
});

test("同一对象就地变更：跨合同授权、排单队列、共享物料和更早的历史流水", () => {
  const p = sample(),
    plan = createPlanner();
  const shared = p.materials.find((m) => m.id === "L04")!;
  const access = [...shared.contracts];
  check(plan, p);
  shared.contracts.splice(1);
  check(plan, p);
  shared.contracts = access;
  p.events.find((e) => e.material === shared.id && e.kind === "opening")!.qty =
    100;
  check(plan, p);
  p.segments[0].group = p.segments[1].group;
  p.groups[1].off.push(plus(p.today, 1));
  check(plan, p);
  p.segments[0].locked = true;
  p.segments[0].start = plus(p.today, 4);
  check(plan, p);
  p.usage[0].prep = undefined;
  p.materials[0].name = "吊牌";
  check(plan, p);
  p.materials[0].name = "拉链";
  p.updated = plus(p.today, 1);
  p.version += "-new";
  check(plan, p);
  p.shipping.modes[0].days = 1;
  p.shipping.extraDays = 3;
  check(plan, p);
  p.materials[0].review = "新版本待复核";
  p.usage[2].gross = undefined;
  check(plan, p);
  p.usage.push({ ...p.usage[0], order: p.orders[1].id });
  p.materials[0].contracts.push(p.orders[1].contract);
  check(plan, p);
  check(plan, sample());
});

test("孤立和重复数据不能借用历史结果：含跨池重复流水、缺排单、错误日期、无效数量", () => {
  const plan = createPlanner();
  const mutations: Array<(p: Input) => void> = [
    (p) => {
      p.events[0].id = p.events[3].id;
    },
    (p) => {
      p.events[0].ref = p.events[3].id;
    },
    (p) => {
      p.events[0].material = "不存在";
    },
    (p) => {
      p.materials.push({ ...p.materials[0], id: "孤立物料" });
    },
    (p) => {
      p.usage[0].material = "孤立";
    },
    (p) => {
      p.usage[0].order = "未知";
    },
    (p) => {
      p.segments[0].group = "缺组";
    },
    (p) => {
      p.segments[0].id = p.segments[1].id;
    },
    (p) => {
      p.groups[0].id = p.groups[1].id;
    },
    (p) => {
      p.segments.shift();
    },
    (p) => {
      p.orders[0].due = "2026-02-29";
    },
    (p) => {
      p.orders[0].total = 0;
    },
    (p) => {
      p.events[0].qty = NaN;
    },
    (p) => {
      p.usage[0].gross = Infinity;
    },
  ];
  for (const change of mutations) {
    const p = sample();
    check(plan, p);
    change(p);
    check(plan, p);
  }
  for (const key of ["orders", "materials"] as const) {
    const p = sample();
    p[key][0].id = p[key][1].id;
    assert.throws(() => plan(p), /身份重复/);
  }
  check(plan, sample());
});

// 100 orders, 800 usage lines and 420 materials fit the preview's limits.
// Five independent queues of two lanes each; each sharing inventory within
// twenty orders. The connected case intentionally crosses queue boundaries.
function fixture(connected: boolean) {
  const p = workload(100, 30);
  p.usage = p.usage.filter((_, i) => i % 20 < 8);
  const ids = new Set(p.usage.map((u) => u.material));
  p.events = p.events.filter((e) => ids.has(e.material));
  p.materials = p.materials.filter((m) => ids.has(m.id));
  if (!connected)
    p.segments.forEach((s, i) => {
      s.group = p.groups[Math.floor(i / 20) * 2 + (i % 2)].id;
      s.start = plus(p.today, 3 * Math.floor((i % 20) / 2));
    });
  return p;
}

test("多组连通、分离及超出本机预览行数均与全算一致", () => {
  const p = fixture(false),
    plan = createPlanner();
  check(plan, p);
  p.segments[0].daily = { [p.today]: 110 };
  check(plan, p);
  p.segments[0].group = p.groups[3].id;
  check(plan, p);
  check(plan, fixture(true));
  check(plan, workload(101, 30));
});

test("同一排单交替修改日产量，交错采样两种算法并报告中位数", (t) => {
  for (const p of [sample(), fixture(false), fixture(true)]) {
    const plan = createPlanner();
    const full: number[] = [],
      incremental: number[] = [];
    const measured = (run: typeof calculate, times: number[]) => {
      const start = performance.now();
      const result = run(p);
      times.push(performance.now() - start);
      return result;
    };
    for (let i = 0; i < 16; i++) {
      const base = p.orders.length === 100 ? 100 : 1000;
      p.segments[0].daily = { [p.today]: base - (i % 4) * 5 };
      const a = i % 2 ? measured(plan, incremental) : measured(calculate, full);
      const b = i % 2 ? measured(calculate, full) : measured(plan, incremental);
      assert.deepEqual({ ...a, time: b.time }, b);
    }
    const median = (times: number[]) => {
      const ordered = times.slice(4).sort((a, b) => a - b);
      return ((ordered[5] + ordered[6]) / 2).toFixed(3);
    };
    t.diagnostic(
      `${p.orders.length} 单 / ${p.usage.length} 用量 / 首三组 ${p.segments
        .slice(0, 3)
        .map((s) => s.group)
        .join(
          ",",
        )}。全算 ${median(full)} ms，增量入口 ${median(incremental)} ms`,
    );
  }
});

test("固定种子连续编辑 80 次，分量拆并及预警顺序逐次与全算核对", () => {
  const p = sample(),
    plan = createPlanner();
  let seed = 317;
  const pick = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  for (let step = 0; step < 80; step++) {
    const segment = p.segments[pick(p.segments.length)];
    const usage = p.usage[pick(p.usage.length)];
    switch (pick(8)) {
      case 0:
        segment.group = p.groups[pick(p.groups.length)].id;
        break;
      case 1:
        segment.start = plus(p.today, pick(10));
        break;
      case 2:
        p.policy = policies[pick(policies.length)];
        break;
      case 3:
        usage.gross = pick(3) ? pick(3) + 1 : undefined;
        break;
      case 4:
        p.events[pick(p.events.length)].qty = pick(5000);
        break;
      case 5:
        p.shipping.extraDays = pick(5);
        break;
      case 6:
        p.materials.reverse();
        break;
      case 7:
        usage.offset = pick(7) - 3;
        break;
    }
    check(plan, p);
  }
});
