// Run from repository root: node --import tsx planning/benchmark.ts
// Each case runs sequentially, in a separate child with a bounded heap.
// No database, web server, service credentials or real customer data.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { availableParallelism } from "node:os";
import { calculate, type Result } from "./engine.ts";
import { type Input, plus } from "./model.ts";
import { defaults } from "./shipping.ts";

const sizes = [
  [100, 30],
  [500, 90],
  [1000, 180],
  [5000, 365],
] as const;
const date = "2026-12-24";
const days = (n: number) => plus(date, n);
const units = 20;
const cluster = 20;
const shared = 4;
const ms = (n: number) => Number(n.toFixed(2));
const mb = (n: number) => ms(n / (1024 * 1024));
const heap = () => mb(process.memoryUsage().heapUsed);

/** Two daily slots per order across the stated horizon, not a dense matrix
 * of 365 slots per item. Four of 20 usage lines share inventory with up to
 * 19 other orders. Explicit contracts keep each cluster independent. */
export function workload(count: number, horizon: number): Input {
  const lanes = Math.max(
    1,
    Math.min(count, Math.max(10, Math.ceil(count / Math.floor(horizon / 2)))),
  );
  const waves = Math.ceil(count / lanes);
  const plan: Input = {
    today: date,
    updated: date,
    version: "PERF-SYNTHETIC",
    basis: "expected",
    policy: "上线优先",
    groups: Array.from({ length: lanes }, (_, g) => ({
      id: "G" + g,
      priority: g + 1,
      capacity: 125,
      week: [0, 1, 2, 3, 4, 5, 6],
      on: [],
      off: [],
    })),
    orders: [],
    segments: [],
    materials: [],
    usage: [],
    events: [],
    shipping: defaults(),
  };
  for (let i = 0; i < count; i++) {
    const order = "O" + i,
      contract = "C" + i;
    const start = Math.floor(
      (Math.floor(i / lanes) * (horizon - 2)) / Math.max(1, waves - 1),
    );
    plan.orders.push({
      id: order,
      contract,
      style: "ST" + i,
      color: i % 2 ? "黑色" : "白色",
      qty: 200,
      done: 0,
      due: days(start + 2),
      priority: (i % 3) + 1,
    });
    plan.segments.push({
      id: "S" + i,
      group: "G" + (i % lanes),
      order,
      qty: 200,
      mode: "custom",
      rate: 100,
      start: days(start),
    });
    for (let j = 0; j < units; j++) {
      const pooled = j < shared;
      const material =
        (pooled ? "P" + Math.floor(i / cluster) : order) + "." + j;
      plan.usage.push({
        order,
        material,
        stage: j >= 18 ? "包装" : "车缝",
        gross: 1,
        prep: 0,
      });
      if (pooled && i % cluster) continue;
      const width = pooled ? Math.min(cluster, count - i) : 1;
      const contracts = Array.from({ length: width }, (_, k) => "C" + (i + k));
      plan.materials.push({
        id: material,
        name: "辅料" + j,
        contracts,
        unit: "个",
        supplier: "模拟",
        way: "自购",
        quantum: 1,
      });
      const source = { material, unit: "个", date };
      plan.events.push({
        ...source,
        id: material + "-open",
        kind: "opening",
        qty: pooled ? width * 100 : (i + j) % 13 ? 200 : 125,
      });
      if (pooled || !((i + j) % 13)) {
        plan.events.push({
          ...source,
          id: material + "-dom",
          kind: "domestic",
          qty: width * 200,
        });
      }
      if (pooled) {
        for (const eta of [days(5), days(12)]) {
          plan.events.push({
            ...source,
            id: material + "-ship-" + eta,
            kind: "ship",
            qty: width * 40,
            eta,
          });
        }
      }
    }
  }
  return plan;
}

