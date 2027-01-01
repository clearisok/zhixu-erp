/**
 * node --import tsx scripts/quote-price-accuracy-audit.ts --input <file.json> [--details]
 * Accepts an offline ServerQuote[] projection or a standard Browser backup.
 * Compare calculations, never customer-agreed prices. Detail positions are 1-based.
 */
import { readFile } from "node:fs/promises";
import { projectForBrowser } from "../features/quote-center/model/exact-decimal-view.js";
import { nullablePriceVersionMetrics, quoteCostReady } from "../features/quote-center/model/quote-presentation.js";
import type { PriceVersion } from "../features/quote-center/model/quote-view-model.js";
import { previewHistoricalQuoteBackup } from "../server/quotes/historical-preview.js";
import { validateQuote, type ServerQuote } from "../server/quotes/model.js";

function snapshots(input: unknown): ServerQuote[] {
  if (Array.isArray(input)) return input;
  const backup = previewHistoricalQuoteBackup(input);
  if (backup.blockers.length) throw Error("Invalid backup");
  return backup.projection;
}

function audit(quotes: ServerQuote[], details: boolean) {
  const counts = { quotes: quotes.length, checked: 0, differences: 0, skippedProcessing: 0, skippedFx: 0, incomplete: 0 };
  const findings: Array<{ quote: number; revision: number; plan: number; previous: number; corrected: number }> = [];
  for (const [q, quote] of quotes.entries()) {
    validateQuote(quote);
    for (const [r, revision] of quote.revisions.entries()) {
      for (const [p, plan] of revision.priceVersions.entries()) {
        if (revision.baseInfo.quoteType === "processing") { counts.skippedProcessing++; continue; }
        if (revision.baseInfo.quoteType !== "distribution") throw Error("Invalid quote type");
        if (plan.pricingParameters.fxOffset !== undefined) { counts.skippedFx++; continue; }
        const { fabrics, trims, otherCosts, pricingParameters, labor } = plan;
        const inputs = projectForBrowser({ fabrics, trims, otherCosts, pricingParameters, labor }) as PriceVersion;
        if (!quoteCostReady(inputs)) { counts.incomplete++; continue; }
        const { garmentSellingPrice, finalGarmentPrice } = nullablePriceVersionMetrics(inputs);
        if (garmentSellingPrice === null || finalGarmentPrice === null) { counts.incomplete++; continue; }
        // Reproduce the former binary operation exclusively for this report.
        const previous = Math.trunc(garmentSellingPrice * 10) / 10;
        if (!Number.isFinite(previous)) throw Error("Invalid price");
        counts.checked++;
        if (previous !== finalGarmentPrice) {
          counts.differences++;
          if (details) findings.push({ quote: q + 1, revision: r + 1, plan: p + 1, previous, corrected: finalGarmentPrice });
        }
      }
    }
  }
  return details ? { ...counts, findings } : counts;
}

try {
  const [option, path, flag, ...rest] = process.argv.slice(2);
  if (option !== "--input" || !path || (flag !== undefined && flag !== "--details") || rest.length)
    throw Error("Explicit input required");
  const input = JSON.parse(await readFile(path, "utf8")) as unknown;
  process.stdout.write(JSON.stringify(audit(snapshots(input), flag === "--details")) + "\n");
} catch {
  process.stderr.write("quote_price_audit_failed: supply --input <ServerQuote[] or standard backup JSON> [--details]\n");
  process.exitCode = 1;
}
