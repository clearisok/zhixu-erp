import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import ExcelJS from "exceljs";
import type { PlanEstimateDetail } from "../../features/quote-center/model/plan-estimate.js";
import { createSyntheticQuoteFixture } from "./quote-fixture.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { exportPlanEstimate } from "../quotes/plan-estimate-export.js";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";

function request(d: PlanEstimateDetail, choice: "current" | "confirmed" | number = "current") {
  const { quoteId, revisionId, priceVersionId, priceId, version, estimateVersion } = d;
  return { quoteId, revisionId, priceVersionId, priceId, expectedVersion: version, estimateVersion, choice };
}

async function checkWorkbook(file: Awaited<ReturnType<typeof exportPlanEstimate>>, total: number, kind: string) {
  assert.match(file.fileName, /^内部成本_sample_.*\.xlsx$/);
  assert.ok(file.fileName.includes(kind));
  assert.equal(file.sha256, createHash("sha256").update(file.bytes).digest("hex"));
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.bytes as unknown as ArrayBuffer);
  assert.deepEqual(
    book.worksheets.map((sheet) => sheet.name),
    ["内部成本明细"],
  );
  const sheet = book.worksheets[0];
  assert.equal(sheet.rowCount, file.rowCount);
  assert.match(sheet.getCell("A1").text, /sample.*test/);
  assert.ok(sheet.getCell("B3").text.includes(kind));
  assert.equal(sheet.getCell("H4").value, total);
  assert.equal(sheet.getCell("H" + sheet.rowCount).value, total);
  assert.match(sheet.getCell("H4").numFmt, /¥/);
  return sheet;
}

test("the selected plan's internal workbook uses the price-specific rate, excludes sale data and records the download", async (t) => {
  const f = await ledgerFixture(t);
  const { pool, actor, q, r, pv } = f;
  const { run, draft, publish } = ledgerOperations(f);
  const ref = { quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id };
  const initial = await run<PlanEstimateDetail>("planEstimate", ref);
  assert.ok(initial.canExport);
  const original = await checkWorkbook(await exportPlanEstimate(pool, actor, request(initial)), 30.04, "当前估算");
  assert.equal(original.getCell("B2").text, q.quoteCode);
  assert.equal(original.getCell("E2").text, r.revisionLabel);
  assert.equal(original.getCell("G2").text, pv.name);
  assert.equal(original.getCell("E3").text, "USD");
  assert.equal(original.getCell("G3").value, 6.7);
  assert.equal(original.getCell("A6").text, "工价");
  assert.equal(original.getCell("D6").value, 2);
  assert.equal(original.getCell("A7").text, "其他费用");
  assert.equal(original.getCell("H7").value, 14.9);
  // An imported confirmation without cost evidence must not borrow current inputs.
  assert.equal(initial.atConfirmation, null);
  await assert.rejects(exportPlanEstimate(pool, actor, request(initial, "confirmed")), { status: 409 });
  await assert.rejects(exportPlanEstimate(pool, actor, request(initial, 1234)), { status: 409 });
  await publish(await draft("6.50", "2027-01-01", "68.88"), []);
  const fx = await run<PlanEstimateDetail>("planEstimate", ref);
  const file = await exportPlanEstimate(pool, actor, request(fx, "confirmed"));
  const confirmed = await checkWorkbook(file, 29.59, "确认时估算");
  assert.equal(confirmed.getCell("G3").value, 6.5);
  assert.ok(Math.abs(Number(confirmed.getCell("H6").value) - 14.69) < 1e-9);
  assert.doesNotMatch(JSON.stringify(confirmed.getSheetValues()), /68\.88|Agreement No\. 5|客户确认价|单件差额/);
  await publish(await draft("6.80", "2027-02-01", "69.22"), []);
  const earlier = await run<PlanEstimateDetail>("planEstimate", { ...ref, priceId: fx.priceId });
  const preserved = await checkWorkbook(
    await exportPlanEstimate(pool, actor, request(earlier, "confirmed")),
    29.59,
    "确认时估算",
  );
  assert.equal(preserved.getCell("G3").value, 6.5);
  const old = q.revisions[0];
  const prior = await run<PlanEstimateDetail>("planEstimate", {
    quoteId: q.id,
    revisionId: old.revisionId,
    priceVersionId: old.priceVersions[0].id,
  });
  const locked = { ...actor, permissions: actor.permissions.filter((p) => p !== "quote.revision.view") };
  await assert.rejects(exportPlanEstimate(pool, locked, request(prior)), { status: 403 });
  const older = await checkWorkbook(await exportPlanEstimate(pool, actor, request(prior)), 30.04, "当前估算");
  assert.equal(older.getCell("E2").text, old.revisionLabel);
  assert.equal(older.getCell("G3").value, 6.7);
  const logs = await pool.query(
    "SELECT metadata FROM operation_logs WHERE metadata->>'workflowAction'='estimate.plan.export'",
  );
  assert.equal(logs.rowCount, 4);
  assert.ok(logs.rows.some((row) => row.metadata.sha256 === file.sha256 && row.metadata.priceVersionId === pv.id));
});

