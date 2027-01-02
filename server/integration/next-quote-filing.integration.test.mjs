import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { boardAmounts, nextListValues } from "../quotes/list-summary.ts";
import { quoteCostReady } from "../../features/quote-center/model/quote-presentation.ts";
import { createSyntheticQuoteFixture } from "./quote-fixture.ts";
import { createQuoteRepository } from "../quotes/repository.ts";
import { quoteSnapshotFromBrowser } from "../quotes/model.ts";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next personal filing is reversible, actor scoped and independent of quote status, commercial terms and cost", async t => {
  const { request, pool } = await startFulfillment(t);
  await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
  await pool.query("INSERT INTO app_role_permissions VALUES ('drill-buyer','quote.view')");
  const { rows: [actor] } = await pool.query("select public_id from app_users where username='drill-finance'");
  const list = (scope, job = "finance", extra = "") => request(job,
    "quotes?filing=" + scope + "&board=1&columns=styleIdentity&limit=25" + extra);
  const current = await list("active");
  const item = current.quotes.find(q => q.id === "FX-670");
  assert.ok(item);
  assert.equal(item.filingRevision, 0);
  assert.ok(item.unitCosts.length > 0 && item.unitCosts.every(n => n > 0));
  assert.ok(item.business.confirmedGarment && item.business.garmentPrice);
  assert.equal(item.planAmounts[0].confirmed, "¥29.00");
  assert.notEqual(item.planAmounts[0].price, item.planAmounts[0].confirmed);
  const paired = current.quotes.find(q => q.id === "DR-992");
  assert.deepEqual(paired.planAmounts.map(p => p.confirmed), ["¥109.30", "¥116.50"]);
  const buyer = (await list("active", "buyer")).quotes.find(q => q.id === item.id);
  assert.equal(buyer.unitCosts, undefined);
  assert.equal(buyer.planAmounts, undefined);
  assert.equal(buyer.business.confirmedGarment, undefined);
  assert.equal(buyer.business.fabricCost, undefined);
  assert.equal((await list("archived")).page.total, 0);
  const endpoint = "quotes/" + item.id + "/personal-archive";
  const file = { archived: true, expectedVersion: item.version, expectedRevision: 0, owner: actor.public_id };
  const before = await request("finance", "quotes/" + item.id);
  const associated = async () => (await pool.query(`select
    (select jsonb_agg(to_jsonb(o) order by id) from sales_orders o) as orders,
    (select jsonb_agg(to_jsonb(a) order by id) from quote_attachments a) as attachments,
    (select jsonb_agg(to_jsonb(v) order by id) from quote_center_cost_snapshots v where confirmation_metadata is not null) as confirmations,
    (select jsonb_agg(to_jsonb(t) order by id) from confirmed_commercial_terms t) as terms`)).rows[0];
  const saved = await associated();
  assert.ok(saved.orders?.length && saved.attachments?.length && saved.confirmations?.length);
  await request("planner", endpoint, file, 403);
  await request("buyer", endpoint, file, 403);
  await request("finance", endpoint, { ...file, extra: true }, 400);
  await request("finance", endpoint, { ...file, expectedVersion: item.version + 1 }, 409);
  await request("finance", "quotes?filing=typo", undefined, 400);
  await request("finance", "quotes?filing=active&filing=archived", undefined, 400);
  const first = await Promise.all([request("finance", endpoint, file), request("finance", endpoint, file)]);
  assert.deepEqual(first, Array(2).fill({ archived: true, revision: 1 }));
  assert.equal((await list("active")).page.total, current.page.total - 1);
  assert.equal((await list("active","buyer")).page.total, current.page.total);
  assert.equal((await list("archived","buyer")).page.total, 0);
  const archived = await list("archived","finance","&search=FX-670");
  assert.equal(archived.page.total, 1);
  assert.deepEqual(archived.quotes[0], { ...item, filingRevision: 1 });
  assert.equal((await request("finance", "quotes?search=FX-670")).page.total, 1);
  assert.deepEqual(await request("finance", "quotes/" + item.id), before);
  assert.deepEqual(await associated(), saved);
  await request("finance", endpoint, { ...file, archived: false, expectedRevision: 1 });
  await request("finance", endpoint, file, 409);
  assert.equal((await list("active")).page.total, current.page.total);
  assert.equal((await list("archived")).page.total, 0);
  assert.equal((await pool.query("SELECT * FROM wo_quote_archive_events")).rowCount, 2);
  assert.deepEqual(await request("finance", "quotes/" + item.id), before);
});

