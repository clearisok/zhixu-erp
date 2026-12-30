import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ExcelJS from "exceljs";
import type { FxOutput, FxOutputGroup } from "../../features/quote-center/model/fx-ledger.js";
import type { PlanEstimateDetail } from "../../features/quote-center/model/plan-estimate.js";
import { buildQuoteSummaryTable } from "../../features/quote-center/export/quote-summary-core.js";
import { createInternalSummaryService, type InternalSummarySelection } from "../quotes/internal-summary.js";
import { createCustomerExportService } from "../quotes/customer-export.js";
import { listQuoteSummaries } from "../quotes/list-summary.js";
import { confirmFixturePlan, ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";

async function sheet(file: { bytes: Buffer }) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.bytes as unknown as ArrayBuffer);
  return book.worksheets[0];
}

test("Next lists and workbooks use plan-specific estimates and matching confirmed amounts", async (t) => {
  const fixture = await ledgerFixture(t, { unconfirmed: true });
  const { pool, actor, q, r, pv } = fixture;
  await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
  const { run, draft, publish } = ledgerOperations(fixture);
  const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id };
  const review = async (labor: string) => {
    const d = await run<PlanEstimateDetail>("planEstimate", ref);
    d.values.labor.value = labor;
    d.values.labor.description = "internal-review-sentinel";
    return run("savePlanEstimate", {
      ...ref,
      requestId: randomUUID(),
      expectedVersion: d.version,
      priceId: d.priceId,
      estimateVersion: d.estimateVersion,
      values: d.values,
    });
  };
  const list = async (who = actor) =>
    (await listQuoteSummaries(pool, { limit: 25, offset: 0, columns: ["quote"], board: true, archived: false }, who))
      .quotes[0];
  const concurrent = createInternalSummaryService(pool, async (input) => {
    await review("4");
    return buildQuoteSummaryTable(input);
  });
  await assert.rejects(
    concurrent.generate(actor, {
      items: [{ quoteId: q.id, expectedVersion: 1 }],
      columns: ["quote"],
      rowMode: "price-version",
      estimateColumns: ["estimateTotal", "estimateDifference"],
    }),
    { status: 409, code: "estimate_changed" },
  );
  assert.equal((await list()).estimateDisplay, "¥30.04–¥45.18");
  await review("3");
  const service = createInternalSummaryService(pool);
  const pending = await sheet(await service.generate(actor, {
    items: [{ quoteId: q.id, expectedVersion: 1 }],
    columns: ["quote"], rowMode: "price-version", estimateColumns: ["estimateTotal", "estimateDifference"],
  }));
  assert.equal(pending.getCell("C1").value, "成本价");
  assert.equal(pending.getCell("D1").value, "单件差额");
  assert.equal(pending.getCell("C2").value, 37.61);
  assert.equal(pending.getCell("E1").value, "成本复核");
  assert.equal(pending.getCell("E2").value, "已复核");
  assert.equal(pending.getCell("E3").value, "报价带入 · 未复核");
  assert.ok([null, "—"].includes(pending.getCell("D2").value as null | string), "unconfirmed quotes cannot generate a difference");
  await confirmFixturePlan(fixture, 1);
  await confirmFixturePlan(fixture, 2, 1);
  await assert.rejects(review("4"), { code: "quote_pricing_locked" });
  assert.equal((await list()).estimateDisplay, "¥30.04–¥37.61");
  await publish(await draft("6.50", "2027-01-01", "33.55"), []);
  const latest = await list();
  assert.equal(latest.estimateDisplay, "¥30.04–¥36.94");
  assert.equal(latest.estimate, null);
  assert.ok("planAmounts" in latest);
  assert.deepEqual(
    latest.planAmounts?.map((x) => x.confirmed),
    ["¥33.55", "¥29.00"],
  );
  const detail = async (who = actor) => (await listQuoteSummaries(pool, {
    limit: 25, offset: 0, columns: ["quote", "garmentPrice", "confirmedGarment"], archived: false,
  }, who)).quotes[0];
  const table = await detail();
  assert.deepEqual(table.business?.confirmedGarment, latest.business?.confirmedGarment);
  assert.match(table.business!.confirmedGarment!.display, /33\.55/);
  assert.deepEqual(table.business?.garmentPrice, latest.business?.garmentPrice);
  const noEstimate = await detail({ ...actor, permissions: actor.permissions.filter(p => p !== "estimate.view") });
  assert.deepEqual(noEstimate.business, table.business);
  assert.equal("estimateDisplay" in noEstimate, false);
  const item = { quoteId: q.id, expectedVersion: 3 };
  const views = await run<FxOutputGroup[]>("outputs", { items: [item] });
  const rev = views[0].revisions.find((v) => v.id === r.revisionId)!;
  const prices = rev.plans.find((p) => p.id === pv.id)!.prices;
  const choose = (i: number): FxOutput => ({
    revisionId: rev.id,
    latest: rev.latest,
    choices: [{ priceVersionId: pv.id, priceId: prices[i].id, seq: prices[i].seq }],
  });
  const perPlan: InternalSummarySelection = {
    items: [{ ...item, output: choose(1) }],
    columns: ["quote"],
    rowMode: "price-version",
    estimateColumns: ["estimateTotal", "estimateDifference"],
  };
  const rows = await sheet(await service.generate(actor, perPlan));
  const sale = await sheet(await service.generate(actor, { ...perPlan, columns: ["quote", "garmentPrice"] }));
  const published = (await pool.query("SELECT quoted FROM quote_fx_prices WHERE quote_id=$1 AND price_version_id=$2 ORDER BY seq DESC LIMIT 1", [q.id, pv.id])).rows[0];
  assert.equal(sale.getCell("C2").value, Number(published.quoted));
  assert.equal(latest.planAmounts?.[0].price, "¥" + Number(published.quoted).toFixed(2));
  assert.equal(rows.getCell("C2").value, 36.94);
  assert.equal(rows.getCell("C3").value, 30.04);
  assert.equal(rows.getCell("D2").value, -3.39);
  assert.equal(rows.getCell("D3").value, -1.04);
  const range = await sheet(await service.generate(actor, { ...perPlan, rowMode: "quote" }));
  assert.equal(range.getCell("B2").value, "¥30.04–¥36.94");
  assert.equal(range.getCell("C2").value, "¥-3.39–¥-1.04");
  const original = await sheet(await service.generate(actor, { ...perPlan, items: [{ ...item, output: choose(0) }] }));
  assert.equal(original.getCell("C2").value, 37.61);
  assert.equal(original.getCell("D2").value, -8.61);
  for (const key of ["estimate.view", "quote.cost.view", "commercial.labor.view", "commercial.sale.view", "quote.export"]) {
    const restricted = { ...actor, permissions: actor.permissions.filter((p) => p !== key) };
    await assert.rejects(service.generate(restricted, perPlan), { status: 403 });
    if (["estimate.view", "quote.cost.view", "commercial.labor.view"].includes(key)) {
      const limited = await list(restricted);
      assert.equal("estimateDisplay" in limited, false);
      assert.equal("estimate" in limited, false);
    }
  }
  const customer = createCustomerExportService(pool, undefined);
  const outside = await sheet(
    await customer.generate({ ...actor, permissions: actor.permissions.filter((p) => p !== "estimate.view") }, q.id, {
      expectedVersion: 3,
      revisionId: r.revisionId,
      priceVersionIds: [pv.id],
      output: choose(1),
    }),
  );
  assert.doesNotMatch(JSON.stringify(outside.getSheetValues()), /internal-review-sentinel|36\.94|37\.61/);
});