test("export rejects forged amounts, stale references, missing rights and revoked export grants", async (t) => {
  const f = await ledgerFixture(t);
  const { pool, actor, q, r, pv } = f;
  const { run } = ledgerOperations(f);
  const data = await run<PlanEstimateDetail>("planEstimate", {
    quoteId: q.id,
    revisionId: r.revisionId,
    priceVersionId: pv.id,
  });
  const body = request(data);
  for (const invalid of [{ amount: 1 }, { values: data.values }, { rate: "1" }, { choice: 0 }, { choice: "1" }]) {
    await assert.rejects(exportPlanEstimate(pool, actor, { ...body, ...invalid }), { status: 400 });
  }
  for (const stale of [
    { expectedVersion: data.version + 1 },
    { estimateVersion: data.estimateVersion + 1 },
    { priceId: "foreign-price" },
  ]) {
    await assert.rejects(exportPlanEstimate(pool, actor, { ...body, ...stale }), { status: 409 });
  }
  for (const key of [
    "quote.view",
    "quote.export",
    "quote.cost.view",
    "commercial.labor.view",
    "estimate.view",
    "quote.revision.view",
    "commercial.sale.view",
  ]) {
    const restricted = { ...actor, permissions: actor.permissions.filter((p) => p !== key) };
    const choice = key === "quote.revision.view" ? 1 : key === "commercial.sale.view" ? "confirmed" : "current";
    await assert.rejects(exportPlanEstimate(pool, restricted, request(data, choice)), { status: 403 });
  }
  await pool.query("DELETE FROM app_role_permissions WHERE role_id='price-test' AND permission_key='quote.export'");
  await assert.rejects(exportPlanEstimate(pool, actor, body), { status: 403 });
  assert.equal(
    (await pool.query("SELECT 1 FROM operation_logs WHERE metadata->>'workflowAction'='estimate.plan.export'")).rowCount,
    0,
  );
});

test("fabric and trim losses, CNY labor and markup reflect the selected estimate revision only", async (t) => {
  const f = await ledgerFixture(t);
  const { actor, pool, repo } = f;
  const { run } = ledgerOperations(f);
  const q = createSyntheticQuoteFixture("plan-export");
  for (const r of q.revisions) {
    r.imageAttachmentIds = [];
    r.fileAttachmentIds = [];
    r.styleImageAttachmentId = null;
    r.baseInfo.quoteStyleNo = "sample";
    r.baseInfo.styleName = "test";
    for (const p of r.priceVersions) p.confirmation = null;
    r.confirmationSummary = { confirmedCount: 0, totalCount: r.priceVersions.length };
  }
  const revision = q.revisions[1],
    plan = revision.priceVersions[0];
  plan.fabrics = [
    { ...plan.fabrics[0], name: "=2+3", segmentLengthCm: 100, lossRate: 10, unitPrice: 10, purchaseUnit: "meter" },
  ];
  plan.trims = [{ ...plan.trims[0], usage: 2, lossRate: 25, unitPrice: 2 }];
  plan.otherCosts[0].amount = 14.9;
  plan.labor.value = 3;
  plan.pricingParameters.laborCurrency = "CNY";
  plan.pricingParameters.usdCnyRate = null;
  plan.pricingParameters.markupRate = 10;
  await repo.create(quoteSnapshotFromBrowser(q));
  const ref = { quoteId: q.id, revisionId: revision.revisionId, priceVersionId: plan.id };
  const original = await run<PlanEstimateDetail>("planEstimate", ref);
  const values = structuredClone(original.values);
  values.labor.value = "5";
  await run("savePlanEstimate", {
    ...ref,
    priceId: original.priceId,
    expectedVersion: original.version,
    estimateVersion: original.estimateVersion,
    values,
    requestId: randomUUID(),
  });
  const latest = await run<PlanEstimateDetail>("planEstimate", ref);
  await assert.rejects(exportPlanEstimate(pool, actor, request(original)), { status: 409 });
  const current = await checkWorkbook(await exportPlanEstimate(pool, actor, request(latest)), 39.49, "当前估算");
  assert.match(current.getCell("B3").text, /已复核/);
  assert.equal(current.getCell("E3").text, "CNY");
  assert.equal(current.getCell("G3").text, "—");
  assert.equal(current.getCell("B6").type, ExcelJS.ValueType.String);
  assert.equal(current.getCell("B6").value, "=2+3");
  assert.equal(current.getCell("F6").value, 0.1);
  assert.equal(current.getCell("G6").value, 1.1);
  assert.equal(current.getCell("H6").value, 11);
  assert.equal(current.getCell("F7").value, 0.25);
  assert.equal(current.getCell("G7").value, 2.5);
  assert.equal(current.getCell("H7").value, 5);
  assert.equal(current.getCell("H8").value, 5);
  assert.equal(current.getCell("H9").value, 14.9);
  assert.equal(current.getCell("H10").value, 35.9);
  assert.equal(current.getCell("G11").value, 0.1);
  assert.ok(Math.abs(Number(current.getCell("H11").value) - 3.59) < 1e-9);
  const historical = await checkWorkbook(
    await exportPlanEstimate(pool, actor, request(latest, original.estimateVersion)),
    37.29,
    "历史估算",
  );
  assert.match(historical.getCell("B3").text, /报价带入 · 未复核/);
  assert.equal(historical.getCell("H8").value, 3);
});