test("Next filing filters before LIMIT and leaves an empty last page when the only remaining row is archived", async t => {
  const { pool, request } = await startFulfillment(t);
  const repo = createQuoteRepository(pool);
  for (let i = 0; i < 26; i++) {
    const q = createSyntheticQuoteFixture("paging-" + i);
    for (const rev of q.revisions) {
      rev.imageAttachmentIds = [];
      rev.fileAttachmentIds = [];
      rev.styleImageAttachmentId = null;
      rev.baseInfo.quoteStyleNo = "FILING-TEST";
    }
    await repo.create(quoteSnapshotFromBrowser(q));
  }
  const owner = (await pool.query("select public_id from app_users where username='drill-finance'")).rows[0].public_id;
  const endpoint = "quotes?filing=active&search=FILING-TEST&limit=25&offset=25";
  const last = await request("finance", endpoint);
  assert.equal(last.page.total, 26);
  assert.equal(last.page.count, 1);
  const [row] = last.quotes;
  await request("finance", "quotes/" + row.id + "/personal-archive", {
    archived: true, owner, expectedVersion: row.version, expectedRevision: row.filingRevision,
  });
  const page = (await request("finance", endpoint)).page;
  assert.equal(page.total, 25);
  assert.equal(page.count, 0);
  const first = await request("finance", "quotes?filing=active&search=FILING-TEST&limit=25");
  assert.equal(first.page.count, 25);
  assert.equal(first.quotes.some(x => x.id === row.id), false);
});

test("board preserves confirmation slots, processing currencies, unknown linkage and missing FX", () => {
  const source = {
    baseInfo: { quoteType: "processing" },
    versions: ["USD", "CNY", "CNY", "USD"].map((currency, i) => ({
      cost: { labor: { value: "5" }, pricingParameters: { laborCurrency: currency } },
      confirmation: { confirmed: i < 2, linkage: i === 3 ? "unknown" : "unlinked", currency, labor: i === 2 ? null : "4" },
    })),
  };
  const values = boardAmounts(source, ["labor", "confirmedLabor"]);
  assert.deepEqual(values.planAmounts.map(v => v.confirmed), ["$4.00", "¥4.00", "—", "关联未核实"]);
  assert.deepEqual(values.planAmounts.map(v => v.price), ["$5.00", "¥5.00", "¥5.00", "$5.00"]);
  assert.ok(boardAmounts(source, ["labor"]).planAmounts.every(v => !("confirmed" in v)));
  const cost = { ...source.versions[0].cost, fabrics: [], trims: [], otherCosts: [] };
  assert.equal(quoteCostReady(cost), false);
  assert.equal(quoteCostReady({ ...cost, pricingParameters: { ...cost.pricingParameters, usdCnyRate: 6.5 } }), true);
});

test("Next detail keeps unconfirmed slots, same prices, zero and per-plan currencies", () => {
  const source = {
    baseInfo: { quoteType: "distribution" },
    versions: ["USD", "CNY", "CNY", "USD"].map((currency, i) => ({
      confirmation: { confirmed: i !== 1, linkage: "unlinked", currency, labor: i === 1 ? null : "4", garment: [null, null, "32", "32"][i] },
    })),
  };
  const list = () => nextListValues(source, ["confirmedGarment", "confirmedLabor"]);
  assert.equal(list().confirmedGarment.display, "— / — / ¥32.00 / ¥32.00");
  assert.equal(list().confirmedLabor.display, "$4.00 / — / ¥4.00 / $4.00");
  source.versions[0].confirmation.garment = "0";
  assert.equal(list().confirmedGarment.display, "¥0.00 / — / ¥32.00 / ¥32.00");
  assert.equal(nextListValues(source, ["confirmedGarment"]).confirmedLabor, undefined);
  source.versions[1].confirmation.linkage = "unknown";
  assert.equal(list().confirmedGarment.display, "关联未核实");
});

test("W14 shows independent linked sale and labor amounts before both channels are confirmed", () => {
  const source = {
    baseInfo: { quoteType: "distribution" },
    versions: [
      { confirmation: { confirmed: false, linkage: "linked", garment: null, labor: "0", currency: "USD" } },
      { confirmation: { confirmed: false, linkage: "linked", garment: "42", labor: null, currency: "CNY" } },
      { confirmation: { confirmed: false, linkage: "linked", garment: "0", labor: null, currency: "USD" } },
    ],
  };
  const sale = nextListValues(source, ["confirmedGarment", "confirmationStatus"]);
  assert.equal(sale.confirmedGarment.display, "— / ¥42.00 / ¥0.00");
  assert.equal(sale.confirmedLabor, undefined);
  assert.equal(sale.confirmationStatus.display, "未确认");
  const labor = nextListValues(source, ["confirmedLabor"]);
  assert.equal(labor.confirmedLabor.display, "$0.00 / — / —");
  assert.equal(labor.confirmedGarment, undefined);
  source.versions[1].confirmation.linkage = "unknown";
  assert.equal(nextListValues(source, ["confirmedLabor"]).confirmedLabor.display, "关联未核实");
});