// Keep only counters between runs. Tests assert totals as well as time so a
// missing branch, truncated queue or disabled calculation cannot look faster.
function measure(input: Input) {
  global.gc?.();
  const start = performance.now();
  const result: Result = calculate(input);
  const elapsed = ms(performance.now() - start);
  const rows = result.rows.length;
  const flows = result.rows.reduce((sum, row) => sum + row.flows.length, 0);
  assert.equal(result.summary.length, input.orders.length);
  assert.equal(rows, input.orders.length * 2);
  assert.equal(flows, input.usage.length * 2);
  assert.ok(result.summary.every((r) => r.plan === 200 && !r.incomplete));
  assert.ok(result.advice.length > 0);
  return {
    elapsed,
    rows,
    flows,
    last: result.rows.at(-1)!.date,
    advice: result.advice.length,
    units: result.summary.reduce((sum, row) => sum + row.executed!, 0),
    usedMiB: heap(),
  };
}

function benchmark(count: number, horizon: number) {
  // Warm up module initialization separately. Single-order time excludes fixture generation.
  const single = workload(1, horizon);
  measure(single);
  const singleMs = Array.from(
    { length: 5 },
    () => measure(single).elapsed,
  ).sort((a, b) => a - b)[2];
  global.gc?.();
  const build = performance.now();
  const p = workload(count, horizon);
  const generationMs = ms(performance.now() - build);
  const baseline = measure(p);
  assert.equal(baseline.last, days(horizon - 1));
  const revised = { ...p, segments: p.segments.slice() };
  revised.segments[0] = { ...p.segments[0], daily: { [date]: 120 } };
  const edited = measure(revised); // full recalculation, no cached or incremental path
  const three = [
    measure({ ...p, basis: "confirmed" }),
    measure({ ...p, policy: "指定优先" }),
    measure({ ...p, shipping: { ...p.shipping, strategy: "合并批次" } }),
  ];
  global.gc?.();
  const before = heap();
  // Repeat an unchanged calculation after the edit and all variants; check
  // both retained heap and deterministic roll-up. Not a long-duration soak.
  const repeats = count <= 500 ? 10 : count <= 1000 ? 4 : 2;
  const repeated = Array.from({ length: repeats }, () => {
    const round = measure(p);
    assert.equal(round.units, baseline.units);
    assert.equal(round.advice, baseline.advice);
    global.gc?.();
    return { elapsed: round.elapsed, heapMiB: heap() };
  });
  const peakMiB = mb(process.resourceUsage().maxRSS * 1024);
  assert.ok(peakMiB < 1536);
  console.log(
    JSON.stringify({
      count,
      horizon,
      groups: p.groups.length,
      pools: p.materials.length,
      usage: p.usage.length,
      events: p.events.length,
      generationMs,
      singleMs,
      fullMs: baseline.elapsed,
      editedFullMs: edited.elapsed,
      threeMs: ms(three.reduce((a, b) => a + b.elapsed, 0)),
      rows: baseline.rows,
      flows: baseline.flows,
      advice: baseline.advice,
      peakMiB,
      retainedBeforeMiB: before,
      retainedAfterMiB: repeated.at(-1)!.heapMiB,
      repeats,
      repeatMs: repeated.map((r) => r.elapsed),
    }),
  );
}

if (process.argv[1]?.endsWith("/planning/benchmark.ts")) {
  if (process.argv[2] === "case") {
    const size = sizes.find(([count]) => String(count) === process.argv[3]);
    if (!size) throw new Error("未知压测规模");
    benchmark(size[0], size[1]);
  } else {
    console.log(
      JSON.stringify({
        node: process.version,
        cpu: availableParallelism(),
        arch: process.arch,
      }),
    );
    for (const [count] of sizes) {
      execFileSync(
        process.execPath,
        [
          "--max-old-space-size=960",
          "--expose-gc",
          "--import",
          "tsx",
          process.argv[1],
          "case",
          String(count),
        ],
        { stdio: "inherit" },
      );
    }
  }
}
