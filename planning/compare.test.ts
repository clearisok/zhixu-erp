import { test } from "node:test";
import assert from "node:assert/strict";
import { sample } from "./sample.ts";
import { calculate } from "./engine.ts";
import { suggest, evaluate } from "./compare.ts";
test("02 互换相邻色段，锁定后不推荐移动，不改原数据", () => {
  const p = sample(),
    baseline = structuredClone(p),
    r = calculate(p);
  const next = suggest(p, r)!;
  assert.deepEqual(p, baseline);
  assert.equal(next.gain, 2000);
  assert.equal(
    evaluate(p, r).stopped - evaluate(next.input, next.result).stopped,
    2,
  );
  assert.deepEqual(
    next.result.summary.slice(1, 3).map((s) => [s.executed, s.late]),
    [
      [2000, false],
      [3000, false],
    ],
  );
  p.segments[1].locked = true;
  assert.equal(suggest(p, calculate(p)), undefined);
});
test("11 插单推迟原计划并改变交期风险；12 取消释放共享池", () => {
  const p = sample(),
    r = calculate(p);
  p.segments[4].group = "1组";
  p.segments[4].start = p.today;
  p.segments.unshift(...p.segments.splice(4, 1));
  const edited = calculate(p);
  assert.ok(edited.summary[0].start! > r.summary[0].start!);
  assert.equal(edited.summary[0].late, true);
  const original = sample();
  original.orders[4].qty = 0;
  original.segments[4].qty = 0;
  assert.deepEqual(
    [calculate(original).summary[5].executed, r.summary[5].executed],
    [5000, 4000],
  );
});
