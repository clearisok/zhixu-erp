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
import { previewSaleAdjustment, commitSaleAdjustment } from "../sales-orders/sale-adjustment-service.js";
import JSZip from "jszip";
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
      pv.quantity = r === q.revisions[0] ? 9000 : 100;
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
  assert.notEqual(copy.quote.id, q.id);
  const persistedCopy = (await repo.getById(copy.quote.id))!.quote;
  assert.equal(persistedCopy.activeEstimateCost, null);
  assert.deepEqual(persistedCopy.estimateCostHistory, []);
  assert.equal(copy.quote.revisions.length, 1);
  assert.equal(copy.quote.revisions[0].priceVersions.length, 2);
  assert.ok(persistedCopy.revisions[0].priceVersions.every(plan => plan.confirmation === null));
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
  assert.equal(history[0].actor, actor.userName);
  assert.ok(history[0].time);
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
    note: "internal-proof-note-789",
    proof,
  };
  await assert.rejects(service.confirmationWorkflow(actor, q.id, { ...confirmation, proof: "invalid" }));
  await service.confirmationWorkflow(actor, q.id, confirmation);
  const evidence = (await priceRecords(pool, actor, q.id, { ...ref, kind: "confirmation", action: "history" }))[0];
  assert.equal(evidence.proof, proof);
  assert.equal(evidence.date, confirmation.businessDate);
  assert.equal(evidence.actor, actor.userName);
  assert.ok(evidence.time);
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
  const template = new ExcelJS.Workbook();
  await template.xlsx.load(Uint8Array.from(await templateBytes(pool)).buffer);
  template.worksheets[0].getRow(1).height = 37;
  const savedTemplate = Buffer.from(await template.xlsx.writeBuffer());
  await assert.rejects(setTemplate(pool, restricted, savedTemplate.toString("base64")), { status: 403 });
  await setTemplate(pool, actor, savedTemplate.toString("base64"));
  template.addWorksheet("Internal").state = "veryHidden";
  await assert.rejects(setTemplate(pool, actor, Buffer.from(await template.xlsx.writeBuffer()).toString("base64")));
  assert.deepEqual(await templateBytes(pool), savedTemplate);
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
  const order = async (revision: {revisionId: string; priceVersions: {id: string}[]} = r, black = 40, white = 60, planIndex: number | "split" = 0) => {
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
    const plans = planIndex === "split"
      ? { assignments: (await readPricingColors(pool, id)).map(color => ({
          colorId: color.id, priceVersionId: revision.priceVersions[color.colorName === "White" ? 1 : 0].id,
        })) }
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
  const unlinked = await fxEvent(pool, actor, { action: "preview", ...event }) as FxPreview;
  assert.deepEqual(unlinked.orders, []);
  const orderId = await order();
  await assert.rejects(fxEvent(pool, actor, { action: "apply", ...event, fingerprint: unlinked.fingerprint }), /重新预览/);
  // A real colour negotiation after preview must invalidate the whole FX event.
  const firstPreview = await fxEvent(pool, actor, { action: "preview", ...event }) as FxPreview;
  const lines = async () => (await readOrderCommercialState(pool, orderId)).current!.lines!;
  const white = (await lines()).find(line => line.colorName === "White");
  assert.ok(white?.colorId);
  const overrides = [{colorId: white.colorId, price: "28"}];
  const rule = {kind: "amount" as const, value: "0"};
  const change = (await previewSaleAdjustment(pool, actor, {rule, items:[{salesOrderId: orderId, overrides}]})).items[0];
  assert.ok(change.status === "ready");
  await commitSaleAdjustment(pool, actor, {requestId:randomUUID(), reason:"Synthetic white negotiation", rule,
    items:[{salesOrderId:orderId,expectedVersion:change.expectedVersion,fingerprint:change.fingerprint,overrides}]});
  const orderPrices = async () => (await lines()).map(l=>[l.colorName,Number(l.quantity),l.salePrice])
    .sort(([a],[b])=>String(a).localeCompare(String(b)));
  const amountInCents = async () => (await lines()).reduce((total,line)=>total+Number(line.quantity)*Math.round(Number(line.salePrice)*100),0);
  assert.deepEqual(await orderPrices(),[["Black",40,"29"],["White",60,"28"]]);
  assert.equal(await amountInCents(),284000);
  await assert.rejects(fxEvent(pool,actor,{...event,action:"apply",fingerprint:firstPreview.fingerprint}),/重新预览/);
  assert.equal((await repo.getById(q.id))!.version,2);
  assert.equal((await events()).length,0);
  assert.equal((await createQuoteMasterService(pool).resolveDefaults("missing-brand")).usdCnyRate,"6.7");
  const preview = (await fxEvent(pool, actor, { action: "preview", ...event })) as FxPreview;
  assert.equal(preview.changes[0].after, "29.55");
  assert.equal(preview.changes[0].adjusted, "28.55");
  assert.equal(preview.orders.length, 1);
  await assert.rejects(fxEvent(pool, actor, { ...event, action: "apply", fingerprint: "stale" }));
  assert.equal((await readOrderCommercialState(pool, orderId)).version, 2);
  const command = { ...event, action: "apply", fingerprint: preview.fingerprint };
  assert.equal((await events()).length,0);
  await fxEvent(pool, actor, command);
  await assert.rejects(fxEvent(pool, actor, command));
  const log=await events();
  assert.equal(log.length,1);
  assert.equal(log[0].changes[0].delta,"0.45");
  assert.equal(log[0].changes[0].oldRate,"6.7");
  assert.deepEqual(log[0].orders?.[0].lines.map(l=>[l.before,l.after]).sort(),[["28","27.55"],["29","28.55"]]);
  assert.equal(log[0].rate,"6.5");
  assert.deepEqual(await orderPrices(),[["Black",40,"28.55"],["White",60,"27.55"]]);
  assert.equal(await amountInCents(),279500);
  assert.equal((await readOrderCommercialState(pool,orderId)).version,3);
  assert.equal((await priceRecords(pool,actor,q.id,{...ref,kind:"confirmation",action:"history"}))[0].proof,proof);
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
  // Each version exports its own commercial facts, never the negotiated colour price.
  for (const [revision, quoted, confirmed] of [[updated.revisions[1],30,29],[updated.revisions[2],29.55,28.55]] as const) {
    const selected = {expectedVersion:3, revisionId:revision.revisionId, priceVersionIds:revision.priceVersions.map(p=>p.id)};
    const result=await exportService.generate(actor,q.id,selected);
    const archive = await JSZip.loadAsync(result.bytes);
    assert.ok(!Object.keys(archive.files).some(name=>/comments|embeddings|xl\/media\/[^/]|externalLinks/i.test(name)));
    for (const part of Object.values(archive.files)) {
      if (!part.name.endsWith(".xml")) continue;
      const xml=await part.async("string");
      assert.doesNotMatch(xml,/base64,|data:image|internal-proof-note-789|14\.9<|Synthetic white negotiation|activeEstimateCost|estimateCostHistory|29\.95<|29\.99<|27\.55</);
    }
    const workbook=new ExcelJS.Workbook();
    await workbook.xlsx.load(Uint8Array.from(result.bytes).buffer);
    assert.equal(workbook.worksheets.length,2);
    for (const [i,sheet] of workbook.worksheets.entries()) {
      assert.equal(sheet.state,"visible");
      const values:unknown[]=[];
      sheet.eachRow(row=>row.eachCell(cell=>{
        assert.ok(!cell.note);
        assert.ok(!cell.formula || !/29\.95|29\.99|27\.55|estimate|proof/i.test(cell.formula));
        values.push(cell.value);
      }));
      assert.ok(!values.includes(14.9));
      if (i===0) {
        assert.ok(values.includes(quoted),"quoted price in customer sheet");
        assert.ok(values.includes(confirmed),"confirmation in customer sheet");
      }
    }
  }
  await service.lifecycle(
    actor,
    q.id,
    { action: "default", revisionId: q.revisions[0].revisionId, expectedVersion: 3 },
    {},
  );
  const switched = (await repo.getById(q.id))!.quote;
  assert.equal(switched.defaultRevisionId, q.revisions[0].revisionId);
  assert.equal(await amountInCents(),279500,"selecting V1 never reprices a negotiated order");
  const alternatives = switched.revisions[0];
  assert.deepEqual(alternatives.priceVersions.map(plan => Number(plan.quantity)), [9000, 9000]);
  await assert.rejects(order(alternatives, 4000, 5000), /commercial_confirmation_required/);
  await service.confirmationWorkflow(actor, q.id, {
    ...confirmation, expectedVersion: 4, revisionId: alternatives.revisionId, priceVersionId: alternatives.priceVersions[0].id,
  });
  const adoptedId = await order(alternatives, 4000, 5000);
  const adopted = (await readOrderCommercialState(pool, adoptedId)).current!;
  assert.deepEqual(adopted.lines!.map(line => Number(line.quantity)).sort((a, b) => a - b), [4000, 5000]);
  assert.equal(adopted.lines!.reduce((sum, line) => sum + Number(line.quantity), 0), 9000);
  // Separate case: a second explicit order adopts the other plan. Both plans use the same revision.
  await service.confirmationWorkflow(actor, q.id, {
    ...confirmation, expectedVersion: 5, revisionId: alternatives.revisionId, priceVersionId: alternatives.priceVersions[1].id,
    confirmedGarmentPrice: "31",
  });
  const secondId = await order(alternatives, 20, 30, 1);
  const item = { id: q.id, version: 6 };
  const batch = {
    action: "preview", items: [item], rate: "6.4",
    lines: alternatives.priceVersions.map((plan, index) => ({
      ...item, plan: plan.id, brandVersion: 2, delta: index ? "0.3" : "0.2",
    })),
  };
  // V1 and V2 reuse the same plan ID. Only the current commercial source counts.
  assert.equal(alternatives.priceVersions[0].id, pv.id);
  const untouched = await readOrderCommercialState(pool, orderId);
  assert.notEqual(untouched.current!.revisionId, alternatives.revisionId);
  const one = await fxEvent(pool, actor, { ...batch, lines: batch.lines.slice(0, 1) }) as FxPreview;
  assert.deepEqual(one.orders.map(o => o.id), [adoptedId]);
  const multiple = await fxEvent(pool, actor, batch) as FxPreview;
  assert.deepEqual(multiple.orders.map(o => o.id).sort(), [adoptedId, secondId].sort());
  assert.deepEqual(multiple.orders.find(o => o.id === adoptedId)!.lines.map(line => line.after), ["28.8","28.8"]);
  assert.deepEqual(multiple.orders.find(o => o.id === secondId)!.lines.map(line => line.after), ["30.7","30.7"]);
  // Revoke the synthetic role's grant after preview. A stale actor must not bypass the database check.
  await pool.query("DELETE FROM app_role_permissions WHERE role_id='price-test' AND permission_key='quote.order_price.adjust'");
  await assert.rejects(fxEvent(pool, actor, { ...batch, action: "apply", fingerprint: multiple.fingerprint }), {status: 403});
  assert.equal((await repo.getById(q.id))!.version, 6);
  assert.equal(await amountInCents(), 279500);
  assert.equal((await readOrderCommercialState(pool, adoptedId)).version, 1);
  assert.equal((await readOrderCommercialState(pool, secondId)).version, 1);
  assert.equal((await events()).length, 1);
  assert.equal(switched.revisions.filter((v) => !v.readOnly).length, 1);

  await pool.query("INSERT INTO app_role_permissions VALUES('price-test','quote.order_price.adjust')");
  const apply = { ...batch, action: "apply", fingerprint: multiple.fingerprint };
  await assert.rejects(fxEvent(pool, actor, { ...apply, fingerprint: one.fingerprint }), /重新预览/);
  assert.equal((await events()).length, 1);
  const applied = await fxEvent(pool, actor, apply) as FxPreview;
  assert.deepEqual(applied.orders, multiple.orders);
  await assert.rejects(fxEvent(pool, actor, apply));
  const fxHistory = await events();
  assert.equal(fxHistory.length, 2);
  assert.deepEqual(fxHistory[0].orders, multiple.orders);
  assert.deepEqual(fxHistory[1], log[0]);
  for (const id of [adoptedId, secondId]) {
    const state = await readOrderCommercialState(pool, id);
    assert.equal(state.version, 2);
    assert.equal(state.current!.revisionId, alternatives.revisionId);
    assert.deepEqual(state.current!.lines!.map(l => l.salePrice), multiple.orders.find(o => o.id === id)!.lines.map(l => l.after));
  }
  assert.deepEqual(await readOrderCommercialState(pool, orderId), untouched);
  assert.equal(await amountInCents(), 279500);
  assert.equal((await pool.query('SELECT count(*)::int n FROM order_sale_adjustment_receipts WHERE sales_order_id=$1', [orderId])).rows[0].n, 2);

  const saved = (await pool.query("SELECT plan FROM quote_fx_events WHERE id=$1", [fxHistory[0].id])).rows[0];
  assert.deepEqual(saved.plan.sourceRevisions, [{ quoteId: q.id, revisionId: alternatives.revisionId }]);

  // A single commercial version may use both plans. Selecting only B must not
  // include A in the preview, the recorded impact, or the sale overrides.
  await service.lifecycle(actor, q.id, {
    action: "default", revisionId: alternatives.revisionId, expectedVersion: 7,
  }, {});
  const splitId = await order(alternatives, 15, 10, "split");
  const splitBefore = (await readOrderCommercialState(pool, splitId)).current!.lines!;
  const single = {
    action: "preview", items: [{ ...item, version: 8 }], rate: "6.3",
    lines: [{ ...batch.lines[1], version: 8, brandVersion: 3 }],
  };
  const byColor = await fxEvent(pool, actor, single) as FxPreview;
  assert.deepEqual(byColor.orders.map(o => o.id).sort(), [secondId, splitId].sort());
  const impact = byColor.orders.find(o => o.id === splitId)!;
  assert.deepEqual(impact.lines, [{ name: "White", before: "31", after: "30.7" }]);
  await fxEvent(pool, actor, { ...single, action: "apply", fingerprint: byColor.fingerprint });
  const splitAfter = (await readOrderCommercialState(pool, splitId)).current!.lines!;
  assert.deepEqual(splitAfter.find(l => l.colorName === "Black"), splitBefore.find(l => l.colorName === "Black"));
  assert.equal(splitAfter.find(l => l.colorName === "White")!.salePrice, "30.7");
  assert.deepEqual((await events())[0].orders, byColor.orders);
  assert.deepEqual(await readOrderCommercialState(pool, orderId), untouched);
  assert.equal((await readOrderCommercialState(pool, adoptedId)).version, 2);
});
