import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import {
  extended, total, type FollowUpChoice, type FollowUpSelection,
  type FxOverview, type RevisionOrderOptions,
} from "../../features/quote-center/model/fx-ledger.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { createQuoteDraft } from "../../features/quote-center/model/quote-view-model.js";
import { adoptColorSource, previewColorSource } from "../sales-orders/color-commercial.js";
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.js";
import { executeLaborAdoption, previewLaborAdoption } from "../sales-orders/labor-adoption-service.js";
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
      action: "confirmation.save", lockExceptionReason: "演示已核价，其他方案按原资料锁定", expectedVersion: next.version + index, revisionId,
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
  assert.ok(lines.every(l => !l.labor.independent && l.labor.mode === "new" &&
    l.labor.before.currency === "USD" && l.labor.proposed.currency === "USD"));
  assert.ok(lines.every(l => !l.changes?.length), "a new revision alone does not change materials");
  await assert.rejects(f.preview({ ...f.select(), followUp: {
    ...f.select().followUp, laborChoices: [{ colorId: lines[0].colorId, mode: "keep" }],
  } }), { code: "invalid_follow_up_choice" });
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
  const { quoteId, revisionId } = f.select();
  const assignments = f.before.current!.lines!.map(({ colorId, priceVersionId }) => ({ colorId, priceVersionId }));
  const ordinary = { kind: "quote", quoteId, revisionId, assignments: assignments.toReversed() };
  await assert.rejects(previewColorSource(f.pool, f.actor, f.orderId, ordinary, quoteId), { code: "follow_up_required" });
  const remapped = { kind: "quote", quoteId, revisionId, priceVersionId: assignments[0].priceVersionId };
  const replacement = await previewColorSource(f.pool, f.actor, f.orderId, remapped, quoteId);
  assert.deepEqual(replacement.resets?.map(r => [r.colorName, r.negotiation, r.labor]),
    f.before.current!.lines!.map(l => [l.colorName, true, false]));
  await assert.rejects(f.save({
    selection: ordinary, expectedVersion: replacement.version, requestId: randomUUID(),
    fingerprint: replacement.fingerprint, reason: "普通改配",
  }), { code: "follow_up_required" });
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

