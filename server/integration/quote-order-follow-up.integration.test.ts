import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { FxOverview } from "../../features/quote-center/model/fx-ledger.js";
import type { QuotePriceSummary } from "../../features/quote-center/model/quote-price-summary.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { parseQuoteVersionCommand } from "../quotes/version-workflows.js";
import { fxEvent } from "../quotes/fx.js";
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.js";
import { readPricingColors } from "../sales-orders/color-commercial.js";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";

type Fixture = Awaited<ReturnType<typeof ledgerFixture>>;
type RevisionOrders = { orders: { id: string; number: string; kind: "adoption" | "intent" }[]; token: string };

async function revise(f: Fixture, sourceRevisionId: string, followOrders?: { token: string; ids: string[] }) {
  const { actor, q, repo, pool } = f;
  const command = parseQuoteVersionCommand({
    action: "revision.create",
    expectedVersion: (await repo.getById(q.id))!.version,
    sourceRevisionId,
    reason: "面料价格变化",
    shortName: "换面料",
    note: "Synthetic revision",
    ...(followOrders && { followOrders }),
  });
  await createTrustedQuoteService(pool).versionWorkflow(actor, q.id, command);
  return (await repo.getById(q.id))!.quote.defaultRevisionId;
}

function eligible(f: Fixture, revisionId: string) {
  return ledgerOperations(f).run<RevisionOrders>("revisionOrders", { quoteId: f.q.id, revisionId });
}

test("linked orders follow descendants in quote views only, retaining both colors and the adopted price", async (t) => {
  const f = await ledgerFixture(t);
  const { q, r, actor, order, pool } = f;
  const { run, decide, review } = ledgerOperations(f);
  const id = await order(r, 40, 60, "split");
  const locked = await order();
  await decide(locked, "lock");
  const completed = await order();
  await pool.query("UPDATE sales_orders SET lifecycle_state='completed',version=version+1 WHERE id=$1", [completed]);
  const original = await readOrderCommercialState(pool, id);
  const summary = () => run<QuotePriceSummary>("priceSummary", { quoteId: q.id, includeOrders: true });
  const overview = () => run<FxOverview>("overview", { quoteId: q.id });
  const initial = (await summary()).orders!.find((o) => o.id === id)!;
  assert.equal(initial.followUp, undefined);
  assert.equal(initial.lines.length, 2);
  const next = await revise(f, r.revisionId);
  const linked = { ...initial, followUp: { revisionId: next, awaitingConfirmation: true } };
  const board = (await summary()).orders!;
  assert.equal(board.length, 2);
  assert.equal(board.find((o) => o.id === locked)?.followUp, undefined);
  assert.deepEqual(board.find((o) => o.id === id), linked);
  const all = await overview();
  assert.equal(all.orders.length, 3);
  assert.deepEqual(all.orders.filter((o) => o.followUp), [linked]);
  assert.ok(!all.activeOrderIds.includes(completed));
  assert.deepEqual((await review(id)).proposal, initial);
  for (const key of ["order.view", "commercial.sale.view", "quote.revision.view"]) {
    const reader = { ...actor, permissions: actor.permissions.filter((v) => v !== key) };
    const hidden = await fxEvent(pool, reader, { action: "v5.overview", quoteId: q.id }) as FxOverview;
    assert.equal(hidden.orders.length, 0);
  }
  for (const [index, plan] of r.priceVersions.entries()) {
    await createTrustedQuoteService(pool).confirmationWorkflow(actor, q.id, {
      action: "confirmation.save",
      expectedVersion: index + 2,
      revisionId: next,
      priceVersionId: plan.id,
      confirmedLaborPrice: "2",
      confirmedGarmentPrice: "35",
      note: "New quote only",
    });
    assert.deepEqual((await summary()).orders!.find((o) => o.id === id)?.followUp, {
      revisionId: next,
      awaitingConfirmation: index === 0,
    });
  }
  assert.deepEqual(await readOrderCommercialState(pool, id), original);
});

