import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { previewOrderBusinessSource, adoptOrderBusinessSource } from "../sales-orders/business-source-service.js";
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.js";
import type { QuotePriceSummary } from "../../features/quote-center/model/quote-price-summary.js";
import type {
  FxDesk,
  FxDraft,
  FxSearch,
  FxPreviewV5,
  FxRange,
  FxOverview,
  FxSave,
  FxBatch,
} from "../../features/quote-center/model/fx-ledger.js";
import { inventory } from "../quotes/fx-ledger/inventory.js";
import { loadBooks } from "../quotes/fx-ledger/books.js";
import { orderHeads, readCandidates, propose } from "../quotes/fx-ledger/orders.js";
import { fxEvent } from "../quotes/fx.js";
import { previewSaleAdjustment, commitSaleAdjustment } from "../sales-orders/sale-adjustment-service.js";
import { deliveryBases } from "../quotes/fx-ledger/delivery.js";
import { original, adjusted, storePrice, calendars } from "../quotes/fx-ledger/calendar.js";
import {
  nextDeal,
  extended,
  eligiblePrice,
  difference,
  total,
  sourceKey,
} from "../../features/quote-center/model/fx-ledger.js";
test("precise ledger math preserves negotiations, zero and sub-cent differences", () => {
  assert.equal(nextDeal("28", "29", "28.10"), "27.1");
  assert.equal(nextDeal("27.55", "28.55", "28.10"), "27.1");
  assert.equal(nextDeal("0", "0", "0.00"), "0");
  assert.equal(nextDeal("28.109999999", "28.10", "28.55"), "28.559999999");
  assert.equal(extended(difference("28.55", "28.10"), "400"), "180");
  assert.equal(extended(difference("28.10", "28.55"), "60"), "-27");
  assert.equal(total("100", "900", "0.00"), "1000");
});
test("Next append-only pricing ledger", { timeout: 180000 }, async (t) => {
  const { pool, actor, repo, q, r, pv, order } = await ledgerFixture(t);
  const id = await order();
  const c = await pool.connect();
  try {
    const date = (await deliveryBases(c, [id])).get(id)!;
    assert.equal(date.date.day, "2026-12-01");
    assert.equal(date.date.warning, null);
    const revision = (await repo.getById(q.id))!.quote.revisions.find((x) => x.revisionId === r.revisionId)!;
    const base = (await original(c, q.id, revision, revision.priceVersions[0]))!;
    assert.equal(base.confirmed, "29");
    assert.equal(base.priceVersionId, pv.id);
    assert.deepEqual((await loadBooks(c, [q.id])).book.get(sourceKey(base))![0], base);
    const event = randomUUID();
    const input = {
      quoteId: q.id,
      revisionId: r.revisionId,
      priceVersionId: pv.id,
      originHash: base.originHash,
      ack: true,
      version: 1,
      brandVersion: 1,
      previousId: base.id,
      delta: "0.45",
      confirmed: "28.55",
      confirmedOn: "2026-10-05",
      evidence: "Document 2",
    };
    const first = adjusted(base, input, "6.5", "2026-12-01", event);
    const second = adjusted(
      first,
      { ...input, previousId: first.id, confirmed: "28.10" },
      "6.3",
      "2027-01-01",
      randomUUID(),
    );
    assert.equal(eligiblePrice([base, first, second], "2026-11-30")!.id, base.id);
    assert.equal(eligiblePrice([base, first, second], "2026-12-31")!.id, first.id);
    assert.equal(eligiblePrice([base, first, second], "2027-01-01")!.id, second.id);
    assert.equal(eligiblePrice([base, first, second], null), null);
    assert.throws(() => adjusted(second, input, "6.2", "2026-12-24", event), /更晚/);
    const projection = async () =>
      propose(
        (await readCandidates(c, await orderHeads(c, { orders: [id] })))[0],
        new Map([[sourceKey(base), [base]]]),
        new Map([[sourceKey(base), first]]),
      );
    let predicted = await projection();
    assert.equal(predicted.proposal.reason, null);
    assert.equal(predicted.proposal.delta, "-45");
    await c.query("BEGIN");
    await c.query(
      "INSERT INTO quote_fx_batches(id,event_id,rate,starts_on,reason,actor_id,result) VALUES($1,$1,6.5,'2026-12-01','Synthetic',$2,'{}')",
      [event, actor.internalUserId],
    );
    await storePrice(c, actor.internalUserId, null, base);
    await storePrice(c, actor.internalUserId, event, first);
    assert.deepEqual(
      (await calendars(c, [q.id])).get(sourceKey(base))!.map((x) => x.confirmed),
      ["29", "28.55"],
    );
    await assert.rejects(c.query("UPDATE quote_fx_prices SET rate=2"), /immutable/);
    await c.query("ROLLBACK");
    const negotiate = async () => {
      const rule = { kind: "amount" as const, value: "-1" };
      const preview = (await previewSaleAdjustment(pool, actor, { rule, items: [{ salesOrderId: id }] })).items[0];
      assert.ok(preview.status === "ready");
      await commitSaleAdjustment(pool, actor, {
        requestId: randomUUID(),
        reason: "Special offer",
        rule,
        items: [{ salesOrderId: id, expectedVersion: preview.expectedVersion, fingerprint: preview.fingerprint }],
      });
    };
    await negotiate();
    assert.equal((await projection()).proposal.lines[0].after, "27.55");
    delete process.env.WEAVEOPS_FX_LEDGER;
    const eventInput = {
      items: [{ id: q.id, version: 1 }],
      rate: "6.5",
      lines: [{ id: q.id, version: 1, brandVersion: 1, plan: pv.id, delta: "0.45" }],
    };
    const preview = (await fxEvent(pool, actor, { action: "preview", ...eventInput })) as { fingerprint: string };
    await fxEvent(pool, actor, { action: "apply", ...eventInput, fingerprint: preview.fingerprint });
    process.env.WEAVEOPS_FX_LEDGER = "1";
    predicted = await projection();
    assert.equal(predicted.proposal.classification, "A", JSON.stringify(predicted.candidate.links));
    assert.equal(predicted.proposal.lines[0].basis, "28.55");
    assert.equal(predicted.proposal.lines[0].before, "27.55");
    assert.equal(predicted.proposal.lines[0].after, "27.55");
    assert.equal(
      propose(
        predicted.candidate,
        new Map([[sourceKey(base), [base]]]),
        new Map([[sourceKey(second), { ...second, startsOn: "2026-12-01" }]]),
      ).proposal.lines[0].after,
      "27.1",
    );
    await negotiate();
    assert.equal((await projection()).proposal.lines[0].basis, "28.55");
    const firstAudit = await inventory(pool, true);
    assert.deepEqual(firstAudit, await inventory(pool, true));
    assert.ok("counts" in firstAudit);
    assert.equal(firstAudit.counts.A, 1);
    const broken = structuredClone(predicted.candidate);
    for (const link of broken.links) link.proved = false;
    const book = new Map([[sourceKey(base), [base]]]);
    assert.equal(propose(broken, book).proposal.classification, "B");
    broken.problem = "颜色待核";
    assert.equal(propose(broken, book).proposal.classification, "C");
    assert.equal(propose(broken, book).proposal.before, "");
    assert.equal(firstAudit.amount, "2655");
  } finally {
    c.release();
  }
});

