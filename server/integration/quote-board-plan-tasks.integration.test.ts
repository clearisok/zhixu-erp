import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { PlanEstimateDetail } from "../../features/quote-center/model/plan-estimate.js";
import { listQuoteSummaries } from "../quotes/list-summary.js";
import { confirmFixturePlan, ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";

test("board tasks count current reviews and compare each confirmed plan with its latest marked-up cost", async t => {
  const fixture = await ledgerFixture(t, { unconfirmed: true });
  const { pool, actor, q, r } = fixture;
  await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
  const { run, draft, publish } = ledgerOperations(fixture);
  const list = async (who = actor) => {
    const result = await listQuoteSummaries(pool, {
      limit: 25, offset: 0, columns: ["quote"], board: true, archived: false, task: "all",
    }, who);
    assert.ok(result.taskCounts);
    assert.equal(result.taskCounts.all, 1);
    assert.deepEqual(result.quotes.map(row => row.id), [q.id]);
    return { counts: result.taskCounts, row: result.quotes[0] };
  };
  const without = (key: string) => ({ ...actor, permissions: actor.permissions.filter(p => p !== key) });
  async function review(index: number, labor: string, markup: string) {
    const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: r.priceVersions[index].id };
    const detail = await run<PlanEstimateDetail>("planEstimate", ref);
    detail.values.labor.value = labor;
    detail.values.pricingParameters.markupRate = markup;
    await run("savePlanEstimate", {
      ...ref, requestId: randomUUID(), expectedVersion: detail.version, priceId: detail.priceId,
      estimateVersion: detail.estimateVersion, values: detail.values,
    });
  }

  const initial = await list();
  assert.equal(initial.counts.cost, 1, "two unreviewed plans count as a single quote");
  const restricted = await list(without("estimate.view"));
  assert.equal("cost" in restricted.counts, false);
  assert.notEqual(restricted.row.nextTask, "cost");
  assert.doesNotMatch(restricted.row.nextAction ?? "", /成本|复核/);
  await review(0, "3", "5");
  assert.equal((await list()).counts.cost, 1, "the other plan is still unreviewed");
  await review(1, "1", "0");
  const pending = await list();
  assert.equal(pending.counts.cost, 0, "old revisions do not create current review tasks");
  assert.equal(pending.row.estimateDisplay, "¥22.47–¥39.49");
  assert.equal(pending.counts.negative, 0, "a low proposed price is not a confirmed loss");

  await confirmFixturePlan(fixture, 1, 0, "39");
  const partial = await list();
  assert.equal(partial.counts.confirm, 1);
  assert.equal(partial.counts.negative, 1, "¥39 covers ¥37.61 before markup but not ¥39.49 after markup");
  assert.equal(partial.row.nextTask, "negative", "negative difference takes priority over the pending plan");
  assert.match(partial.row.nextAction ?? "", /0\.49/);
  await confirmFixturePlan(fixture, 2, 1, "23");
  assert.equal((await list()).counts.confirm, 0);

  // Only the first plan changes. The second confirmation (¥23) cannot be
  // compared to the first plan's cost or converted at its new exchange rate.
  await publish(await draft("6.50", "2027-01-01", "39.00"), []);
  const recovered = await list();
  assert.equal(recovered.row.estimateDisplay, "¥22.47–¥38.78");
  assert.equal(recovered.counts.negative, 0, "the confirmation-time cost is no longer the current cost");
  await publish(await draft("6.40", "2027-02-01", "38.00"), []);
  const latest = await list();
  assert.equal(latest.row.estimateDisplay, "¥22.47–¥38.43");
  assert.equal(latest.counts.negative, 1, "use the latest ¥38 confirmation for that same plan");
  assert.equal(latest.row.nextTask, "negative");
  assert.match(latest.row.nextAction ?? "", /0\.43/);
  for (const permission of ["commercial.sale.view", "estimate.view"]) {
    const limited = await list(without(permission));
    assert.equal("negative" in limited.counts, false);
    assert.notEqual(limited.row.nextTask, "negative");
    assert.doesNotMatch(limited.row.nextAction ?? "", /差额|亏损|0\.43/);
  }
});
