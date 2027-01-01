import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { PoolClient } from "pg";
import type { FxPreviewV5, FxQueueRow, PlanAdjustmentBasis, RevisionOrderOptions } from "../../features/quote-center/model/fx-ledger.js";
import { readClosingPeriodDetail } from "../closing/read-service.js";
import { executeClosingCommand, previewClosingCommand } from "../closing/service.js";
import { readBoardOrderTasks } from "../quotes/board-order-tasks.js";
import { listQuoteSummaries } from "../quotes/list-summary.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { createColorQuoteExample } from "./next-quote-color-fixture.js";

const board = (task: "adopt" | "confirm" | "fx") => ({
  limit: 25, offset: 0, board: true, archived: false, task,
});

test("board batches active order tasks, preserving per-color follow selections and signed price decisions", async t => {
  const fixture = await ledgerFixture(t);
  const { pool, q, r, actor, order, repo } = fixture;
  await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
  const { run, draft, publish, decide, review } = ledgerOperations(fixture);
  const { quoteId, orderId, revisionId: sourceRevisionId } = await createColorQuoteExample(pool, actor);
  const service = createTrustedQuoteService(pool);
  const old = (await repo.getById(quoteId))!;
  const source = old.quote.revisions[0];
  const solidOnly = await order(source, 400, 600, 0, "2027-02-15", true, quoteId);
  await order(source, 1000, 500, "split", "2027-02-15", true, quoteId); // Excluded from the follow-up.
  const { token } = await run<RevisionOrderOptions>("revisionOrders", { quoteId, revisionId: sourceRevisionId });
  const next = await service.versionWorkflow(actor, quoteId, {
    action: "revision.create", expectedVersion: old.version, sourceRevisionId,
    reason: "面料价格变化", shortName: "换面料", note: "", followOrders: { token, ids: [orderId, solidOnly] },
  });
  const revisionId = next.quote.defaultRevisionId;
  async function confirm(index: number) {
    await service.confirmationWorkflow(actor, quoteId, {
      action: "confirmation.save", lockExceptionReason: "演示已核价，其他方案按原资料锁定",
      expectedVersion: next.version + index, revisionId, priceVersionId: source.priceVersions[index].id,
      confirmedLaborPrice: index ? "2.3" : "2", confirmedGarmentPrice: index ? "33.70" : "32", note: "",
    });
  }

  const refs = [next.quote, q];
  const sql: string[] = [];
  const read = async (who = actor, quotes: { id: string; defaultRevisionId: string }[] = refs) => {
    sql.length = 0;
    const client = await pool.connect();
    try {
      const measured = { query(query: string, values?: unknown[]) {
        sql.push(query);
        return client.query(query, values);
      } } as unknown as PoolClient;
      return await readBoardOrderTasks(measured, quotes, who);
    } finally {
      client.release();
    }
  };
  assert.equal((await read()).get(quoteId)?.adopt, 0);
  const oneQuote = sql.length;
  await confirm(0);
  assert.equal((await read()).get(quoteId)?.adopt, 1, "only the single-plan order is ready");
  const partial = await listQuoteSummaries(pool, board("confirm"), actor);
  assert.deepEqual(partial.quotes.map(row => [row.id, row.nextTask, row.nextAction]), [[quoteId, "confirm", "彩条待确认"]]);
  await confirm(1);
  assert.equal((await read()).get(quoteId)?.adopt, 2, "two colors on one order count once");
  const ready = await listQuoteSummaries(pool, board("adopt"), actor);
  assert.equal(ready.taskCounts?.confirm, 0);
  assert.equal(ready.taskCounts?.adopt, 1, "two contracts still count as one quote");
  assert.deepEqual(ready.quotes.map(row => [row.id, row.nextTask, row.nextAction]), [[quoteId, "adopt", "2 单待采用新版"]]);
  assert.equal((await read(actor, [old.quote])).get(quoteId)?.adopt ?? 0, 0, "stale revision");

  const due = await order(r, 40, 60, "split");
  const skipped = await order(r, 50, 50, 0, "2027-01-02");
  assert.equal((await read(actor, [q])).size, 0);
  assert.doesNotMatch(sql.join(" "), /quote_center_cost_snapshots|sales_order_commercial_lines/);
  await publish(await draft("6.5", "2027-01-01", "28.55"), []);
  assert.equal((await read()).get(q.id)?.fx, 0, "skipped and not yet applicable");
  await pool.query("UPDATE ainuoke_sales_order_contract_mirrors SET contract_delivery_date='2027-01-03' WHERE sales_order_id=$1", [due]);
  const result = await read();
  assert.deepEqual(result.get(q.id), { adopt: 0, fx: 1 });
  assert.deepEqual(result.get(quoteId), { adopt: 2, fx: 0 });
  const fx = await listQuoteSummaries(pool, board("fx"), actor);
  assert.deepEqual(fx.quotes.map(row => [row.id, row.nextTask, row.nextAction]), [[q.id, "fx", "1 单汇率待核"]]);
  assert.equal(sql.length, oneQuote, "no additional round trips per quote or order");
  assert.doesNotMatch(sql.join(" "), /\b(?:INSERT|UPDATE|DELETE)\b/i);
  assert.equal((await read(actor, [q])).has(quoteId), false);
  const noHistory = await read({ ...actor, permissions: actor.permissions.filter(k => k !== "quote.revision.view") });
  assert.equal(noHistory.get(quoteId)?.adopt ?? 0, 0);
  assert.equal(noHistory.get(q.id)?.fx, 1);
  for (const permission of ["quote.view", "order.view", "commercial.sale.view"]) {
    assert.equal((await read({ ...actor, permissions: actor.permissions.filter(k => k !== permission) })).size, 0);
    assert.equal(sql.length, 0);
  }
  await decide(due, "lock");
  assert.equal((await read()).get(q.id)?.fx ?? 0, 0);
  await decide(due, "unlock");
  assert.equal((await read()).get(q.id)?.fx, 1);
  await decide(due, "keep");
  assert.equal((await read()).get(q.id)?.fx, 0);
  await pool.query("UPDATE sales_orders SET lifecycle_state='completed',version=version+1 WHERE id=$1", [solidOnly]);
  await pool.query("UPDATE sales_orders SET lifecycle_state='cancelled',version=version+1 WHERE id=$1", [orderId]);
  assert.equal((await read()).get(quoteId)?.adopt ?? 0, 0);
  assert.equal((await review(skipped)).proposal.skipped, true);
});