test(
  "V5 batch, repeated changes, revision isolation, refusal, new-date selection and replay",
  { timeout: 180000 },
  async (t) => {
    const fixture = await ledgerFixture(t);
    const { pool, actor, q, r, pv, repo, order } = fixture;
    const { run, draft, preview, review, decide, publish, line } = ledgerOperations(fixture);
    const base = await order(r, 200, 200, 0, "2027-02-01"),
      split = await order(r, 60, 40, "split", "2027-02-01"),
      other = await order(q.revisions[0]),
      skip = await order(r, 50, 50, 0, "2027-02-02");
    const rule = { kind: "amount" as const, value: "-1" };
    const change = (await previewSaleAdjustment(pool, actor, { rule, items: [{ salesOrderId: skip }] })).items[0];
    assert.ok(change.status === "ready");
    await commitSaleAdjustment(pool, actor, {
      requestId: randomUUID(),
      reason: "Negotiation",
      rule,
      items: [{ salesOrderId: skip, expectedVersion: change.expectedVersion, fingerprint: change.fingerprint }],
    });
    const d = await draft("6.50", "2026-12-01", "28.55");
    const legacy = { ...d };
    delete legacy.shortReason;
    await run("save", { draft: legacy, requestId: randomUUID() });
    const [resumed] = (await run<FxDesk>("desk")).drafts;
    assert.equal(resumed.shortReason, undefined);
    assert.equal(resumed.reason, d.reason);
    await assert.rejects(preview(resumed), /调价原因/);
    d.version = resumed.version;
    const saved = await run<FxSave>("save", { draft: d, requestId: randomUUID() });
    assert.equal(saved.version, 2);
    await assert.rejects(run("save", { draft: resumed, requestId: randomUUID() }), /草稿已变化/);
    await run("save", { draft: { ...legacy, version: saved.version }, requestId: randomUUID() });
    d.version = 3;
    d.rate = "6.5";
    assert.deepEqual((await run<FxDesk>("desk")).drafts, [d]);
    assert.equal((await repo.getById(q.id))!.version, 1);
    await assert.rejects(preview({ ...d, lines: [{ ...d.lines[0], ack: false }] }), /至少/);
    const initial = await preview(d);
    assert.equal(initial.shortReason, d.shortReason);
    assert.equal(initial.reason, d.reason);
    await assert.rejects(
      run("publish", {
        draft: { ...d, shortReason: "大货让利" },
        fingerprint: initial.fingerprint,
        selected: [],
        requestId: randomUUID(),
      }),
      /重新预览/,
    );
    assert.equal(initial.orders.find((x) => x.id === split)?.delta, "-27");
    assert.equal(initial.orders.find((x) => x.id === other)?.reason, "其他修订或方案");
    const late = await order(r, 20, 80, 0, "2026-11-30");
    const selected = [base, split];
    await assert.rejects(
      run("publish", { draft: d, fingerprint: initial.fingerprint, selected, requestId: randomUUID() }),
      /重新预览/,
    );
    const scope = { draft: d, fingerprint: (await preview(d)).fingerprint, selected, requestId: randomUUID() };
    const success = await Promise.all([run<FxSave>("publish", scope), run<FxSave>("publish", scope)]);
    assert.equal(success.filter((x) => x.replayed).length, 1);
    await assert.rejects(run("publish", { ...scope, draft: { ...d, shortReason: "改价" } }), /同一请求/);
    await assert.rejects(run("publish", { ...scope, selected: [] }), /同一请求/);
    assert.equal((await run<FxSave>("receipt", { requestId: scope.requestId })).updated, 2);
    assert.equal((await run<FxDesk>("desk")).drafts.length, 0);
    assert.equal((await run<FxBatch[]>("detail", { eventId: d.id }))[0].orders.length, 5);
    await assert.rejects(
      fxEvent(pool, { ...actor, permissions: actor.permissions.filter((k) => k !== "quote.revision.view") },
        { action: "v5.detail", eventId: d.id }),
      { status: 403 },
    );
    assert.equal((await line(base))[0].salePrice, "28.55");
    assert.equal((await line(skip))[0].salePrice, "28");
    assert.equal((await line(late))[0].salePrice, "29");
    assert.equal((await line(other))[0].salePrice, "32.6");
    assert.equal((await line(split)).find((l) => l.colorName === "White")!.salePrice, "29");
    assert.equal((await review(skip)).proposal.skipped, true);
    const d2 = await draft("6.30", "2027-01-01", "28.10");
    const p2 = await preview(d2);
    assert.equal(p2.orders.find((o) => o.id === skip)?.lines[0].after, "27.1");
    assert.equal(p2.orders.find((o) => o.id === base)?.delta, "-180");
    await publish(d2, [base, skip]);
    assert.equal((await line(skip))[0].salePrice, "27.1");
    await decide(split, "lock");
    const d3 = await draft("6.10", "2027-02-01", "27.65");
    const p3 = await preview(d3);
    assert.equal(p3.orders.find((o) => o.id === split)?.reason, "长期锁价");
    await publish(d3, [base]);
    assert.equal((await line(base))[0].salePrice, "27.65");
    assert.equal((await line(other))[0].salePrice, "32.6");
    await decide(split, "unlock");
    assert.equal((await review(split)).proposal.pending, true);
    await decide(split, "keep");
    assert.equal((await review(split)).proposal.kept, true);
    const overview = await run<FxOverview>("overview", { quoteId: q.id });
    assert.equal(overview.prices.filter((p) => p.revisionId === r.revisionId && p.priceVersionId === pv.id).length, 4);
    assert.equal(overview.version, 1);
    assert.equal(overview.orders.length, 5);
    const selectedPrice = overview.orders.find((o) => o.id === base)!.lines[0].priceId!;
    const sheet = await run<{
      quote: { revisions: { priceVersions: { confirmation: { confirmedGarmentPrice: string } }[] }[] };
    }>("sheet", { quoteId: q.id, priceId: selectedPrice });
    assert.equal(sheet.quote.revisions[0].priceVersions[0].confirmation.confirmedGarmentPrice, "27.65");
    const select = async (day: string | null, expected: string | null) => {
      const orderId = await order(r, 40, 60, 0, day, false);
      const prices = await run<FxRange>("ranges", { quoteId: q.id, orderId });
      const pick = prices.options.find((v) => v.revisionId === r.revisionId && v.priceVersionId === pv.id)!;
      assert.equal(pick.price?.confirmed ?? null, expected);
      const selection = {
        kind: "quote",
        quoteId: q.id,
        revisionId: r.revisionId,
        priceVersionId: pv.id,
        priceId: selectedPrice,
      };
      await assert.rejects(previewOrderBusinessSource(pool, actor, orderId, selection), /交期/);
      if (pick.price) {
        selection.priceId = pick.price.id;
        const p = await previewOrderBusinessSource(pool, actor, orderId, selection);
        await adoptOrderBusinessSource(pool, actor, orderId, {
          selection,
          expectedVersion: 0,
          fingerprint: p.fingerprint,
          reason: "Verified",
          requestId: randomUUID(),
        });
        assert.equal((await line(orderId))[0].salePrice, expected);
      }
      return orderId;
    };
    await select("2026-12-31", "28.55");
    await select("2027-01-01", "28.1");
    const missing = await select(null, null);
    const colors = await pool.query(
      "SELECT color_name FROM ainuoke_sales_order_color_mirrors WHERE sales_order_id=$1",
      [missing],
    );
    assert.equal(colors.rowCount, 2);
    const { readPricingColors } = await import("../sales-orders/color-commercial.js");
    const selection = {
      quoteId: q.id,
      revisionId: r.revisionId,
      assignments: (await readPricingColors(pool, missing)).map((c) => ({ colorId: c.id, priceVersionId: pv.id })),
    };
    await run("remember", { selection, orderId: missing, requestId: randomUUID() });
    assert.deepEqual(await run("intent", { orderId: missing }), { selection });
    assert.equal((await readOrderCommercialState(pool, missing)).current, null);
    await assert.rejects(fxEvent(pool, actor, { action: "apply" }), /升级/);
    await assert.rejects(fxEvent(pool, { ...actor, permissions: ["quote.view"] }, { action: "v5.preview", draft: d }), {
      status: 403,
    });
    const masked = (await fxEvent(
      pool,
      { ...actor, permissions: ["quote.view"] },
      { action: "v5.overview", quoteId: q.id },
    )) as FxOverview;
    assert.equal(masked.orders.length, 0);
    assert.ok(masked.prices.every((x) => !x.price.confirmed && x.fabric === null && !x.evidence));
    process.env.WEAVEOPS_FX_LEDGER = "read";
    await assert.rejects(decide(split, "lock"), /暂停/);
    assert.equal((await review(split)).readOnly, true);
    const unrelated = await order(q.revisions[0], 40, 60, 0, null);
    assert.equal((await line(unrelated))[0].salePrice, "32.6");
    const pausedOrder = await order(r, 40, 60, 0, "2027-02-01", false);
    await assert.rejects(
      previewOrderBusinessSource(pool, actor, pausedOrder, {
        kind: "quote",
        quoteId: q.id,
        revisionId: r.revisionId,
        priceVersionId: pv.id,
        priceId: selectedPrice,
      }),
      /暂停/,
    );
    const restrained = await previewSaleAdjustment(pool, actor, {
      rule,
      items: [{ salesOrderId: base }, { salesOrderId: unrelated }],
    });
    assert.equal(restrained.items.find((x) => x.salesOrderId === base)?.status, "failed");
    assert.equal(restrained.items.find((x) => x.salesOrderId === unrelated)?.status, "ready");
    assert.equal((await run<FxOverview>("overview", { quoteId: q.id })).prices.length, overview.prices.length);
    await assert.rejects(fxEvent(pool, actor, { action: "apply" }), /升级/);
  },
);

