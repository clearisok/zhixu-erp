import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import {
  extended, total, type FollowUpChoice, type FollowUpSelection,
  type FxOverview, type RevisionOrderOptions,
} from "../../features/quote-center/model/fx-ledger.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { adoptColorSource, previewColorSource } from "../sales-orders/color-commercial.js";
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.js";
import { commitSaleAdjustment, previewSaleAdjustment } from "../sales-orders/sale-adjustment-service.js";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { createColorQuoteExample } from "./next-quote-color-fixture.js";

async function setup(t: TestContext, negotiated = false) {
  const f = await ledgerFixture(t);
  const { pool, actor, repo, order } = f;
  const { run } = ledgerOperations(f);
  const { quoteId, orderId, revisionId: sourceRevisionId } = await createColorQuoteExample(pool, actor);
  const service = createTrustedQuoteService(pool);
  const old = (await repo.getById(quoteId))!;
  const source = old.quote.revisions[0];
  const excluded = await order(source, 1000, 500, "split", "2027-02-15", true, quoteId);
  const read = () => readOrderCommercialState(pool, orderId);
  const overview = () => run<FxOverview>("overview", { quoteId });
  async function negotiate() {
    const rule = { kind: "amount" as const, value: "-1" };
    const item = (await previewSaleAdjustment(pool, actor, { rule, items: [{ salesOrderId: orderId }] })).items[0];
    assert.ok(item.status === "ready");
    await commitSaleAdjustment(pool, actor, {
      requestId: randomUUID(), rule, reason: "Contract discount",
      items: [{ salesOrderId: orderId, expectedVersion: item.expectedVersion, fingerprint: item.fingerprint }],
    });
  }
  if (negotiated) await negotiate();
  const before = await read();
  const { token } = await run<RevisionOrderOptions>("revisionOrders", { quoteId, revisionId: sourceRevisionId });
  const next = await service.versionWorkflow(actor, quoteId, {
    action: "revision.create", expectedVersion: old.version, sourceRevisionId, reason: "面料价格变化",
    shortName: "换面料", note: "Changed fabric", followOrders: { token, ids: [orderId] },
  });
  const revisionId = next.quote.defaultRevisionId;
  async function confirm(index: number) {
    await service.confirmationWorkflow(actor, quoteId, {
      action: "confirmation.save", expectedVersion: next.version + index, revisionId,
      priceVersionId: source.priceVersions[index].id, confirmedLaborPrice: index ? "2.3" : "2",
      confirmedGarmentPrice: index ? "33.70" : "32", note: "Customer approved",
    });
  }
  const select = (choices: FollowUpChoice[] = []): FollowUpSelection => ({
    kind: "quote", quoteId, revisionId, followUp: { version: before.version, choices },
  });
  const preview = (selection = select(), id = orderId) => previewColorSource(pool, actor, id, selection, quoteId);
  async function prepare(selection = select()) {
    const { version, fingerprint, followUp } = await preview(selection);
    assert.ok(followUp);
    assert.equal(version, before.version);
    return {
      ...followUp,
      command: { selection, expectedVersion: version, fingerprint, requestId: randomUUID(), reason: "采用新版价格" },
    };
  }
  const save = (cmd: Record<string, unknown>) => adoptColorSource(pool, actor, orderId, cmd, quoteId);
  return { pool, actor, orderId, excluded, revisionId, before, confirm, select, preview, prepare, save, read, overview, negotiate };
}

test("only the selected order adopts a fully confirmed revision once, exactly by color", async (t) => {
  const f = await setup(t);
  await f.confirm(0);
  await assert.rejects(f.preview(), { code: "commercial_confirmation_required" });
  await f.confirm(1);
  await assert.rejects(f.preview(f.select(), f.excluded), { code: "fx_basis_changed" });
  const { lines, command } = await f.prepare();
  assert.deepEqual(Object.fromEntries(lines.map(l => [l.colorName, [l.name, Number(l.quantity), Number(l.before), Number(l.after)]])), {
    "粉色": ["素色", 1000, 31, 32], "藏青*奶白": ["彩条", 500, 36, 33.7],
  });
  assert.equal(total(...lines.map(l => extended(l.before, l.quantity))), "49000");
  assert.equal(total(...lines.map(l => extended(l.after!, l.quantity))), "48850");
  assert.deepEqual(await f.read(), f.before);
  assert.equal((await f.save(command)).replayed, false);
  assert.equal((await f.save(command)).replayed, true);
  const saved = await f.read();
  assert.equal(saved.version, f.before.version + 1);
  assert.equal(saved.current!.revisionId, f.revisionId);
  assert.deepEqual(saved.current!.lines!.map(l => [l.colorId, l.priceVersionId, Number(l.salePrice)]),
    f.before.current!.lines!.map(l => [l.colorId, l.priceVersionId, l.colorName === "粉色" ? 32 : 33.7]));
  assert.equal((await f.overview()).orders.find(o => o.id === f.orderId)!.followUp, undefined);
});