test("FX review counts current and visible historical deals independently of a pending adoption", async t => {
  const fixture = await ledgerFixture(t);
  const { pool, actor, q, order } = fixture;
  await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
  const { run, draft, publish, decide } = ledgerOperations(fixture);
  const prior = q.revisions[0];
  const historical = await order(prior, 40, 60, "split");
  const current = await order();
  await publish(await draft("6.50", "2027-01-01", "32.15", prior, prior.priceVersions[0]), []);
  await publish(await draft("6.50", "2027-01-01", "28.55"), []);
  await pool.query("UPDATE ainuoke_sales_order_contract_mirrors SET contract_delivery_date='2027-01-03' WHERE sales_order_id=ANY($1::uuid[])",
    [[current, historical]]);
  const queue = await run<FxQueueRow[]>("queue");
  assert.deepEqual(queue.filter(o => o.status === "价格复核").map(o => o.id).sort(), [historical, current].sort());
  const visible = await listQuoteSummaries(pool, board("fx"), actor);
  assert.equal(visible.taskCounts?.fx, 1);
  assert.equal(visible.taskCounts?.adopt, 1);
  assert.deepEqual(visible.quotes.map(row => [row.id, row.nextAction]), [[q.id, "2 单汇率待核"]]);
  const noHistory = { ...actor, permissions: actor.permissions.filter(k => k !== "quote.revision.view") };
  const limited = await listQuoteSummaries(pool, board("fx"), noHistory);
  assert.equal(limited.taskCounts?.adopt, undefined);
  assert.equal(limited.quotes[0].nextAction, "1 单汇率待核");
  await decide(current, "keep");
  assert.equal((await listQuoteSummaries(pool, board("fx"), noHistory)).page.total, 0);
  assert.equal((await listQuoteSummaries(pool, board("fx"), actor)).quotes[0].nextAction, "1 单汇率待核");
  assert.equal((await listQuoteSummaries(pool, board("adopt"), actor)).quotes[0].nextAction, "1 单待采用新版");
});

for (const domestic of [false, true]) {
  test((domestic ? "CNY" : "same-rate USD") + " negotiations require price review but no exchange rate task", async t => {
    const fixture = await ledgerFixture(t, { domestic });
    const { pool, actor, q, r, pv } = fixture;
    await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
    const { run, review } = ledgerOperations(fixture);
    const id = await fixture.order();
    const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id };
    const { option, estimateVersion } = await run<PlanAdjustmentBasis>("planAdjustment", ref);
    const draft = {
      id: randomUUID(), version: 0, shortReason: "客户议价", reason: "Price only",
      rate: domestic ? "1" : "6.7000", startsOn: "2026-11-01",
      lines: [{
        ...ref, version: option.version, previousId: option.previous.id, originHash: option.originHash,
        brandVersion: option.brandVersion, delta: "0", confirmed: "25", confirmedOn: "2026-10-21",
        evidence: "Synthetic negotiation", ack: true,
      }],
    };
    const payload = { draft, estimateVersion };
    const { fingerprint } = await run<FxPreviewV5>("planAdjustmentPreview", payload);
    await run("planAdjustmentPublish", { ...payload, fingerprint, requestId: randomUUID() });
    assert.equal((await review(id)).proposal.pending, true);
    const list = await listQuoteSummaries(pool, board("fx"), actor);
    assert.equal(list.taskCounts?.fx, 0);
    assert.equal(list.page.total, 0);
  });
}

test("a settled order drops out of follow-up tasks even while the commercial head still uses the old quote", async t => {
  const fixture = await ledgerFixture(t);
  const { pool, q, actor, order } = fixture;
  await order(q.revisions[0]);
  const count = async () => {
    const client = await pool.connect();
    try {
      return (await readBoardOrderTasks(client, [q], actor)).get(q.id)?.adopt ?? 0;
    } finally {
      client.release();
    }
  };
  assert.equal(await count(), 1);
  const commit = async (intent: unknown) => {
    const preview = await previewClosingCommand(pool, actor, intent);
    const result = await executeClosingCommand(pool, actor, {
      requestId: randomUUID(), intent: preview.intent, previewHash: preview.previewHash,
    });
    assert.equal(result.status, "applied");
    return result.periodId;
  };
  const periodId = await commit({
    action: "create_period", month: "2026-12", taxRatePercent: "13", taxRateConfirmed: true, remark: "",
  });
  for (const action of ["sync_month_outputs", "confirm_period"]) {
    const { period } = await readClosingPeriodDetail(pool, actor, periodId);
    await commit({ action, periodId, expectedPeriodVersion: period.version, reason: "Synthetic close",
      ...(action === "sync_month_outputs" && { channels: { sales: true, work: true } }),
    });
  }
  assert.equal(await count(), 0);
});