test("order follow-up requires the complete parent chain and every color plan", async (t) => {
  const f = await ledgerFixture(t);
  const { q, r, order, repo } = f;
  const { run } = ledgerOperations(f);
  const split = await order(r, 40, 60, "split");
  const uniform = await order();
  const followed = async () => (await run<FxOverview>("overview", { quoteId: q.id })).orders.filter((o) => o.followUp);
  const third = await revise(f, r.revisionId);
  const fourth = await revise(f, third);
  assert.deepEqual((await followed()).map((o) => o.followUp!.revisionId), [fourth, fourth]);
  const saved = (await repo.getById(q.id))!;
  const plans = saved.quote.revisions.at(-1)!.priceVersions;
  plans[1].id = "different-plan-same-name";
  await repo.save(saved.quote, saved.version);
  assert.deepEqual((await followed()).map((o) => o.id), [uniform]);
  assert.notEqual(uniform, split);
  await revise(f, q.revisions[0].revisionId);
  assert.deepEqual(await followed(), []);
});

test("an unadopted intent follows exact inherited plans without rewriting the saved selection", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { q, r, order, pool, actor, repo } = f;
  const { run } = ledgerOperations(f);
  const orderId = await order(r, 40, 60, "split", null, false);
  const selection = {
    quoteId: q.id,
    revisionId: r.revisionId,
    assignments: (await readPricingColors(pool, orderId)).map((color, i) => ({
      colorId: color.id,
      priceVersionId: r.priceVersions[i].id,
    })),
  };
  await run("remember", { orderId, selection, requestId: randomUUID() });
  const read = () => run("intent", { orderId });
  const history = async () => (await pool.query(
    "SELECT seq, evidence FROM quote_fx_decisions WHERE sales_order_id=$1 AND kind='intent'", [orderId],
  )).rows;
  assert.deepEqual(await read(), { selection });
  const saved = await history();
  const next = await revise(f, r.revisionId);
  const latest = await revise(f, next);
  const record = (await repo.getById(q.id))!;
  const tip = record.quote.revisions.at(-1)!;
  assert.deepEqual(await read(), {
    selection,
    followUp: { originalLabel: r.revisionLabel, revisionId: latest, revisionLabel: tip.revisionLabel },
  });
  const reader = { ...actor, permissions: actor.permissions.filter((v) => v !== "quote.revision.view") };
  await assert.rejects(fxEvent(pool, reader, { action: "v5.intent", orderId }), { status: 403 });
  tip.priceVersions[1].id = "same-label-new-id";
  await repo.save(record.quote, record.version);
  assert.deepEqual(await read(), { selection });
  assert.deepEqual(await history(), saved);
  assert.equal((await readOrderCommercialState(pool, orderId)).current, null);
});

test("explicit revision choices move whole orders only and an empty selection retains the last follow-up", async (t) => {
  const f = await ledgerFixture(t);
  const { q, r, order, pool } = f;
  const { run } = ledgerOperations(f);
  const split = await order(r, 40, 60, "split");
  const other = await order();
  const retained = await order();
  const ids = [split, other, retained];
  const commercial = () => Promise.all(ids.map(id => readOrderCommercialState(pool, id)));
  const original = await commercial();
  const choices = await eligible(f, r.revisionId);
  assert.deepEqual(choices.orders.map(o => o.id).sort(), [...ids].sort());
  assert.ok(choices.orders.every(o => o.kind === "adoption" && o.number));
  const third = await revise(f, r.revisionId, { token: choices.token, ids: [split, other] });
  const check = async (targets: (string | undefined)[]) => {
    const overview = await run<FxOverview>("overview", { quoteId: q.id });
    const summary = await run<QuotePriceSummary>("priceSummary", { quoteId: q.id, includeOrders: true });
    for (const rows of [overview.orders, summary.orders!]) {
      assert.deepEqual(ids.map(id => rows.find(o => o.id === id)!.followUp?.revisionId), targets);
      assert.ok(rows.every(o => o.revisionId === r.revisionId));
      assert.equal(rows.find(o => o.id === split)!.lines.length, 2);
    }
  };
  await check([third, third, undefined]);
  const nextChoices = await eligible(f, third);
  assert.deepEqual(nextChoices.orders.map(o => o.id).sort(), [split, other].sort());
  const fourth = await revise(f, third, { token: nextChoices.token, ids: [split] });
  await check([fourth, third, undefined]);
  await revise(f, fourth, { token: (await eligible(f, fourth)).token, ids: [] });
  await check([fourth, third, undefined]);
  assert.deepEqual(await commercial(), original);
});

