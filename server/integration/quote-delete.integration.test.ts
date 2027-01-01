import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { FxOverview } from "../../features/quote-center/model/fx-ledger.js";
import { fxEvent } from "../quotes/fx.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { readPricingColors } from "../sales-orders/color-commercial.js";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";

test("quote deletion protects hidden confirmations and rechecks saved colour selections under the quote lock", async (t) => {
  const f = await ledgerFixture(t, { unconfirmed: true });
  const { pool, actor, q, r, repo, order } = f;
  const service = createTrustedQuoteService(pool);
  const overview = (quoteId: string, user = actor) =>
    fxEvent(pool, user, { action: "v5.overview", quoteId }) as Promise<FxOverview>;
  const remove = (id: string, expectedVersion: number, user = actor) =>
    service.lifecycle(user, id, { action: "delete", expectedVersion }, {});
  const draft = async (styleNo: string) =>
    (await service.lifecycle(actor, q.id, { action: "copy", expectedVersion: 1, styleNo }, {})).quote;

  // Only a previous revision has a confirmed price. Hiding that revision
  // and all orders from the reader must not make deletion possible.
  const limited = { ...actor, permissions: actor.permissions.filter(p => p === "quote.view" || p === "quote.delete") };
  const hidden = await overview(q.id, limited);
  assert.ok(hidden.prices.every(row => row.current));
  assert.equal(hidden.deleteBlocked, true);
  await assert.rejects(remove(q.id, hidden.version, limited), { status: 409, code: "quote_in_use" });

  const copy = await draft("pending-selection");
  const before = await overview(copy.id);
  assert.equal(before.deleteBlocked, false);
  const viewer = { ...actor, permissions: actor.permissions.filter(p => p !== "quote.delete") };
  assert.equal("deleteBlocked" in await overview(copy.id, viewer), false);
  await assert.rejects(remove(copy.id, before.version, viewer), { status: 403 });
  process.env.WEAVEOPS_FX_LEDGER = "read";
  try {
    assert.equal("deleteBlocked" in await overview(copy.id), false);
    await assert.rejects(remove(copy.id, before.version), { status: 409, code: "quote_read_only" });
  } finally {
    process.env.WEAVEOPS_FX_LEDGER = "1";
  }

  // The newly linked order does not advance the quote's expectedVersion.
  const orderId = await order(r, 1000, 500, "split", null, false);
  const revision = copy.revisions[0];
  await ledgerOperations(f).run("remember", {
    orderId, requestId: randomUUID(),
    selection: {
      quoteId: copy.id, revisionId: revision.revisionId,
      assignments: (await readPricingColors(pool, orderId)).map((color, i) => ({
        colorId: color.id, priceVersionId: revision.priceVersions[i].id,
      })),
    },
  });
  const after = await overview(copy.id, limited);
  assert.equal(after.version, before.version);
  assert.equal(after.deleteBlocked, true);
  assert.deepEqual(after.orders, []);
  await assert.rejects(remove(copy.id, before.version), { status: 409, code: "quote_in_use" });
  delete process.env.WEAVEOPS_FX_LEDGER;
  try {
    await assert.rejects(remove(copy.id, before.version), { status: 409, code: "quote_in_use" });
  } finally {
    process.env.WEAVEOPS_FX_LEDGER = "1";
  }
  assert.ok(await repo.getById(copy.id));

  const unused = await draft("unused-draft");
  const version = (await overview(unused.id)).version;
  await assert.rejects(remove(unused.id, version + 1), { name: "QuoteConflictError" });
  const deleted = await remove(unused.id, version);
  assert.ok(deleted.quote.deletedAt);
  assert.equal(await repo.getById(unused.id), null);
  assert.equal((await overview(unused.id)).deleteBlocked, true);
  await assert.rejects(remove(unused.id, version), { name: "QuoteConflictError" });
});