test("independent USD labor has its own explicit per-color choice, separate from updated sale and materials", async (t) => {
  const f = await ledgerFixture(t);
  const { pool, actor, repo } = f;
  const { run } = ledgerOperations(f);
  const service = createTrustedQuoteService(pool);
  const quote = createQuoteDraft("labor-follow", "QT-LABOR-FOLLOW", "2026-12-01", {
    manufacturingCountry: "中国", laborCurrency: "CNY", usdCnyRate: 6.7, markupRate: 5,
  });
  const quoteId = quote.id;
  const source = quote.revisions[0];
  source.shortName = "改工价";
  source.baseInfo = { ...f.r.baseInfo };
  const initial = source.priceVersions[0];
  initial.quantity = 100;
  initial.labor = { value: 12, description: "车缝" };
  initial.fabrics = [{
    id: "cotton", sourceLibraryItemId: null, name: "棉布", composition: "全棉",
    segmentLengthCm: 100, netWidthCm: 150, gsm: 180, lossRate: 5, supplier: "甲厂", unitPrice: 12, purchaseUnit: "meter",
  }];
  await repo.create(quoteSnapshotFromBrowser(quote));
  async function confirm(labor: string, sale: string) {
    const record = (await repo.getById(quoteId))!;
    await service.confirmationWorkflow(actor, quoteId, {
      action: "confirmation.save", lockExceptionReason: "已单独复核演示订单工价与用料",
      expectedVersion: record.version, revisionId: record.quote.defaultRevisionId,
      priceVersionId: initial.id, confirmedLaborPrice: labor, confirmedGarmentPrice: sale, note: "Synthetic approved",
    });
  }
  await confirm("12", "30");
  const orderId = await f.order(source, 40, 60, 0, "2027-02-15", true, quoteId);
  async function revise(shortName: string) {
    const record = (await repo.getById(quoteId))!;
    const sourceRevisionId = record.quote.defaultRevisionId;
    const { token, orders } = await run<RevisionOrderOptions>("revisionOrders", { quoteId, revisionId: sourceRevisionId });
    assert.deepEqual(orders.map(o => o.id), [orderId]);
    await service.versionWorkflow(actor, quoteId, {
      action: "revision.create", expectedVersion: record.version, sourceRevisionId,
      reason: "工价调整", shortName, note: "Synthetic revision", followOrders: { token, ids: orders.map(o => o.id) },
    });
    return (await repo.getById(quoteId))!;
  }
  // D162 only allows a verified CNY→USD successor with unchanged production.
  const usd = await revise("改工价");
  usd.quote.revisions.at(-1)!.priceVersions[0].pricingParameters.laborCurrency = "USD";
  await repo.save(usd.quote, usd.version);
  await confirm("2.25", "31");
  const original = (await readOrderCommercialState(pool, orderId)).current!;
  const intent = {
    orderId, expectedVersion: original.version, targetRevisionId: usd.quote.defaultRevisionId,
    colorIds: original.lines!.map(l => l.colorId), productUnchangedConfirmed: true, reason: "Synthetic USD labor",
  };
  const proof = await previewLaborAdoption(pool, actor, intent);
  assert.equal((await executeLaborAdoption(pool, actor, {
    requestId: randomUUID(), intent: proof.intent, previewHash: proof.previewHash,
  })).status, "applied");
  const prior = (await readOrderCommercialState(pool, orderId)).current!;
  const next = await revise("换面料");
  const plan = next.quote.revisions.at(-1)!.priceVersions[0];
  plan.pricingParameters.laborCurrency = "CNY";
  plan.pricingParameters.manufacturingCountry = "越南";
  plan.fabrics[0].name = "斜纹布";
  plan.fabrics[0].unitPrice = "99.876";
  plan.trims.push({ id: "trim", name: "拉链", unit: "条", usage: "1", lossRate: "0", specification: "20 cm",
    sourceLibraryItemId: null, supplier: "乙厂", unitPrice: "1.234" });
  await repo.save(next.quote, next.version);
  await confirm("15", "35");
  const revisionId = next.quote.defaultRevisionId;
  const selection = (laborChoices: FollowUpChoice[] = []): FollowUpSelection => ({
    kind: "quote", quoteId, revisionId, followUp: { version: prior.version, choices: [], laborChoices },
  });
  const preview = (choices?: FollowUpChoice[]) => previewColorSource(pool, actor, orderId, selection(choices), quoteId);
  const pending = await preview();
  const save = (choices: FollowUpChoice[], fingerprint: string) => adoptColorSource(pool, actor, orderId, {
    selection: selection(choices), requestId: randomUUID(), expectedVersion: prior.version, reason: "采用新版价格", fingerprint,
  }, quoteId);
  const [first, second] = pending.followUp!.lines;
  assert.deepEqual(first.labor, {
    before: { currency: "USD", price: "2.25" }, proposed: { currency: "CNY", price: "15" },
    independent: true, mode: null, canReplace: true,
  });
  assert.deepEqual(first.changes?.map(x => x.field), ["生产地", "面料", "辅料"]);
  assert.match(JSON.stringify(first.changes), /棉布.*斜纹布.*拉链/);
  assert.doesNotMatch(JSON.stringify(pending), /99\.876|1\.234|unitPrice|productHash|product_snapshot/);
  await assert.rejects(save([], pending.fingerprint), { code: "follow_up_labor_required" });
  const keep: FollowUpChoice = { colorId: first.colorId, mode: "keep" };
  const replace: FollowUpChoice = { colorId: second.colorId, mode: "new" };
  await assert.rejects(preview([keep, keep]), { code: "invalid_follow_up_choice" });
  await assert.rejects(save([keep], (await preview([keep])).fingerprint), { code: "follow_up_labor_required" });
  await assert.rejects(previewColorSource(pool, actor, orderId,
    { kind: "quote", quoteId, revisionId, priceVersionId: initial.id }, quoteId), { code: "follow_up_required" });
  const choices = [keep, replace];
  const confirmed = await preview(choices);
  await assert.rejects(save([keep, { ...replace, mode: "keep" }], confirmed.fingerprint), { code: "business_source_changed" });
  await pool.query("DELETE FROM app_role_permissions WHERE role_id='price-test' AND permission_key IN ('quote.cost.view','commercial.labor.edit')");
  const restricted = await preview();
  assert.ok(restricted.followUp!.lines.every(line => !line.labor.canReplace && !("changes" in line)));
  assert.doesNotMatch(JSON.stringify(restricted), /棉布|斜纹布|拉链|越南/);
  await assert.rejects(save(choices, confirmed.fingerprint), { code: "permission_denied" });
  assert.deepEqual((await readOrderCommercialState(pool, orderId)).current, prior);
  await pool.query("INSERT INTO app_role_permissions VALUES ('price-test','quote.cost.view'), ('price-test','commercial.labor.edit')");
  await save(choices, confirmed.fingerprint);
  const actual = (await readOrderCommercialState(pool, orderId)).current!;
  assert.match(actual.reason, /保留独立工价/);
  assert.match(actual.reason, /采用新版工价/);
  const kept = actual.lines!.find(l => l.colorId === keep.colorId)!;
  const updated = actual.lines!.find(l => l.colorId === replace.colorId)!;
  assert.deepEqual(kept.laborConfirmationSource, prior.lines!.find(l => l.colorId === keep.colorId)!.laborConfirmationSource);
  assert.deepEqual([kept.laborCurrency, kept.laborPrice], ["USD", "2.25"]);
  assert.deepEqual([updated.laborCurrency, updated.laborPrice, updated.laborConfirmationSource], ["CNY", "15", null]);
  for (const line of actual.lines!) {
    assert.equal(line.product.revision.revisionId, revisionId);
    assert.equal(line.source.revisionId, revisionId);
    assert.equal(Number(line.salePrice), 35);
  }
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
    action: "confirmation.save", lockExceptionReason: "演示已核价，其他方案按原资料锁定", expectedVersion: next.version, revisionId,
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
