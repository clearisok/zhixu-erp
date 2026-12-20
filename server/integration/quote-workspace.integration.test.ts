import assert from "node:assert/strict";
import test from "node:test";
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
import { readOrderCommercialState } from "../sales-orders/commercial-version-service.js";
import { createQuoteMasterService } from "../quote-masters/service.js";
import { estimateCostTotal } from "../../features/quote-center/model/estimate-cost.js";
import { type FxHistory, type FxBrand,type FxCandidate } from "../../features/quote-center/model/fx.js";
import { fxEvent } from "../quotes/fx.js";
import { suggestedReduction, type FxPreview } from "../../features/quote-center/model/fx.js";
import { createTrustedQuoteService } from "../quotes/service.js";
import { priceRecords } from "../quotes/price-records.js";
import { setTemplate, templateBytes } from "../quotes/customer-template.js";
import { createCustomerExportService } from "../quotes/customer-export.js";
import { compareQuotes } from "../quotes/internal-summary.js";
import { listQuoteSummaries } from "../quotes/list-summary.js";
import ExcelJS from "exceljs";

test("Junto workspace lifecycle, evidence, export, FX and linked order", { timeout: 180000 }, async (t) => {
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
      pv.quantity = 100;
      pv.fabrics = [];
      pv.trims = [];
      pv.labor.value = 2;
      pv.pricingParameters.laborCurrency = "USD";
      pv.pricingParameters.usdCnyRate = 6.7;
      pv.otherCosts[0].amount = 14.9;
    }
  }
  const r = q.revisions[1],
    pv = r.priceVersions[0];
  const estimate = structuredClone(q.activeEstimateCost!);
  estimate.trims = [];
  estimate.fabrics = [];
  estimate.otherCosts = [];
  estimate.labor.value = 30;
  estimate.pricingParameters.laborCurrency = "CNY";
  estimate.pricingParameters.markupRate = 5;
  assert.equal(estimateCostTotal(estimate), 31.5);
  const repo = createQuoteRepository(pool);
  const service = createTrustedQuoteService(pool);
  await repo.create(quoteSnapshotFromBrowser(q));
  const restricted = { ...actor, permissions: ["quote.view"] as TrustedIdentity["permissions"] };
  await assert.rejects(
    service.lifecycle(restricted, q.id, { action: "copy", styleNo: "not-allowed", expectedVersion: 1 }, {}),
  );
  await assert.rejects(service.lifecycle(restricted, q.id, { action: "delete", expectedVersion: 1 }, {}));
  await assert.rejects(
    service.lifecycle(
      restricted,
      q.id,
      { action: "default", revisionId: q.revisions[0].revisionId, expectedVersion: 1 },
      {},
    ),
  );
  const copy = await service.lifecycle(actor, q.id, { action: "copy", styleNo: "copy", expectedVersion: 1 }, {});
  assert.equal(copy.quote.revisions.length, 1);
  assert.equal(copy.quote.revisions[0].priceVersions.length, 2);
  assert.equal((await repo.getById(copy.quote.id))!.quote.revisions[0].priceVersions[0].confirmation, null);
  assert.equal(copy.quote.revisions[0].styleImageAttachmentId, null);
  await assert.rejects(service.lifecycle(actor, q.id, { action: "delete", expectedVersion: 1 }, {}));
  await assert.rejects(service.lifecycle(actor, q.id, { action: "copy", styleNo: " COPY ", expectedVersion: 1 }, {}));
  const incomplete = (await repo.getById(q.id))!.quote;
  incomplete.revisions[1].priceVersions[0].trims = [
    {
      ...incomplete.revisions[0].priceVersions[0].trims[0],
      id: "blank",
      usage: null,
    } as (typeof incomplete.revisions)[1]["priceVersions"][0]["trims"][0],
  ];
  await assert.rejects(service.saveAggregate(actor, incomplete, 1), /补齐辅料用量/);
  const ref = { revisionId: r.revisionId, priceVersionId: pv.id };
  const target = { ...ref, kind: "target", action: "save", target: "29.99", previousId: null, expectedVersion: 1 };
  await assert.rejects(priceRecords(pool, restricted, q.id, target));
  const history = await priceRecords(pool, actor, q.id, target);
  await assert.rejects(priceRecords(pool, actor, q.id, target));
  assert.equal(
    (await priceRecords(pool, actor, q.id, { ...target, target: "29.95", previousId: history[0].id })).length,
    2,
  );
  const proof =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const confirmation = {
    action: "confirmation.save" as const,
    ...ref,
    expectedVersion: 1,
    confirmedGarmentPrice: "29",
    confirmedLaborPrice: "2",
    businessDate: "2026-12-12",
    note: "",
    proof,
  };
  await assert.rejects(service.confirmationWorkflow(actor, q.id, { ...confirmation, proof: "invalid" }));
  await service.confirmationWorkflow(actor, q.id, confirmation);
  assert.equal(
    (await priceRecords(pool, actor, q.id, { ...ref, kind: "confirmation", action: "history" }))[0].proof,
    proof,
  );
  assert.equal(
    (await listQuoteSummaries(pool, { limit: 5, offset: 0, columns: ["confirmedGarment"] }, actor)).quotes.find(
      (v) => v.id === q.id,
    )?.plans?.[0].target,
    "29.95",
  );
  assert.equal(
    (
      await compareQuotes(pool, actor, {
        items: [
          { id: q.id, version: 2 },
          { id: copy.quote.id, version: 1 },
        ],
      })
    ).length,
    4,
  );
  await service.lifecycle(actor, copy.quote.id, { action: "delete", expectedVersion: 1 }, {});
  assert.equal(await repo.getById(copy.quote.id), null);
  await assert.rejects(setTemplate(pool, actor, "invalid"));
  await setTemplate(pool, actor, (await templateBytes(pool)).toString("base64"));
  const exportService = createCustomerExportService(pool);
  const excel = await exportService.generate(actor, q.id, {
    expectedVersion: 2,
    revisionId: r.revisionId,
    priceVersionIds: [pv.id],
  });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(excel.bytes).buffer);
  const cells: unknown[] = [];
  book.worksheets[0].eachRow((row) => row.eachCell((cell) => cells.push(cell.value)));
  assert.ok(cells.includes(29));
  assert.ok(!cells.includes(14.9));
  assert.ok(!cells.includes(29.95));
  let n = 0;
  const order = async (adopt = true) => {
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
          contractDeliveryDate: "2026-12-01",
          styleNo: "Synthetic",
          companyNameSnapshot: "Synthetic",
          customerNameSnapshot: "Synthetic",
          brandNameSnapshot: "Synthetic",
          quantity: 100,
          sourceHash: "HASH-" + i,
          fetchedAt: "2026-10-17T00:00:00Z",
        },
        colors: [
          { sourceLineIdentity: "black", colorName: "Black", quantity: 40, deliveryDate: null, sourceHash: "black" },
          { sourceLineIdentity: "white", colorName: "White", quantity: 60, deliveryDate: null, sourceHash: "white" },
        ],
      })
    ).salesOrder.id;
    if (!adopt) return id;
    const selection = { kind: "quote", quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id },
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
  const fullExcel = await exportService.generate(actor, q.id, {
    expectedVersion: 2,
    revisionId: r.revisionId,
    priceVersionIds: [pv.id],
    fields: ["unitPrices", "amounts", "labor", "markup"],
  });
  const detailed = new ExcelJS.Workbook();
  await detailed.xlsx.load(Uint8Array.from(fullExcel.bytes).buffer);
  const detailedValues: unknown[] = [];
  detailed.worksheets[0].eachRow((row) => row.eachCell((cell) => detailedValues.push(cell.value)));
  assert.ok(detailedValues.includes(14.9));
  const orderId = await order();
  await assert.rejects(fxEvent(pool, restricted, { action:"history" }));
  const brands=await fxEvent(pool,actor,{action:"brands"}) as FxBrand[];
  assert.deepEqual(brands.map(v=>v.id),["missing-brand"]);
  const lookup=async(brandIds:string[],search:string)=>(await fxEvent(pool,actor,{action:"search",brandIds,search}) as {rows:FxCandidate[]}).rows;
  await assert.rejects(lookup([],"sample"));
  assert.equal((await lookup(["other"],"sample")).length,0);
  assert.equal((await lookup(["missing-brand"],"%")).length,0);
  assert.deepEqual((await lookup(["missing-brand"],"SAmP")).map(v=>v.id),[q.id]);
  const events=async()=>(await fxEvent(pool,actor,{action:"history"}) as {rows:FxHistory[]}).rows;
  assert.equal((await events()).length,0);
  const items = [{ id: q.id, version: 2 }];
  assert.equal(suggestedReduction("2", "6.7", "6.5"), "0.45");
  assert.equal(suggestedReduction("2", "6.5", "6.7"), "-0.45");
  const event = { items, rate: "6.5", lines: [{ ...items[0], brandVersion: 1, plan: pv.id, delta: "0.45" }] };
  const preview = (await fxEvent(pool, actor, { action: "preview", ...event })) as FxPreview;
  assert.equal(preview.changes[0].after, "29.55");
  assert.equal(preview.changes[0].adjusted, "28.55");
  assert.equal(preview.orders.length, 1);
  await assert.rejects(fxEvent(pool, actor, { ...event, action: "apply", fingerprint: "stale" }));
  assert.equal((await readOrderCommercialState(pool, orderId)).version, 1);
  const command = { ...event, action: "apply", fingerprint: preview.fingerprint };
  assert.equal((await events()).length,0);
  await fxEvent(pool, actor, command);
  await assert.rejects(fxEvent(pool, actor, command));
  const log=await events();
  assert.equal(log.length,1);
  assert.equal(log[0].changes[0].delta,"0.45");
  assert.equal(log[0].changes[0].oldRate,"6.7");
  assert.equal(log[0].orders?.[0].lines[0].after,"28.55");
  assert.equal(log[0].rate,"6.5");
  assert.equal((await readOrderCommercialState(pool, orderId)).current!.lines![0].salePrice, "28.55");
  assert.equal((await createQuoteMasterService(pool).resolveDefaults("missing-brand")).usdCnyRate, "6.5");
  const adjustedList = await listQuoteSummaries(
    pool,
    { limit: 10, offset: 0, columns: ["garmentPrice", "confirmedGarment"] },
    actor,
  );
  assert.match(adjustedList.quotes[0].business!.garmentPrice!.display, /29\.55/);
  const updated = (await repo.getById(q.id))!.quote;
  assert.equal(updated.revisions[1].priceVersions[0].confirmation!.confirmedGarmentPrice, "29");
  assert.equal(updated.revisions[2].priceVersions[0].confirmation!.confirmedGarmentPrice, "28.55");
  assert.equal(updated.revisions[2].priceVersions[1].pricingParameters.usdCnyRate, "6.7");
  assert.equal(updated.revisions[2].note, "汇率调整6.7➡️6.5");
  await service.lifecycle(
    actor,
    q.id,
    { action: "default", revisionId: q.revisions[0].revisionId, expectedVersion: 3 },
    {},
  );
  const switched = (await repo.getById(q.id))!.quote;
  assert.equal(switched.defaultRevisionId, q.revisions[0].revisionId);
  assert.equal(switched.revisions.filter((v) => !v.readOnly).length, 1);
});
