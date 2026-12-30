import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { calculatePriceVersionMetrics } from "../features/quote-center/model/quote-calculations.ts";
import { quoteListColumnDefinitionMap } from "../features/quote-center/model/quote-list-column-definitions.ts";
import { createQuoteMetricsViewModel } from "../features/quote-center/model/quote-metrics-view-model.ts";
import { nullablePriceVersionMetrics, summarizeGarmentPrices } from "../features/quote-center/model/quote-presentation.ts";
import { createQuoteDraft } from "../features/quote-center/model/quote-view-model.ts";
import { applyCustomerConfirmation } from "../features/quote-center/model/quote-workflows.ts";
import { quoteSnapshotFromBrowser } from "../server/quotes/decimal-projection.ts";

function example() {
  const quote = createQuoteDraft("private-id", "private-code", "2026-12-28");
  const revision = quote.revisions[0], plan = revision.priceVersions[0];
  revision.baseInfo.quoteType = "distribution";
  plan.fabrics = [];
  plan.trims = [];
  plan.otherCosts = [];
  plan.labor.value = 22;
  Object.assign(plan.pricingParameters, { laborCurrency: "CNY", markupRate: 15 });
  return { quote, revision, plan };
}

test("普通报价按十进制加成后截位，临界值下方不补差，不截断内部基数", () => {
  const { plan } = example();
  for (const [labor, rate, expected] of [
    [22, 15, 25.3], [20, 18, 23.6], [15.04, 25, 18.8], [41.29, 0, 41.2],
    [41.29999999999999, 0, 41.2], [0, 0, 0], [0.0000001, 0, 0],
  ]) {
    plan.labor.value = labor;
    plan.pricingParameters.markupRate = rate;
    const metrics = calculatePriceVersionMetrics(plan);
    assert.equal(metrics.finalGarmentPrice, expected);
    assert.equal(metrics.garmentSellingPrice, labor * (1 + rate / 100));
  }
  plan.labor.value = null;
  assert.equal(nullablePriceVersionMetrics(plan).finalGarmentPrice, null);
});

test("面料、辅料含损耗、美元工价及其他费用全精度合计，截位发生在转为数值前", () => {
  const { plan } = example();
  Object.assign(plan.pricingParameters, { laborCurrency: "USD", usdCnyRate: 6.5 });
  plan.labor.value = 1;
  plan.fabrics = [{ purchaseUnit: "meter", segmentLengthCm: 50, unitPrice: 11.06, lossRate: 0 }];
  plan.trims = [{ usage: 1, unitPrice: 1, lossRate: 5 }];
  plan.otherCosts = [{ amount: 0.075 }];
  // (5.53 + 1.05 + 7.345 + 0.075) × 1.15 = 16.10
  assert.equal(calculatePriceVersionMetrics(plan).finalGarmentPrice, 16.1);
  plan.otherCosts[0].amount = 0.0749999999999999;
  assert.equal(calculatePriceVersionMetrics(plan).finalGarmentPrice, 16);
});

test("页面、列表和新确认的系统报价一致，客户实际确认数值及原记录保留", () => {
  const { quote, revision, plan } = example();
  for (const [offset, expected] of [[undefined, "25.3"], ["-0.03", "25.27"], ["0", "25.30"]]) {
    plan.pricingParameters.fxOffset = offset;
    const label = "¥" + expected;
    assert.equal(createQuoteMetricsViewModel(plan).find(item => item.key === "garment").value, label);
    assert.equal(quoteListColumnDefinitionMap.garmentPrice.value(quote, plan), label);
    assert.equal(summarizeGarmentPrices(revision), label);
    const saved = applyCustomerConfirmation(quote, plan.id, 22, 24.98, "").revisions[0].priceVersions[0];
    assert.equal(saved.confirmation.quotedGarmentPrice, Number(expected));
    assert.equal(saved.confirmation.confirmedGarmentPrice, 24.98);
    assert.equal(plan.confirmation, null);
  }
});

test("离线偏差核查只读指定文件，默认只输出统计，明细以序号定位", t => {
  const { quote, revision, plan } = example();
  const fx = structuredClone(plan);
  fx.id = "fx";
  fx.pricingParameters.fxOffset = "0";
  revision.priceVersions.push(fx);
  const dir = mkdtempSync(join(tmpdir(), "quote-price-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "input.json");
  const content = JSON.stringify([quoteSnapshotFromBrowser(quote)]);
  writeFileSync(path, content);
  const run = (...args) => spawnSync(process.execPath, ["--import", "tsx", "scripts/quote-price-accuracy-audit.ts", ...args], { encoding: "utf8" });
  const report = run("--input", path);
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(JSON.parse(report.stdout), { quotes: 1, checked: 1, differences: 1, skippedProcessing: 0, skippedFx: 1, incomplete: 0 });
  const details = run("--input", path, "--details");
  assert.equal(details.status, 0, details.stderr);
  assert.doesNotMatch(details.stdout, /private-id|private-code/);
  assert.deepEqual(JSON.parse(details.stdout).findings, [{ quote: 1, revision: 1, plan: 1, previous: 25.2, corrected: 25.3 }]);
  assert.equal(readFileSync(path, "utf8"), content);
  assert.notEqual(run("--input", path, "--write").status, 0);
});
