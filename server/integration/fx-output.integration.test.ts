import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { parseQuoteExportTemplateLayout } from "../../features/quote-center/export/quote-export-template-layout.js";
import { createCustomerExportService, parseCustomerExport } from "../quotes/customer-export.js";
import { generateCustomerBatch, parseCustomerBatch } from "../quotes/customer-batch-export.js";
import { compareQuotes, createInternalSummaryService } from "../quotes/internal-summary.js";
import { listQuoteSummaries } from "../quotes/list-summary.js";
import type { FxOutputGroup, FxOutput } from "../../features/quote-center/model/fx-ledger.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { createSyntheticQuoteFixture } from "./quote-fixture.js";
import { fxEvent } from "../quotes/fx.js";

async function readFileBook(data: Buffer) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
  return book;
}
test(
  "V5 output selects exact prices across revisions, denies stale picks and keeps customer worksheets private",
  { timeout: 120000 },
  async (t) => {
    const f = await ledgerFixture(t),
      { pool, actor, q, r, pv, repo } = f;
    const id = await f.order(),
      ops = ledgerOperations(f);
    const next = createSyntheticQuoteFixture("fx-extra");
    for (const rev of next.revisions) {
      rev.imageAttachmentIds = [];
      rev.fileAttachmentIds = [];
      rev.styleImageAttachmentId = null;
    }
    await repo.create(quoteSnapshotFromBrowser(next));
    await ops.publish(await ops.draft("6.50", "2026-12-01", "28.55"), [id]);
    await ops.publish(await ops.draft("6.30", "2027-01-01", "28.10"), []);
    const item = { quoteId: q.id, expectedVersion: 1 };
    const groups = await ops.run<FxOutputGroup[]>("outputs", { items: [item] });
    assert.equal(groups.length, 1);
    const rev = groups[0].revisions.find((e) => e.id === r.revisionId)!;
    const prices = rev.plans.find((p) => p.id === pv.id)!.prices;
    assert.equal(prices.length, 3);
    assert.doesNotMatch(JSON.stringify(groups), /Agreement No|evidence|cost|labor/i);
    const choose = (i: number): FxOutput => ({
      revisionId: rev.id,
      latest: rev.latest,
      choices: [{ priceVersionId: pv.id, priceId: prices[i].id, seq: prices[i].seq }],
    });
    const base = { expectedVersion: 1, revisionId: rev.id, priceVersionIds: [pv.id] };
    const exp = createCustomerExportService(pool, undefined);
    const file = (i: number) => exp.generate(actor, q.id, parseCustomerExport({ ...base, output: choose(i) }));
    await assert.rejects(exp.generate(actor, q.id, base), { code: "fx_output_required" });
    const forged = choose(1);
    forged.choices[0].seq++;
    await assert.rejects(exp.generate(actor, q.id, { ...base, output: forged }), { code: "fx_output_changed" });
    await assert.rejects(exp.generate(actor, q.id, { ...base, output: choose(1), fields: ["amounts"] }), {
      code: "fx_customer_fields",
    });
    const masked = { ...actor, permissions: actor.permissions.filter((p) => p !== "commercial.sale.view") };
    await assert.rejects(exp.generate(masked, q.id, { ...base, output: choose(1) }), { status: 403 });
    await assert.rejects(fxEvent(pool, masked, { action: "v5.outputs", items: [item] }), { status: 403 });
    const template = await readFileBook(await readFile("templates/quote-export-template-v1.xlsx"));
    const { summary } = parseQuoteExportTemplateLayout(template.worksheets[0]);
    const inspect = async (bytes: Buffer, i: number) => {
      const book = await readFileBook(bytes),
        sheet = book.worksheets[0];
      const cell = (c: { row: number; column: number }) => sheet.getCell(c.row, c.column).value;
      assert.match(sheet.getCell(1, 1).text, /成衣交期/);
      assert.ok(sheet.getCell(1, 1).text.includes(prices[i].rate));
      assert.ok(sheet.getCell(1, 1).text.includes(i === 0 ? "2026-12-01 前" : "2027-01-01"));
      assert.equal(cell(summary.customerConfirmedPrice), Number(prices[i].confirmed));
      assert.equal(cell(summary.garmentSellingPrice), Number(prices[i].quoted));
      for (const c of [summary.preMarkupTotal, summary.markupRate]) assert.equal(cell(c), null);
      assert.doesNotMatch(
        JSON.stringify(sheet.getSheetValues()),
        /Agreement No|Customer amendment|Synthetic basis|SYN-PRICE|14\.9/,
      );
    };
    await inspect((await file(1)).bytes, 1);
    await inspect((await file(0)).bytes, 0);
    const batch = await generateCustomerBatch(
      pool,
      undefined,
      actor,
      parseCustomerBatch({
        items: [
          { ...item, output: choose(2) },
          { quoteId: next.id, expectedVersion: 2 },
        ],
      }),
    );
    assert.equal(batch.report.success, 1, JSON.stringify(batch.report));
    assert.equal(batch.report.failed[0].index, 1);
    const zip = await JSZip.loadAsync(batch.bytes!);
    await inspect(await zip.file(/\.xlsx$/)[0].async("nodebuffer"), 2);
    const skipped = await generateCustomerBatch(pool, undefined, actor, [item]);
    assert.equal(skipped.report.failed[0].code, "fx_output_required");
    const compare = (output?: FxOutput) =>
      compareQuotes(pool, actor, {
        items: [
          { id: q.id, version: 1, output },
          { id: next.id, version: 1 },
        ],
      });
    await assert.rejects(compare(), { code: "fx_output_required" });
    const shown = await compare(choose(1));
    assert.match(shown[0].subtitle, /6\.5/);
    assert.ok(shown[0].cells.includes("¥28.55"), JSON.stringify(shown[0].cells));
    const other = await compare({ revisionId: q.revisions[0].revisionId, latest: 0, choices: [] });
    assert.ok(other[0].cells.includes("¥32.60"), JSON.stringify(other[0].cells));
    const summaryService = createInternalSummaryService(pool);
    const output = await summaryService.generate(actor, {
      items: [{ ...item, output: choose(2) }],
      rowMode: "price-version",
      columns: ["quantity", "confirmedGarment"],
      estimateColumns: [],
    });
    const s = await readFileBook(output.bytes);
    assert.match(JSON.stringify(s.worksheets[0].getSheetValues()), /28\.1/);
    const list = await listQuoteSummaries(pool, { limit: 25, offset: 0, columns: ["confirmedGarment"] }, actor);
    assert.equal(list.quotes.find((row) => row.id === q.id)?.fxCount, 2);
    await ops.publish(await ops.draft("6.10", "2027-02-01", "27.65"), []);
    await assert.rejects(file(1), { code: "fx_output_changed" });
    await assert.rejects(compare(choose(1)), { code: "fx_output_changed" });
  },
);
