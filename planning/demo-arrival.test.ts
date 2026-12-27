import { test } from "node:test";
import assert from "node:assert/strict";
import { trialArrival } from "./demo-arrival.ts";
import { sample } from "./sample.ts";
import { calculate } from "./engine.ts";
test("只模拟补齐选中的黑色拉链，不激活隐形拉链草案或改写原快照", () => {
  const p = sample(),
    r = calculate(p);
  const m = p.materials.find((t) => t.id === "Z01")!,
    gap = r.rows[0].flows.find((f) => f.material === m.id)!;
  const next = trialArrival(p, m, gap)!;
  assert.equal(next.events.at(-1)?.qty, 100);
  const after = calculate(next);
  assert.equal(after.summary[0].executed, 1800);
  assert.deepEqual(after.summary.slice(1), r.summary.slice(1));
  assert.deepEqual(p, sample());
  assert.equal(trialArrival(next, m, gap), null);
  assert.equal(
    trialArrival(p, { ...m, contracts: [...m.contracts, "another"] }, gap),
    null,
  );
});