test(
  "append, same-day precedence, immutable history, policy precedence and complete rollback",
  { timeout: 180000 },
  async (t) => {
    const { actor, pool, q, r, pv, repo, order } = await ledgerFixture(t);
    const run = <T>(name: string, data: Record<string, unknown> = {}) =>
      fxEvent(pool, actor, { action: "v5." + name, ...data }) as Promise<T>;
    const a = await order(),
      b = await order();
    const lines = async () => {
      const opts = await run<FxSearch>("search", { quoteIds: [q.id] });
      return opts.items
        .filter((o) => o.revisionId === r.revisionId)
        .map((o) => ({
          quoteId: q.id,
          revisionId: r.revisionId,
          priceVersionId: o.priceVersionId,
          version: o.version,
          brandVersion: o.brandVersion,
          previousId: o.previous.id,
          originHash: o.originHash,
          delta: "0.45",
          confirmed: "28.55",
          confirmedOn: "2026-11-03",
          evidence: "AJ3",
          ack: o.priceVersionId === pv.id,
        }));
    };
    const d = {
      id: randomUUID(),
      version: 0,
      rate: "6.5",
      startsOn: "2026-12-01",
      shortReason: "客户议价",
      reason: "batch 1",
      lines: await lines(),
    };
    const payload = async (draft: FxDraft, selected: string[] = []) => ({
      draft,
      selected,
      requestId: randomUUID(),
      fingerprint: (await run<FxPreviewV5>("preview", { draft })).fingerprint,
    });
    const input = await payload(d, [a, b]);
    await pool.query(`CREATE FUNCTION reject_synthetic_fx() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT count(*) FROM quote_fx_adoptions)=3 THEN RAISE EXCEPTION 'synthetic abort'; END IF; RETURN NEW; END; $$;
 CREATE TRIGGER synthetic_failure BEFORE INSERT ON quote_fx_adoptions FOR EACH ROW EXECUTE FUNCTION reject_synthetic_fx()`);
    await assert.rejects(run("publish", input), /synthetic abort/);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM quote_fx_prices")).rows[0].n, 0);
    assert.equal((await readOrderCommercialState(pool, a)).version, 1);
    await pool.query("DROP TRIGGER synthetic_failure ON quote_fx_adoptions");
    const result = await run<FxSave>("publish", input);
    const next = (await run<FxDesk>("desk")).drafts[0];
    assert.equal(next.id, result.remainingId);
    assert.equal(next.appendTo, d.id);
    assert.equal(next.shortReason, d.shortReason);
    assert.equal(next.reason, d.reason);
    assert.equal(next.lines.length, 1);
    next.lines[0].ack = true;
    next.shortReason = " 大货让利 ";
    next.reason = "";
    await run("publish", await payload(next));
    const detail = await run<FxBatch[]>("detail", { eventId: d.id });
    assert.deepEqual(detail.map((batch) => [batch.shortReason, batch.reason]), [
      ["客户议价", "batch 1"],
      ["大货让利", "大货让利"],
    ]);
    assert.equal(detail[1].changes[0].evidence, "AJ3");
    const summary = await run<QuotePriceSummary>("priceSummary", { quoteId: q.id });
    const prices = summary.groups.flatMap((group) => group.rows);
    for (const batch of detail) {
      const row = prices.find((p) => p.id === batch.changes[0].after.id);
      assert.equal(row?.shortReason, batch.shortReason);
      assert.equal(row?.batchSeq, batch.seq);
    }
    assert.doesNotMatch(JSON.stringify(summary), /batch 1|AJ3/);
    const limited = (await fxEvent(
      pool,
      { ...actor, permissions: actor.permissions.filter((k) => k !== "quote.revision.view") },
      { action: "v5.priceSummary", quoteId: q.id },
    )) as QuotePriceSummary;
    assert.ok(limited.groups.some((g) => g.rows.length > 1));
    assert.doesNotMatch(JSON.stringify(limited), /shortReason|batchSeq|客户议价|大货让利/);
    assert.equal(
      (await pool.query("SELECT version FROM quote_master_brands WHERE id=$1", ["missing-brand"])).rows[0].version,
      2,
    );
    const d2 = { ...d, lines: await lines(), rate: "6.3", id: randomUUID() };
    d2.lines = d2.lines.filter((l) => l.ack);
    const p = await payload(d2, [a]);
    await run("publish", p);
    const prior = (await readOrderCommercialState(pool, b)).current!.lines![0].source.fx;
    const newer = (await readOrderCommercialState(pool, a)).current!.lines![0].source.fx;
    assert.equal(newer?.confirmed, prior?.confirmed);
    assert.notEqual(newer?.priceId, prior?.priceId);
    assert.equal(newer?.rate, "6.3");
    const duplicate = { ...d, appendTo: d.id, id: randomUUID(), lines: await lines() };
    await assert.rejects(payload(duplicate), /已选/);
    const old = { ...duplicate, shortReason: "", lines: duplicate.lines.map((l) => ({ ...l, revisionId: q.revisions[0].revisionId })) };
    const lookup = await run<FxSearch>("search", { quoteIds: [q.id] });
    const prev = lookup.items.find((o) => o.priceVersionId === pv.id && o.revisionId === q.revisions[0].revisionId)!;
    old.lines = [{ ...old.lines.find((l) => l.ack)!, previousId: prev.previous.id, originHash: prev.originHash }];
    await assert.rejects(payload(old), /调价原因/);
    old.shortReason = "补充范围";
    await run("publish", await payload(old));
    assert.equal(
      (await pool.query("SELECT default_usd_cny_rate::text AS rate FROM quote_master_brands WHERE id='missing-brand'"))
        .rows[0].rate,
      "6.3",
    );
    const record = (await repo.getById(q.id))!;
    const current = record.quote.revisions.find((v) => v.revisionId === r.revisionId)!;
    current.note = "non-price note";
    await repo.save(record.quote, 1);
    assert.equal(
      (await run<FxOverview>("overview", { quoteId: q.id })).prices.filter((l) => l.price.eventId).length,
      4,
    );
    current.priceVersions[0].labor.value = "4";
    await assert.rejects(repo.save(record.quote, 2), /另建报价版本/);
  },
);
