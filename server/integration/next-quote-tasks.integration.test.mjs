import assert from "node:assert/strict";
import test from "node:test";
import { createQuoteDraft } from "../../features/quote-center/model/quote-view-model.ts";
import { quoteSnapshotFromBrowser } from "../quotes/model.ts";
import { createQuoteRepository } from "../quotes/repository.ts";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next task counts use the visible follow-up scope before pagination and do not reveal restricted tasks", async t => {
  const prior = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = prior;
  });
  const { pool, request } = await startFulfillment(t);
  await pool.query(`INSERT INTO app_role_permissions VALUES
    ('drill-buyer','quote.view'),('drill-finance','estimate.view'),('drill-finance','quote.revision.view')`);
  const url = "quotes?filing=active&board=1";
  const list = (params, actor = "finance") => request(actor, url + "&task=" + params);
  for (const suffix of ["task=all", "filing=active&task=quote", "filing=archived&board=1&task=confirm",
    "filing=active&board=1&task=", "filing=active&board=1&task=unknown", "filing=active&board=1&task=quote&task=all"]) {
    await request("finance", "quotes?" + suffix, undefined, 400);
  }
  const legacy = await request("finance", url);
  assert.equal(legacy.taskCounts, undefined);
  const initial = await list("all");
  assert.deepEqual(initial.taskCounts, { all: 5, quote: 0, confirm: 3, cost: 5, negative: 2, adopt: 0, fx: 0 });
  assert.deepEqual(initial.quotes.map(({ nextTask, nextAction, ...row }) => {
    assert.ok(nextTask && nextAction);
    return row;
  }), legacy.quotes, "the existing page and prices are unchanged");
  const reviewed = await list("cost&status=confirmed&limit=1");
  assert.equal(reviewed.page.total, 2);
  assert.equal(reviewed.taskCounts.confirm, 0);
  assert.equal(reviewed.taskCounts.negative, 2);
  assert.equal(reviewed.quotes[0].nextTask, "cost", "selected filter takes priority");
  const restricted = await list("all", "buyer");
  assert.deepEqual(restricted.taskCounts, { all: 5 });
  assert.ok(restricted.quotes.every(row => !row.nextTask && !row.nextAction && !row.estimateDisplay));
  for (const task of ["quote", "confirm", "adopt", "negative", "cost", "fx"])
    await request("buyer", url + "&task=" + task, undefined, 403);

  const item = (await list("confirm&search=PT-042")).quotes[0];
  assert.equal(item.nextAction, "2 个方案待确认");
  const { rows: [actor] } = await pool.query("SELECT public_id FROM app_users WHERE username='drill-finance'");
  await request("finance", "quotes/" + item.id + "/personal-archive", {
    expectedVersion: item.version, expectedRevision: 0, owner: actor.public_id, archived: true,
  });
  assert.equal((await list("all")).taskCounts.confirm, 2);
  assert.equal((await list("all", "buyer")).taskCounts.all, 5);
  const repo = createQuoteRepository(pool);
  for (let i = 0; i < 102; i++) {
    const id = "FOLLOW-" + String(i).padStart(3, "0");
    const draft = createQuoteDraft(id, "QT-" + id, "2026-12-20");
    const revision = draft.revisions[0];
    Object.assign(revision.baseInfo, {
      quoteType: "processing", brandId: "brand0", salespersonId: "rep0", quoteStyleNo: id, styleName: "模拟加工",
    });
    const plan = revision.priceVersions[0];
    plan.quantity = i === 0 ? 0 : 200;
    plan.labor.value = i === 0 ? 0 : i === 101 ? 3 : null;
    await repo.create(quoteSnapshotFromBrowser(draft));
  }
  const page = await list("confirm&type=processing&status=draft&search=FOLLOW-&limit=1&offset=1");
  assert.deepEqual(page.taskCounts, { all: 102, quote: 100, confirm: 2, cost: 0, negative: 0, adopt: 0, fx: 0 });
  assert.equal(page.page.total, 2);
  assert.deepEqual(page.quotes.map(q => q.id), ["FOLLOW-000"]);
  assert.equal(page.quotes[0].nextAction, "待客户确认");
  const empty = await list("quote&type=processing&offset=100");
  assert.equal(empty.page.total, 100);
  assert.equal(empty.page.count, 0);
  assert.equal(empty.taskCounts.confirm, 2);

  // A legacy number that cannot be represented in the browser on the last
  // page must not break the first page. Display of that value stays strict.
  await pool.query("UPDATE quote_center_cost_snapshots SET labor_value=0.123456789012345678901 WHERE quote_id='FOLLOW-000'");
  const safe = await list("all&type=processing&limit=25");
  assert.equal(safe.page.count, 25);
  assert.equal(safe.taskCounts.confirm, 1);
  assert.equal(safe.taskCounts.quote, 101);
  const unsafe = await request("finance", url + "&task=all&search=FOLLOW-000", undefined, 409);
  assert.doesNotMatch(JSON.stringify(unsafe), /123456789/);
});
