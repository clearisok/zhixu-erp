import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import type { FxOverview } from "../../features/quote-center/model/fx-ledger.js";
import type { QuotePriceSummary } from "../../features/quote-center/model/quote-price-summary.js";
import type { TrustedIdentity } from "../auth/session.js";
import { fxEvent } from "../quotes/fx.js";
import { SUMMARY_ROW_LIMIT } from "../quotes/fx-ledger/price-summary.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";

test("workbench summary is a bounded, permission-scoped read of one quote, never an order lookup", { timeout: 180000 }, async t => {
  const fixture = await ledgerFixture(t);
  const { pool, q, r, pv, repo, actor } = fixture;
  const { draft, publish, run } = ledgerOperations(fixture);
  const sql: string[] = [];
  const measured = {
    connect: async () => {
      const c = await pool.connect();
      return {
        query: (query: string, values?: unknown[]) => { sql.push(query); return c.query(query, values); },
        release: () => c.release(),
      };
    }
  } as unknown as Pool;
  async function read(who: TrustedIdentity = actor, quoteId = q.id) {
    sql.length = 0;
    const result = await fxEvent(measured, who, { action: "v5.priceSummary", quoteId }) as QuotePriceSummary;
    assert.match(sql[0], /REPEATABLE READ READ ONLY/);
    assert.doesNotMatch(sql.join(" "), /sales_orders|sales_order_commercial|quote_fx_receipts|quote_fx_drafts/i);
    return result;
  }

  await assert.rejects(read({ ...actor, permissions: [] }));
  await assert.rejects(run("priceSummary", { quoteId: q.id, history: true }), /不支持/);
  await assert.rejects(run("priceSummary", { quoteId: "missing" }), /找不到/);
  const none = await read({ ...actor, permissions: ["quote.view"] });
  assert.deepEqual(none.groups, []);
  assert.ok(!("estimate" in none));

  await pool.query(
    `INSERT INTO quote_price_records(quote_id,revision_id,price_version_id,kind,target,actor_id,actor_name)
     VALUES($1,$2,$3,'target',0,$4,'Synthetic')`, [q.id, r.revisionId, pv.id, actor.internalUserId]);
  const baseline = await read();
  assert.equal(baseline.limited, false);
  assert.equal(baseline.groups.length, 4);
  assert.equal(baseline.groups[0].target, "0");
  assert.equal(baseline.groups[0].rows[0].confirmed, "29");
  assert.equal(baseline.groups[2].rows[0].confirmed, "32.6");
  assert.ok(!("target" in baseline.groups[2]));
  assert.equal(baseline.estimate?.total, 0);
  assert.match(baseline.estimate?.source ?? "", /已忽略旧来源/);

  const saved = (await repo.getById(q.id))!;
  const estimate = saved.quote.activeEstimateCost!;
  estimate.pricingParameters.laborCurrency = "CNY";
  estimate.pricingParameters.markupRate = "4";
  estimate.labor.value = "30";
  await repo.save(saved.quote, saved.version);
  const edited = await read();
  assert.equal(edited.estimate?.total?.toFixed(2), "31.20");
  assert.equal(edited.version, baseline.version + 1);
  assert.deepEqual(edited.groups, baseline.groups);

  for (const [i, rate] of ["6.6", "6.5", "6.4", "6.3", "6.2", "6.1"].entries()) {
    const change = await draft(rate, "2026-12-01", "28.00");
    change.shortReason = "议价" + (i + 1);
    await publish(change, []);
    if (i === 0 || i === 2) assert.equal((await read()).groups[0].rows.length, i + 2);
  }
  const result = await read();
  const [group, sibling, historical] = result.groups;
  assert.equal(group.rows.length, 7);
  assert.equal(group.rows[0].shortReason, "议价6");
  assert.equal(group.rows[0].quoteDelta, "-0.45");
  assert.equal(group.rows[0].previousRate, "6.2");
  assert.equal(group.rows.filter(row => row.replaced).length, 5);
  assert.equal(sibling.rows.length, 1);
  assert.equal(historical.rows.length, 1);
  assert.deepEqual(result.estimate, edited.estimate);
  assert.doesNotMatch(JSON.stringify(result), /Customer amendment|Agreement No|evidence|snapshot|estimate-active|originHash|confirmationSummary/);
  const overview = await run<FxOverview>("overview", { quoteId: q.id });
  const salesOnly = await fxEvent(pool, { ...actor, permissions: ["quote.view", "commercial.sale.view"] },
    { action: "v5.overview", quoteId: q.id }) as FxOverview;
  assert.ok(salesOnly.prices.every(p => typeof p.confirmedStatus === "boolean" && !p.price.quoted && !p.price.confirmed && p.estimateTotal === undefined));
  const rowIds = new Set(overview.prices.map(p => p.price.id));
  for (const row of result.groups.flatMap(g => g.rows)) assert.ok(rowIds.has(row.id));
  const noHistory = await read({ ...actor, permissions: actor.permissions.filter(k => k !== "quote.revision.view") });
  assert.equal(noHistory.groups.length, 2);
  assert.ok(noHistory.groups.every(g => g.current));
  assert.ok(!sql.some(query => query.includes("quote_fx_batches")));
  assert.doesNotMatch(JSON.stringify(noHistory), /议价|shortReason|batchSeq/);
  const noSale = await read({ ...actor, permissions: ["quote.view", "quote.cost.view"] });
  assert.equal(noSale.groups[0].rows.length, 1);
  assert.ok(!sql.some(query => /quote_center_estimates|confirmed_commercial_terms/.test(query)));
  assert.doesNotMatch(JSON.stringify(noSale), /target|estimate|confirmed|quoted|labor|quoteDelta|previousRate|costDelta/);

  // The same quote at the visibility boundary is complete for a current-only user
  // but oversized for a user who can also see its two historical plans.
  const large = structuredClone(q);
  large.id = "many-plans";
  large.quoteCode = "QT-MANY-PLANS";
  large.activeEstimateCost = null;
  large.estimateCostHistory = [];
  large.revisions[1].priceVersions = Array.from({ length: SUMMARY_ROW_LIMIT }, (_, i) =>
    ({ ...structuredClone(pv), id: "p" + i, name: "方案" + i, confirmation: null }));
  await repo.create(quoteSnapshotFromBrowser(large));
  const oversized = await read(actor, large.id);
  assert.equal(oversized.limited, true);
  assert.equal(oversized.estimate, null);
  assert.deepEqual(oversized.groups, []);
  assert.ok(!sql.some(query => query.includes("quote_center_cost_snapshots")));
  const current = await read({ ...actor, permissions: actor.permissions.filter(k => k !== "quote.revision.view") }, large.id);
  assert.equal(current.limited, false);
  assert.equal(current.groups.length, SUMMARY_ROW_LIMIT);
  assert.ok(current.groups.every(g => g.rows.length === 1 && g.rows[0].id.startsWith("plan-")));
  assert.ok(sql.length <= 20);
  t.diagnostic(`${current.groups.length} visible plans in ${sql.length} SQL statements including transaction control`);
});