test("revision choices reject inaccessible, foreign and stale orders without creating a revision", async (t) => {
  const f = await ledgerFixture(t);
  const { q, r, order, repo, actor } = f;
  const { decide } = ledgerOperations(f);
  const id = await order();
  const other = await order();
  const { token } = await eligible(f, r.revisionId);
  const before = await repo.getById(q.id);
  const restricted = { ...f, actor: { ...actor, permissions: actor.permissions.filter(p => p !== "order.view") } };
  await assert.rejects(eligible(restricted, r.revisionId), { status: 403 });
  await assert.rejects(revise(restricted, r.revisionId, { token, ids: [id] }), { status: 403 });
  await assert.rejects(revise(f, q.revisions[0].revisionId, { token, ids: [id] }), { status: 409 });
  await assert.rejects(revise(f, r.revisionId, { token, ids: [id, randomUUID()] }), { status: 409 });
  await decide(id, "lock");
  await assert.rejects(revise(f, r.revisionId, { token, ids: [id, other] }), { status: 409 });
  assert.deepEqual(await repo.getById(q.id), before);
  const refreshed = await eligible(f, r.revisionId);
  assert.deepEqual(refreshed.orders.map(o => o.id), [other]);
  await revise(f, r.revisionId, { token: refreshed.token, ids: [other] });
});

test("selected provisional orders follow by intent identity without rewriting saved choices or adopting a price", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { q, r, order, pool } = f;
  const { run } = ledgerOperations(f);
  const remember = async (orderId: string) => {
    const selection = {
      quoteId: q.id,
      revisionId: r.revisionId,
      assignments: (await readPricingColors(pool, orderId)).map((color, i) => ({
        colorId: color.id, priceVersionId: r.priceVersions[i].id,
      })),
    };
    await run("remember", { orderId, selection, requestId: randomUUID() });
    return selection;
  };
  const chosen = await order(r, 40, 60, "split", null, false);
  const retained = await order(r, 40, 60, "split", null, false);
  const first = await remember(chosen);
  const second = await remember(retained);
  const choices = await eligible(f, r.revisionId);
  assert.deepEqual(choices.orders.map(o => o.id).sort(), [chosen, retained].sort());
  assert.ok(choices.orders.every(o => o.kind === "intent"));
  const next = await revise(f, r.revisionId, { token: choices.token, ids: [chosen] });
  const read = (orderId: string) => run("intent", { orderId });
  const record = (await f.repo.getById(q.id))!;
  const followUp = { originalLabel: r.revisionLabel, revisionId: next, revisionLabel: record.quote.revisions.at(-1)!.revisionLabel };
  assert.deepEqual(await read(chosen), { selection: first, followUp });
  assert.deepEqual(await read(retained), { selection: second });
  await revise(f, next, { token: (await eligible(f, next)).token, ids: [] });
  assert.deepEqual(await read(chosen), { selection: first, followUp });
  await remember(chosen);
  assert.deepEqual(await read(chosen), { selection: first });
  assert.equal((await readOrderCommercialState(pool, chosen)).current, null);
  assert.equal((await readOrderCommercialState(pool, retained)).current, null);
});