test("negotiated lines require explicit decisions per color and bind the preview to those decisions", async (t) => {
  const f = await setup(t, true);
  await f.confirm(0);
  await f.confirm(1);
  const { lines } = await f.prepare();
  assert.ok(lines.every(l => l.after === null));
  const keep: FollowUpChoice = { colorId: lines.find(l => l.colorName === "粉色")!.colorId, mode: "keep" };
  const reset: FollowUpChoice = { colorId: lines.find(l => l.colorName === "藏青*奶白")!.colorId, mode: "new" };
  const partial = await f.prepare(f.select([keep]));
  await assert.rejects(f.save(partial.command), { code: "follow_up_choice_required" });
  await assert.rejects(f.preview(f.select([keep, keep])), { code: "invalid_follow_up_choice" });
  const result = await f.prepare(f.select([reset, keep]));
  assert.deepEqual(Object.fromEntries(result.lines.map(l => [l.colorName, [l.basis, l.before, l.confirmed, l.after].map(Number)])), {
    "粉色": [31, 30, 32, 31], "藏青*奶白": [36, 35, 33.7, 33.7],
  });
  await assert.rejects(f.save({ ...result.command, selection: f.select([reset, { ...keep, mode: "new" }]) }),
    { code: "business_source_changed" });
  assert.deepEqual(await f.read(), f.before);
  await f.save(result.command);
  const saved = await f.read();
  assert.match(saved.current!.reason, /粉色 保留差额/);
  assert.match(saved.current!.reason, /藏青\*奶白 按新版价/);
  assert.deepEqual(Object.fromEntries(saved.current!.lines!.map(l => [l.colorName, [Number(l.baseSalePrice), Number(l.salePrice)]])), {
    "粉色": [32, 31], "藏青*奶白": [33.7, 33.7],
  });
  const adopted = (await f.overview()).orders.find(o => o.id === f.orderId)!;
  assert.equal(adopted.followUp, undefined);
  assert.equal(adopted.needsBasis, false);
  assert.equal(Number(adopted.lines.find(l => l.colorName === "粉色")!.basis), 32);
});

test("a changed deal or revoked adoption permission blocks the whole follow-up", async (t) => {
  const f = await setup(t);
  await f.confirm(0);
  await f.confirm(1);
  const { command } = await f.prepare();
  await f.negotiate();
  const changed = await f.read();
  await assert.rejects(f.save(command), { code: "order_commercial_version_conflict" });
  await f.pool.query("DELETE FROM app_role_permissions WHERE role_id='price-test' AND permission_key='order.commercial.adopt'");
  await assert.rejects(f.preview(), { code: "permission_denied" });
  await assert.rejects(f.save(command), { code: "permission_denied" });
  assert.deepEqual(await f.read(), changed);
});

test("a later price change invalidates the preview and the new deal uses the contract date, not the last price", async (t) => {
  const f = await ledgerFixture(t);
  const { pool, actor, q, r, pv } = f;
  const service = createTrustedQuoteService(pool);
  const orderId = await f.order(r, 40, 60, 0, "2026-12-15");
  const { run, draft, publish, line } = ledgerOperations(f);
  const { token } = await run<RevisionOrderOptions>("revisionOrders", { quoteId: q.id, revisionId: r.revisionId });
  const next = await service.versionWorkflow(actor, q.id, {
    action: "revision.create", expectedVersion: 1, sourceRevisionId: r.revisionId, reason: "面料价格变化",
    shortName: "换面料", note: "Changed fabric", followOrders: { token, ids: [orderId] },
  });
  const revisionId = next.quote.defaultRevisionId;
  // Both colors use this one plan. The unrelated second plan is still pending.
  await service.confirmationWorkflow(actor, q.id, {
    action: "confirmation.save", expectedVersion: next.version, revisionId,
    priceVersionId: pv.id, confirmedLaborPrice: "2", confirmedGarmentPrice: "32", note: "One plan",
  });
  const selection: FollowUpSelection = { kind: "quote", quoteId: q.id, revisionId, followUp: { version: 1, choices: [] } };
  const preview = () => previewColorSource(pool, actor, orderId, selection, q.id);
  const save = (fingerprint: string) => adoptColorSource(pool, actor, orderId, {
    selection, expectedVersion: 1, fingerprint, requestId: randomUUID(), reason: "采用新版价格",
  }, q.id);
  const original = await preview();
  const target = { ...r, revisionId };
  await publish(await draft("6.50", "2026-12-01", "31.55", target), []);
  await publish(await draft("6.30", "2027-01-01", "31.10", target), []);
  await assert.rejects(save(original.fingerprint), { code: "business_source_changed" });
  const refreshed = await preview();
  assert.equal(refreshed.followUp?.day, "2026-12-15");
  assert.deepEqual(refreshed.followUp?.lines.map(l => Number(l.after)), [31.55, 31.55]);
  await save(refreshed.fingerprint);
  assert.deepEqual((await line(orderId)).map(l => Number(l.salePrice)), [31.55, 31.55]);
});
