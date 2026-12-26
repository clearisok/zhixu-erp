import assert from "node:assert/strict";
import test from "node:test";
import { readPricingColors } from "../sales-orders/color-commercial.js";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import pg from "pg";
import { startDisposablePostgres } from "./postgres-container.js";
import { runMigrations } from "../db/migration-runner.js";
import { synchronizePermissionCatalog, permissionsForUser } from "../auth/permissions.js";
import { PERMISSION_KEYS } from "../../features/permissions/model/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { createSyntheticQuoteFixture } from "./quote-fixture.js";
import { createQuoteRepository } from "../quotes/repository.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { createAinuokeSalesOrder } from "../sales-orders/service.js";
import { previewOrderBusinessSource, adoptOrderBusinessSource } from "../sales-orders/business-source-service.js";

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
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    delete process.env.WEAVEOPS_FX_LEDGER;
  });
  const db = await startDisposablePostgres(),
    pool = new pg.Pool({ connectionString: await db.createDatabase("quote_workspace") });
  t.after(async () => {
    await pool.end();
    await db.stop();
  });
  await runMigrations(pool, resolve("database/migrations"));
  await synchronizePermissionCatalog(pool);
  await pool.query("INSERT INTO app_roles(id,name) VALUES('price-test','Synthetic')");
  for (const p of PERMISSION_KEYS) await pool.query("INSERT INTO app_role_permissions VALUES('price-test',$1)", [p]);
  const u = (
    await pool.query(
      "INSERT INTO app_users(username,password_hash,display_name,role) VALUES('price-test','unused','Synthetic','viewer') RETURNING id::text,public_id::text",
    )
  ).rows[0];
  await pool.query("INSERT INTO app_user_roles VALUES($1,'price-test')", [u.id]);
  const actor: TrustedIdentity = {
    internalUserId: u.id,
    userId: u.public_id,
    username: "price-test",
    userName: "Synthetic",
    permissions: await permissionsForUser(pool, u.id),
  };
  await pool.query(
    "INSERT INTO quote_master_brands(id,name,normalized_name,status,default_usd_cny_rate) VALUES('missing-brand','Synthetic','synthetic','active',6.7)",
  );
  const q = createSyntheticQuoteFixture("fx-sample");
  for (const r of q.revisions) {
    r.imageAttachmentIds = [];
    r.fileAttachmentIds = [];
    r.styleImageAttachmentId = null;
    r.baseInfo.quoteStyleNo = "sample";
    r.baseInfo.styleName = "test";
    for (const pv of r.priceVersions) {
      pv.quantity = r === q.revisions[0] ? 9000 : 100;
      pv.fabrics = [];
      pv.trims = [];
      pv.labor.value = 2;
      pv.pricingParameters.laborCurrency = "USD";
      pv.pricingParameters.usdCnyRate = 6.7;
      pv.otherCosts[0].amount = 14.9;
      pv.confirmation = {
        quotedGarmentPrice: 30,
        confirmedGarmentPrice: r === q.revisions[0] ? 32.6 : 29,
        quotedLaborPrice: 2,
        confirmedLaborPrice: 2,
        note: "original",
        confirmedAt: "2026-10-02T01:00:00Z",
      };
    }
  }
  const r = q.revisions[1],
    pv = r.priceVersions[0];

  const repo = createQuoteRepository(pool);
  await repo.create(quoteSnapshotFromBrowser(q));
  let n = 0;
  const order = async (
    revision: { revisionId: string; priceVersions: { id: string }[] } = r,
    black = 40,
    white = 60,
    planIndex: number | "split" = 0,
    day: string | null = "2026-12-01",
    adopt = true,
  ) => {
    const i = ++n;
    const id = (
      await createAinuokeSalesOrder(pool, actor, {
        source: {
          sourceId: "PRICE-" + i,
          sourceRowIdentity: "ROW-" + i,
          salesContractNo: "SYN-PRICE-" + i,
          insideOrderNo: "IN-" + i,
          lifecycleStatusRaw: "生效",
          contractDate: "2026-10-01",
          contractDeliveryDate: day,
          styleNo: "Synthetic",
          companyNameSnapshot: "Synthetic",
          customerNameSnapshot: "Synthetic",
          brandNameSnapshot: "Synthetic",
          quantity: black + white,
          sourceHash: "HASH-" + i,
          fetchedAt: "2026-10-17T00:00:00Z",
        },
        colors: [
          { sourceLineIdentity: "black", colorName: "Black", quantity: black, deliveryDate: null, sourceHash: "black" },
          { sourceLineIdentity: "white", colorName: "White", quantity: white, deliveryDate: null, sourceHash: "white" },
        ],
      })
    ).salesOrder.id;
    if (!adopt) return id;
    const plans =
      planIndex === "split"
        ? {
            assignments: (await readPricingColors(pool, id)).map((color) => ({
              colorId: color.id,
              priceVersionId: revision.priceVersions[color.colorName === "White" ? 1 : 0].id,
            })),
          }
        : { priceVersionId: revision.priceVersions[planIndex].id };
    const selection = { kind: "quote", quoteId: q.id, revisionId: revision.revisionId, ...plans },
      p = await previewOrderBusinessSource(pool, actor, id, selection);
    await adoptOrderBusinessSource(pool, actor, id, {
      selection,
      requestId: randomUUID(),
      expectedVersion: 0,
      fingerprint: p.fingerprint,
      reason: "Synthetic basis",
    });
    return id;
  };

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
