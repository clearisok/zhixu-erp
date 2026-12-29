import assert from "node:assert/strict";
import test from "node:test";
import { createSyntheticQuoteFixture } from "./quote-fixture.ts";
import { quoteSnapshotFromBrowser } from "../quotes/model.ts";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next cost selection survives pending, committed and conflicted saves, with rate next to labor", { timeout: 100000 }, async t => {
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query(`INSERT INTO app_role_permissions VALUES
    ('drill-finance','quote.edit'),('drill-finance','quote.cost.edit'),
    ('drill-buyer','quote.view'),('drill-buyer','quote.cost.view')`);
  const repo = createQuoteRepository(f.pool);
  const id = "SK-222";
  const { quote, version } = await repo.getById(id);
  const pv = quote.revisions[0].priceVersions[0];
  pv.fabrics.push({ ...pv.fabrics[0], id: "lining", lineGroupId: "lining",
    name: "轻薄里布", sourceLibraryItemId: null, segmentLengthCm: "65", unitPrice: "8" });
  const saved = await repo.save(quote, version);
  for (const [type, currency] of [["distribution", "CNY"], ["processing", "USD"]]) {
    const example = createSyntheticQuoteFixture("labor-" + currency, type);
    for (const revision of example.revisions) {
      revision.imageAttachmentIds = [];
      revision.fileAttachmentIds = [];
      revision.styleImageAttachmentId = null;
      revision.garmentMedia = [];
      for (const plan of revision.priceVersions) plan.pricingParameters.laborCurrency = currency;
    }
    await repo.create(quoteSnapshotFromBrowser(example));
  }
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
    const size = width => command("Emulation.setDeviceMetricsOverride",
      { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 700 });
    const area = "document.querySelector('.ws-labor-converted')";
    const read = "document.querySelector('fieldset.qc-editor-surface')";
    const page = "/quote-center/detail?id=" + id;
    const btn = text => `[...document.querySelectorAll('button')].find(b=>b.offsetWidth && b.textContent.trim()===${JSON.stringify(text)})`;
    const measure = () => evaluate(`['fabrics','trims'].map(key=>{
      const box = document.querySelector('#quote-section-'+key);
      return {
        top: Math.round(box.getBoundingClientRect().top),
        chosen: box.querySelector('[aria-pressed=true][data-cost-key]')?.dataset.costKey,
        entries: [...box.querySelectorAll('.ws-entry')].filter(x=>x.offsetWidth).length,
        rows: [...box.querySelectorAll('[data-cost-key]')].filter(x=>x.offsetWidth).length
      };
    })`);
    const scroll = async section => {
      await screen(section + "-layout");
      await evaluate(`document.querySelector('#quote-section-${section}').scrollIntoView({block: '${section === "fabrics" ? "start" : "center"}', behavior:'instant'})`);
      await screen(section);
    };
    const edit = async value => {
      await evaluate(`(()=>{
        const el = ${area}.querySelector('label:last-child input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});
        el.dispatchEvent(new Event('input',{bubbles:true}));
      })()`);
      await until(`!!${btn("保存草稿")} && !${btn("保存草稿")}.disabled`, "dirty");
    };
    await size(1440);
    await login("buyer");
    await visit(page);
    await until(`${read}?.disabled`, "view-only account");
    for (const row of await measure()) {
      assert.equal(row.entries, 2);
      assert.equal(row.rows, 0);
    }
    await login("finance");
    for (const currency of ["CNY", "USD"]) {
      await visit("/quote-center/detail?id=labor-" + currency);
      await until("!!document.querySelector('.qc-labor-card .qc-labor-fields')", "non-converted " + currency);
      assert.equal(await evaluate("!!" + area), false);
    }
    await visit(page);
    await until(`${read}?.disabled===false && !!${area}`, "editable quote");
    await scroll("labor");
    assert.deepEqual(await evaluate(`[...${area}.querySelectorAll('output')].map(x=>x.value)`), ["6.70","¥17.41"]);
    assert.equal(await evaluate(`new Set([...${area}.children].map(x=>x.offsetTop)).size`), 1);
    await screen("w21-labor");
    await size(390);
    await scroll("labor");
    assert.ok(await evaluate(`${area}.scrollWidth<=${area}.clientWidth+1`));
    await screen("w21-labor-mobile");
    assert.ok(await evaluate(`${area}.getBoundingClientRect().top > 190 && ${area}.getBoundingClientRect().bottom < innerHeight`));
    await size(1440);
    await evaluate(`for(const s of ['fabrics','trims']) document.querySelector('#quote-section-'+s+' .ws-rows button:nth-child(2)').click()`);
    await edit("车缝与整烫，含里布");
    await scroll("fabrics");
    await screen("w20-draft");
    const initial = await measure();
    assert.equal(initial[0].chosen,"lining");
    assert.equal(initial[1].chosen,id+"-pack");
    for (const row of initial) {
      assert.equal(row.entries,1);
      assert.equal(row.rows,2);
    }
    await evaluate("document.querySelector('[aria-label=用户菜单]').click()");
    await until("!!" + btn("退出登录"), "account menu");
    await evaluate(btn("退出登录") + ".click()");
    await has("放弃并退出");
    await has("保存并退出");
    await screen("w26-dirty");
    await evaluate(btn("继续编辑") + ".click()");
    await until("!" + btn("放弃并退出"), "continue editing");
    assert.equal(await evaluate(area + ".querySelector('label:last-child input').value"), "车缝与整烫，含里布");
    assert.deepEqual(await measure(), initial);
    // Keep the real PUT pending on an isolated row, without simulating the saving UI.
    const gate = await f.pool.connect();
    try {
      await gate.query("BEGIN");
      await gate.query("SELECT version FROM quote_center_quotes WHERE id=$1 FOR UPDATE", [id]);
      await evaluate(btn("保存草稿") + ".click()");
      await until(`!${read}.disabled && ${btn("处理中…")}?.disabled`, "draft can still be edited while a second save is blocked");
      await evaluate(btn("处理中…") + ".click()");
      await screen("w20-saving");
      assert.deepEqual(await measure(), initial);
    } finally {
      await gate.query("ROLLBACK");
      gate.release();
    }
    await has("已最新");
    await screen("w20-saved");
    assert.deepEqual(await measure(), initial);
    const current = await repo.getById(id);
    assert.equal(current.version, saved.version + 1);
    assert.equal(current.quote.revisions[0].priceVersions[0].labor.description, "车缝与整烫，含里布");
    // Trigger a real optimistic-version conflict, keeping the local draft locked for review.
    await repo.save(current.quote, current.version);
    await edit("本地待核对");
    await evaluate(btn("保存草稿") + ".click()");
    await has("待核对");
    await has("HTTP 409");
    assert.ok(await evaluate(`${read}.disabled && ${area}.querySelector('label:last-child input').value==='本地待核对'`));
    assert.deepEqual((await measure()).map(x => [x.chosen,x.entries,x.rows]), initial.map(x => [x.chosen,x.entries,x.rows]));
    assert.equal((await repo.getById(id)).version, current.version + 1);
    assert.deepEqual(errors, []);
  });
});
