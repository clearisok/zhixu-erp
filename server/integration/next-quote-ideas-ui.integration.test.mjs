import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import art from "../../scripts/next-local/art.cjs";
import { createQuoteRepository } from "../quotes/repository.ts";
import { createQuoteDraft } from "../../features/quote-center/model/quote-view-model.ts";
import { createEstimateCostFromRevision } from "../../features/quote-center/model/estimate-cost.ts";
import { quoteSnapshotFromBrowser } from "../quotes/model.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

const detail = id => "/quote-center/detail?id=" + id;
const button = text => `[...document.querySelectorAll('button')].find(b=>b.offsetWidth && b.textContent.trim()===${JSON.stringify(text)})`;
const resize = (command, width) => command("Emulation.setDeviceMetricsOverride", {
  width, height: width < 700 ? 844 : 960, deviceScaleFactor: 1, mobile: width < 700,
});

test("Next style paste shares concurrent reads, commits one replacement and retains both files", { timeout: 80000 }, async t => {
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query(`INSERT INTO app_role_permissions VALUES ('drill-finance','quote.edit'),
    ('drill-finance','quote.cost.edit'),('drill-finance','quote.create'),('drill-finance','quote.delete')`);
  const repo = createQuoteRepository(f.pool);
  const id = "DR-992";
  const before = await repo.getById(id);
  const current = record => record.quote.revisions.find(r => r.revisionId === record.quote.defaultRevisionId);
  const original = current(before);
  assert.ok(original.styleImageAttachmentId && original.priceVersions.length === 2);
  const png = await sharp(await art(4)).resize(642, 761).png().toBuffer();
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, screen, has, errors }) => {
    await resize(command,1440);
    await login("finance");
    const script = await command("Page.addScriptToEvaluateOnNewDocument",{source:`(()=>{
      const original=window.fetch;
      window.fetch = async (input, init) => {
        const url=new URL(input.url??input,location.href);
        if (window.images && url.pathname.includes('/attachments')) {
          if(init?.method==='POST') {
            images.posts++;
            await new Promise(resolve=>window.allowUpload=resolve);
          }
          if(init?.method==='PUT' && url.pathname.endsWith('style-image')) images.puts++;
          if (url.pathname.endsWith('/download')) {
            if (url.pathname.includes('/${original.styleImageAttachmentId}/')) window.oldImageReads++;
            else images.reads++;
            await new Promise(resolve=>setTimeout(resolve,650));
          }
        }
        return original(input,init);
      };
    })()`});
    await visit(detail(id));
    await command("Page.removeScriptToEvaluateOnNewDocument", {identifier:script.identifier});
    const image = "document.querySelector('.qc-style-image img')";
    const paste = "document.querySelector('.qc-style-paste-target')";
    await until(image + "?.naturalWidth===480 && !" + paste + "?.disabled && !!" + paste, "initial style");
    await evaluate(`(()=>{
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob("${png.toString("base64")}"), c=>c.charCodeAt(0))],"alternate.png",{type:"image/png"}));
      window.pasteStyle = () => {
        const target = document.querySelector('.qc-style-paste-target');
        target.focus();
        return !target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
      };
      window.oldImageReads=0;
      window.images = { posts:0, puts:0, reads:0 };
      window.started=performance.now();
      return [pasteStyle(),pasteStyle()];
    })()`).then(result=>assert.deepEqual(result,[true,false]));
    await until("images.posts===1 && typeof allowUpload==='function'","held upload");
    await has("正在保存款式图");
    assert.equal(await evaluate(image + ".naturalWidth"),480);
    await screen("w02-pending");
    await evaluate("new Promise(resolve=>setTimeout(()=>{window.released=performance.now();allowUpload();resolve(true)},500))");
    await until(image + "?.naturalWidth===642 && !" + paste + "?.disabled", "replacement ready");
    t.diagnostic(JSON.stringify(await evaluate("({oldImageReads,heldMs:Math.round(released-started),elapsedMs:Math.round(performance.now()-started),...images})")));
    assert.deepEqual(await evaluate("images"),{posts:1,puts:1,reads:1});
    await screen("w02-replaced");
    const showAttachments = () => evaluate("document.querySelector('#quote-section-attachments').scrollIntoView({block:'center',behavior:'instant'})");
    await showAttachments();
    await until("document.querySelectorAll('.qc-attachment-thumbnail img').length===2 && [...document.querySelectorAll('.qc-attachment-thumbnail img')].every(i=>i.naturalWidth>0)","both thumbnails");
    const after = await repo.getById(id);
    assert.equal(after.version,before.version+2);
    const revision = current(after);
    assert.notEqual(revision.styleImageAttachmentId, original.styleImageAttachmentId);
    assert.deepEqual(revision.imageAttachmentIds.slice().sort(),[...original.imageAttachmentIds,revision.styleImageAttachmentId].sort());
    await visit(detail(id));
    await until(image + "?.naturalWidth===642", "replacement persisted");
    await showAttachments();
    await until("document.querySelectorAll('.qc-attachment-thumbnail img').length===2 && [...document.querySelectorAll('.qc-attachment-thumbnail img')].every(i=>i.naturalWidth>0)", "old image retained");
    await screen("w02-attachments");
    assert.deepEqual(errors,[]);
  });
  const copy = await f.request("finance","quotes/"+id+"/lifecycle",{action:"copy",styleNo:"DR-INDEPENDENT",expectedVersion:before.version+2});
  const stored = await repo.getById(copy.quote.quote.id);
  const clone = current(stored);
  assert.deepEqual([clone.revisionLabel,stored.quote.revisions.length,clone.priceVersions.length],["V1",1,2]);
  assert.equal(clone.styleImageAttachmentId,null);
  assert.deepEqual(clone.imageAttachmentIds,[]);
  assert.deepEqual(clone.fileAttachmentIds,[]);
  assert.ok(clone.priceVersions.every(p=>p.confirmation===null));
  assert.equal(stored.quote.activeEstimateCost,null);
  assert.equal((await f.pool.query("SELECT count(*)::int n FROM sales_orders WHERE source_quote_id=$1",[stored.quote.id])).rows[0].n,0);
  await f.request("finance","quotes/"+stored.quote.id+"/lifecycle",{action:"delete",expectedVersion:stored.version});
  assert.ok((await f.pool.query("SELECT metadata->>'deletedAt' AS removed FROM quote_center_quotes WHERE id=$1",[stored.quote.id])).rows[0].removed);
  assert.equal(current(await repo.getById(id)).imageAttachmentIds.length,original.imageAttachmentIds.length+1);
});

test("Next distinguishes pre-markup unit cost, source estimate and per-plan targets under separate grants", { timeout: 80000 }, async t => {
  useLedger(t);
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query(`INSERT INTO app_role_permissions VALUES
    ('drill-finance','quote.edit'),('drill-finance','quote.cost.edit'),('drill-finance','estimate.view'),('drill-finance','estimate.edit'),
    ('drill-buyer','quote.view'),('drill-buyer','estimate.view'),('drill-planner','quote.view'),('drill-planner','quote.cost.view')`);
  const repo = createQuoteRepository(f.pool);
  const id = "JK-030";
  const quote = createQuoteDraft(id,"QT-DEMO-006","2026-12-20",{laborCurrency:"CNY",markupRate:5});
  const r = quote.revisions[0];
  const { quote: seed } = await repo.getById("JK-318");
  r.baseInfo = { ...seed.revisions[0].baseInfo, quoteStyleNo:id, styleName:"轻薄风衣" };
  Object.assign(r.priceVersions[0],{quantity:1000,labor:{value:30,description:"加工费"},fabrics:[],trims:[],otherCosts:[]});
  quote.activeEstimateCost = createEstimateCostFromRevision({
    quoteId:id, revision:r, id:id+"-estimate",generatedAt:"2026-12-20T06:00:00Z",generatedBy:"演练准备",
  });
  await repo.create(quoteSnapshotFromBrowser(quote));
  await withDeskBrowser(t, f, async ({command,evaluate,login,visit,until,has,screen,errors}) => {
    const select = async name => {
      const row = `[...document.querySelectorAll('.wb-quote')].find(b=>b.innerText.includes('${name}'))`;
      await until("!!"+row,"select "+name);
      await evaluate(row+".click()");
      await until(`document.querySelector('.wb-inspector h2')?.textContent==='${name}'`,"inspector");
    };
    const panel = "document.querySelector('.wb-inspector')";
    await resize(command,1440);
    for (const role of ["buyer","planner","finance"]) {
      await login(role);
      await visit("/quote-center");
      await select(id);
      if (role !== "buyer") await until("!!document.querySelector('.wp-prices')", "loaded plan amounts");
      const info = await evaluate(panel+".innerText");
      if (role!=="finance") {
        assert.doesNotMatch(info,/估算成本|目标价|31\.50/);
        assert.equal(info.includes("单件成本"),role==="planner");
        continue;
      }
      assert.match(info,/加成前单件成本\s*¥30\.00/);
      assert.match(info,/估算成本（含加成）\s*来源 V1 · 各方案内估\s*¥31\.50/);
      assert.match(info,/目标价 —/);
      await select("JK-318");
      await until("document.querySelector('.wb-feature img')?.naturalWidth>0 && !!document.querySelector('.wp-prices')","thumbnail and plans");
      assert.match(await evaluate(panel+".innerText"),/目标价 ¥68\.00/);
      // Thumbnails are released outside the viewport. Verify each seeded row while in view.
      for (const style of ["FX-670", "PT-042", "SK-222", "DR-992", "JK-318"]) {
        const row = `[...document.querySelectorAll('.wb-quote')].find(b=>b.querySelector('b')?.textContent==='${style}')`;
        await evaluate(row+".scrollIntoView({block:'center',behavior:'instant'})");
        await until(row+".querySelector('img')?.naturalWidth>0", "board image "+style);
      }
      await screen("w13-estimate");
      await select("DR-992");
      await until("!!document.querySelector('.wp-prices')", "confirmed plan rows");
      const prices = await evaluate(panel+".innerText");
      assert.match(prices,/¥109\.30/);
      assert.match(prices,/¥116\.50/);
      await screen("w14-slots");
      await resize(command,390);
      await screen("w13-mobile");
      await resize(command,1440);
      await evaluate(button("明细表")+".click()");
      await until("!!document.querySelector('.qc-list-estimate')","detail list");
      await has("¥31.50");
      const detailRow = await evaluate("[...document.querySelectorAll('tbody tr')].find(row=>row.innerText.includes('DR-992'))?.innerText");
      assert.match(detailRow, /¥109\.30\s*\/\s*¥116\.50/);
      await screen("w13-detail");
    }
    await visit("/quote-center?view=board");
    await select(id);
    await until("!!"+button("成本明细"), "estimate action");
    await evaluate(button("成本明细")+".click()");
    await until("document.querySelector('.pe-view')?.innerText.includes('31.50')","estimate amount");
    const centerMetrics = () => evaluate("document.querySelector('.pe-view').scrollIntoView({block:'center',behavior:'instant'})");
    await centerMetrics();
    await screen("w01-markup");
    await resize(command,390);
    await centerMetrics();
    await screen("w12-mobile");
    assert.deepEqual(errors,[]);
  });
});

test("Next missing trim usage selects the hidden line, explicit zero persists and save state follows", { timeout: 75000 }, async t => {
  const f = await startFulfillment(t, { withUi:true });
  await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-finance','quote.edit'),('drill-finance','quote.cost.edit')");
  const repo = createQuoteRepository(f.pool);
  const id = "SK-222";
  const before = await repo.getById(id);
  await withDeskBrowser(t,f,async({ command, login, visit, evaluate, has, until, screen, errors }) => {
    await resize(command,1440);
    await login("finance");
    await visit(detail(id));
    const selector = "#quote-section-trims .ws-entry:not([hidden]) .is-usage input";
    const field = "document.querySelector('" + selector + "')";
    const row = index => `document.querySelectorAll('#quote-section-trims [data-cost-key]')[${index}]`;
    const edit = async value => {
      await evaluate(`(()=>{
        const field = ${field};
        field.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(field,${JSON.stringify(value)});
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.blur();
      })()`);
    };
    await until("!!"+row(1)+" && !"+field+".disabled && !!"+button("已最新"),"two rows");
    await evaluate(row(1)+".click()");
    await until(row(1)+".ariaPressed==='true'", "second trim");
    await edit("");
    await until("!!"+button("保存草稿")+" && !"+button("保存草稿")+".disabled","unsaved");
    await evaluate(row(0)+".click()");
    await until(row(0)+".ariaPressed==='true'", "first trim");
    await evaluate(button("保存草稿")+".click()");
    await has("缺少数量/用量");
    await until("document.activeElement==="+field+" && "+row(1)+".ariaPressed==='true' && "+field+".value===''", "missing usage focused");
    await evaluate("document.querySelector('#quote-section-trims').scrollIntoView({block:'center',behavior:'instant'})");
    await screen("w05-missing");
    assert.equal((await repo.getById(id)).version,before.version);
    await edit("0");
    await evaluate(button("保存草稿")+".click()");
    await has("已最新");
    const saved = await repo.getById(id);
    assert.equal(saved.version,before.version+1);
    assert.equal(saved.quote.revisions[0].priceVersions[0].trims[1].usage,"0");
    assert.ok(await evaluate(button("已最新")+".disabled"));
    await screen("w06-current");
    assert.deepEqual(errors,[]);
  });
});

test("Next replacing one fabric adds a distinct master without overwriting the original", { timeout: 65000 }, async t => {
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query(`INSERT INTO app_role_permissions VALUES
    ('drill-finance','quote.edit'),('drill-finance','quote.cost.edit'),('drill-finance','settings.fabric.edit')`);
  const repo = createQuoteRepository(f.pool);
  const source = await repo.getById("SK-222");
  const id = source.quote.revisions[0].priceVersions[0].fabrics[0].sourceLibraryItemId;
  const original = async () => (await f.pool.query("SELECT * FROM quote_master_fabrics WHERE id=$1", [id])).rows[0];
  const before = await original();
  assert.equal(before.name, "斜纹布");
  await withDeskBrowser(t, f, async ({ command, login, visit, evaluate, until, has, screen, errors }) => {
    await resize(command, 1440);
    await login("finance");
    await visit(detail("SK-222"));
    const field = "[...document.querySelectorAll('#quote-section-fabrics .qc-fabric-compact-card .is-name input')].find(n=>n.offsetWidth)";
    const save = "[...document.querySelectorAll('#quote-section-fabrics button[title=保存到面料库]')].find(n=>n.offsetWidth)";
    await until(field + "?.value==='斜纹布' && !" + field + ".disabled", "editable linked fabric");
    await evaluate(`(() => {
      const field = ${field};
      field.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "水洗斜纹布");
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.blur();
      document.querySelector("#quote-section-fabrics").scrollIntoView({ block:"center", behavior:"instant" });
    })()`);
    await until(save + "?.getAttribute('aria-label')==='保存水洗斜纹布到面料库'", "new fabric ready");
    await evaluate(save + ".click()");
    await has("“水洗斜纹布”已存入面料库");
    await screen("w10-fabric");
    assert.deepEqual(await original(), before);
    const created = (await f.pool.query("SELECT id FROM quote_master_fabrics WHERE name='水洗斜纹布'")).rows;
    assert.equal(created.length, 1);
    assert.notEqual(created[0].id, id);
    assert.equal((await repo.getById("SK-222")).version, source.version);
    assert.deepEqual(errors, []);
  });
});

// These Next flows use the current ledger endpoints, including the price picker for comparisons.
function useLedger(t) {
  const previous = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = previous;
  });
}

test("Next quote lifecycle gives explicit choices for FX, copy, deletion and the default revision", { timeout: 85000 }, async t => {
  useLedger(t);
  const f = await startFulfillment(t, { withUi: true });
  for (const permission of ["quote.edit", "quote.cost.edit", "quote.create", "quote.delete",
    "quote.revision.view", "quote.revision.update", "settings.brand.edit",
    "quote.confirm", "quote.settings.edit", "commercial.sale.edit", "quote.order_price.adjust"]) {
    await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-finance',$1)", [permission]);
  }
  const repo = createQuoteRepository(f.pool);
  const source = await repo.getById("DR-992");
  const [first, second] = source.quote.revisions;
  assert.equal(source.quote.defaultRevisionId, second.revisionId);
  assert.ok(second.confirmationSummary.confirmedCount > 0);
  await withDeskBrowser(t, f, async ({ command, login, visit, evaluate, until, has, screen, errors }) => {
    const target = selector => "document.querySelector(" + JSON.stringify(selector) + ")";
    const click = async expression => {
      await until(expression + "?.offsetWidth>0 && !" + expression + ".disabled", expression);
      await evaluate(expression + ".click()");
    };
    const listMore = target(".ops-page-actions button[aria-label=更多报价操作]");
    const detailMore = target(".qc-quote-action-more button[aria-label=更多报价操作]");
    await resize(command, 1440);
    await login("finance");
    await visit("/quote-center");
    await click(listMore);
    await click(button("汇率事件"));
    await click(button("新增汇率调整"));
    const input = async (name, value) => {
      const field = target('input[aria-label^="' + name + '"]');
      await until(field + "?.offsetWidth>0", name);
      await evaluate("(()=>{const x=" + field +
        ";Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x," +
        JSON.stringify(value) + ");x.dispatchEvent(new Event('input',{bubbles:true}))})()");
    };
    await input("目标汇率", "6.25");
    await input("成衣交期起始日", "2026-01-01");
    await input("调价原因", "单款议价");
    const options = ".fx5-transfer input[aria-label^='选择 '][aria-label*='DR-992']";
    await until("document.querySelectorAll(" + JSON.stringify(options) + ").length>=2", "two price plans");
    await click(target(options + "[aria-label*='加厚款']"));
    await screen("w03-fx");
    await click(button("移入 1"));
    await has("逐行确认");
    await input("客人确认价", "28.55");
    await input("凭据编号", "PRICE-TEST-03");
    await click(target("input[aria-label^='确认提交 ']"));
    await click(button("预览影响"));
    await has("确认调价影响");
    const preview = "table[aria-label='本次选中的存量款'] tbody";
    assert.equal(await evaluate(target(preview) + ".rows.length"), 1);
    assert.ok(await evaluate(target(preview) + ".innerText.includes('加厚款')"));
    await screen("w03-preview");
    assert.equal((await repo.getById("DR-992")).version, source.version);

    await visit("/quote-center");
    await click(listMore);
    await click(button("复制报价"));
    await click(target("input[aria-label='选择 DR-992']"));
    await click(button("复制所选报价（选一张）"));
    await has("新款号");
    await evaluate(`(() => {
      const field = document.querySelector('[role=dialog] input.qc-control');
      field.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "DR-993");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await screen("w04-copy");
    await click(button("创建独立 V1"));
    await until("location.pathname.endsWith('/detail') && location.search.includes('id=')", "new quote route");
    await has("DR-993");
    const id = await evaluate("new URL(location.href).searchParams.get('id')");
    assert.notEqual(id, "DR-992");
    const copy = await repo.getById(id);
    assert.equal(copy.quote.revisions.length, 1);
    assert.equal(copy.quote.revisions[0].baseInfo.quoteStyleNo, "DR-993");
    assert.equal(copy.quote.revisions[0].priceVersions.length, second.priceVersions.length);
    assert.equal(copy.quote.revisions[0].confirmationSummary.confirmedCount, 0);
    assert.equal(copy.quote.activeEstimateCost, null);
    await click(detailMore);
    await click(button("删除报价"));
    await has("有客户确认或关联订单时不能删除");
    await screen("w09-delete");
    await click(button("取消"));
    assert.equal((await repo.getById(id)).version, copy.version);
    assert.equal((await repo.getById("DR-992")).version, source.version);

    await visit(detail("DR-992"));
    await click(detailMore);
    await until("!!"+button("报价版本"), "opened price-locked editor menu");
    assert.equal(await evaluate("!!"+button("删除报价")), false, "locked quotes cannot be deleted");
    await screen("w09-protected");
    await click(button("报价版本"));
    await click("[...document.querySelectorAll('.qc-revision-pill')].find(b=>b.innerText.includes('历史'))");
    await has("设为默认报价版本");
    await screen("w15-switch");
    await evaluate("window.confirm = message => message.includes('将 V1 设为默认报价版本')");
    await click(button("设为默认报价版本"));
    await until("document.readyState === 'complete' && !!document.querySelector('.qc-quote-action-more') && !document.querySelector('.qc-revision-picker')", "default revision restored");
    const restored = await repo.getById("DR-992");
    assert.equal(restored.quote.defaultRevisionId, first.revisionId);
    assert.equal(restored.quote.revisions.length, 2);
    assert.deepEqual(restored.quote.revisions[1].confirmationSummary, second.confirmationSummary);
    assert.deepEqual(errors, []);
  });
});

test("Next commercial actions retain the chosen plan, evidence and customer export boundaries", { timeout: 110000 }, async t => {
  useLedger(t);
  const f = await startFulfillment(t, { withUi:true });
  const permissions = ["quote.edit","quote.cost.edit","quote.revision.view","quote.confirm","quote.export",
    "commercial.sale.edit","commercial.labor.edit","settings.template.edit","quote.settings.edit","estimate.view","estimate.edit"];
  for (const permission of permissions) {
    await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-finance',$1)",[permission]);
  }
  await f.pool.query(`INSERT INTO app_role_permissions VALUES ('drill-buyer','quote.view'),
    ('drill-buyer','quote.cost.view'),('drill-buyer','quote.export'),('drill-buyer','commercial.sale.view'),
    ('drill-buyer','commercial.labor.view')`);
  const repo = createQuoteRepository(f.pool);
  const read = id => repo.getById(id);
  await withDeskBrowser(t,f,async({command, login, visit, evaluate, until, has, screen, errors}) => {
    const target = s => "document.querySelector(" + JSON.stringify(s) + ")";
    const click = async expression => {
      await until(expression+"?.offsetWidth>0 && !"+expression+".disabled", expression);
      await evaluate(expression+".click()");
    };
    const setValue = (expression,value) => evaluate(`(()=>{
      const field=${expression};
      field.focus();
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),"value").set.call(field,${JSON.stringify(value)});
      for (const event of ['input','change']) field.dispatchEvent(new Event(event,{bubbles:true}));
      field.blur();
    })()`);
    const more = action => click(target(".qc-quote-action-more button[aria-label=更多报价操作]")).then(()=>click(button(action)));
    const chosenPlans = "document.querySelectorAll('.qc-quote-export-form fieldset:not(:last-of-type) input:checked').length";
    const extras = "document.querySelectorAll('.qc-quote-export-form fieldset:last-of-type input:checked').length";
    await resize(command,1440);
    await login("finance");
    await visit("/quote-center");
    await click(target(".wn-compare"));
    for (const id of ["PT-042","DR-992"]) await click(target("input[aria-label='选择 "+id+"']"));
    await click(button("横向对比"));
    await until("document.querySelectorAll('.qc-comparison thead th').length===5","two styles, four plans");
    await until("!!document.querySelector('.qc-comparison .qc-cmp-line')","line comparison");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.qc-comparison .qc-cmp-line')].map(row=>row.querySelectorAll('.qc-cmp-material').length)"), [2,2,4,2,2]);
    assert.ok(await evaluate("[...document.querySelectorAll('.qc-cmp-line th')].every(n=>n.scrollWidth<=n.clientWidth+1)"));
    assert.ok(await evaluate("document.querySelector('.qc-cmp-scroll').scrollWidth<=document.querySelector('.qc-cmp-scroll').clientWidth+1"));
    await screen("w16-compare");

    await visit(detail("DR-992"));
    await more("导出报价");
    await click(target(".qc-quote-export-form details summary"));
    await has("校验并设为默认");
    assert.equal(await evaluate(target(".qc-quote-export-form details a")+".pathname"),"/api/v1/quotes/customer-template");
    assert.equal(await evaluate(extras),0);
    assert.ok(await evaluate(chosenPlans + ">0"));
    const templateField = target(".qc-quote-export-form details input[type=file]");
    assert.ok(await evaluate(templateField+".offsetWidth>180 && "+templateField+".offsetHeight>=32"));
    await screen("w08-template");
    await resize(command,390);
    await screen("w08-template-mobile");
    assert.ok(await evaluate(templateField+".getBoundingClientRect().right<=innerWidth && "+templateField+".offsetWidth>170"));
    await resize(command,1440);
    await click(target(".qc-quote-export-form fieldset:last-of-type input"));
    assert.equal(await evaluate(extras),1);
    await screen("w17-options");
    await click(button("取消"));
    await more("导出报价");
    await until("!!"+target(".qc-quote-export-form"),"export reset");
    assert.equal(await evaluate(extras),0);
    await click(button("取消"));

    const source = (await read("SK-222")).quote;
    const revision = source.revisions.find(r => r.revisionId === source.defaultRevisionId);
    for (const plan of revision.priceVersions) {
      const ref = { quoteId:"SK-222", revisionId:revision.revisionId, priceVersionId:plan.id };
      const cost = await f.request("finance","quotes/fx-event",{ action:"v5.planEstimate", ...ref });
      await f.request("finance","quotes/fx-event",{
        action:"v5.savePlanEstimate", ...ref, requestId:crypto.randomUUID(), expectedVersion:cost.version,
        priceId:cost.priceId, estimateVersion:cost.estimateVersion, values:cost.values,
      });
    }
    await visit(detail("SK-222"));
    const first = await read("SK-222");
    const step = label => `[...document.querySelectorAll('.qe-flow nav button')].find(b=>b.innerText.trim()==='${label}')`;
    await click(step("报价"));
    await until("!!document.querySelector('#quote-section-confirmation')", "reviewed quote ready to confirm");
    await click(button("客户确认"));
    const inputs = "document.querySelectorAll('[data-validation-anchor=confirmation-fields] input')";
    await until(inputs+".length>=4", "sale, labor, date and evidence");
    const labels = await evaluate(`[...${inputs}].slice(0,3).map(n=>n.closest('label,.qc-form-item')?.textContent)`);
    assert.match(labels[0],/成衣价格/);
    assert.match(labels[1],/确认工价/);
    assert.match(labels[2],/确认日期/);
    await setValue(inputs+"[0]","48.25");
    await setValue(inputs+"[1]","2.80");
    await setValue(inputs+"[2]","2026-12-07");
    const png = await sharp(await art(2)).resize(100).png().toBuffer();
    await evaluate(`(()=>{
      const data=new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob("${png.toString("base64")}"),c=>c.charCodeAt(0))],"proof.png",{type:"image/png"}));
      document.querySelector('.qc-proof').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    })()`);
    await until("document.querySelector('.qc-proof img')?.naturalWidth>0","pasted proof");
    await screen("w07-proof");
    await click(button("保存确认"));
    await until("!document.querySelector('.qc-proof')", "confirmed");
    const rec = (await f.pool.query(`SELECT revision_id,price_version_id,business_date::text AS date,
      recorded_at,actor_name,proof FROM quote_price_records WHERE quote_id='SK-222' AND kind='confirmation'`)).rows;
    assert.equal(rec.length,1);
    assert.equal(rec[0].revision_id,first.quote.defaultRevisionId);
    assert.equal(rec[0].price_version_id,first.quote.revisions[0].priceVersions[0].id);
    assert.equal(rec[0].date,"2026-12-07");
    assert.ok(rec[0].proof && rec[0].recorded_at && rec[0].actor_name);
    // The confirmed plan is locked. Read back its proof through the same authenticated history endpoint.
    const request = {action:"history",kind:"confirmation",quoteId:"SK-222",revisionId:rec[0].revision_id,priceVersionId:rec[0].price_version_id};
    const history = await f.request("finance","quotes/SK-222/price-records", request);
    const record = history.records.find(x=>x.date===rec[0].date);
    assert.ok(record?.proof);
    assert.deepEqual(Buffer.from(record.proof.split(",")[1],"base64"),png);
    assert.ok(await evaluate(`(async()=>{const img=new Image(); img.src=${JSON.stringify(record.proof)}; await img.decode();return img.naturalWidth>0})()`));

    const before = await read("PT-042");
    const current = x => x.quote.revisions.find(r=>r.revisionId===x.quote.defaultRevisionId);
    await visit(detail("PT-042"));
    await click(step("成本"));
    await click(button("成本设置"));
    const option = text => `[...document.querySelectorAll('.qc-pricing-preset-summary label')].find(n=>n.textContent.includes('${text}')).querySelector('input,select')`;
    await until("!!document.querySelector('.qc-pricing-preset-summary')", "pricing settings");
    await setValue(option("制作国家"),"越南");
    await setValue(option("USD/CNY"),"6.45");
    await setValue(option("成本加成率"),"7");
    if (!await evaluate(option("计入运费")+".checked")) await click(option("计入运费"));
    await setValue(option("运费（元"),"1.25");
    await screen("w11-pricing");
    await setValue(option("加工币种"),"CNY");
    assert.equal(await evaluate(option("加工币种")+".value"),"CNY");
    await click(button("完成"));
    await click(button("保存草稿"));
    await has("已最新");
    const saved = await read("PT-042");
    const pricing = current(saved).priceVersions[0].pricingParameters;
    assert.equal(pricing.manufacturingCountry,"越南");
    assert.equal(pricing.laborCurrency,"CNY");
    assert.equal(pricing.markupRate,"7");
    assert.equal(pricing.freightAmount,"1.25");
    assert.equal(pricing.includeFreight,true);
    assert.equal(pricing.usdCnyRate,"6.45");
    assert.deepEqual(current(saved).priceVersions[1],current(before).priceVersions[1]);
    assert.deepEqual(saved.quote.revisions[0],before.quote.revisions[0]);

    await login("buyer");
    await visit(detail("DR-992"));
    await more("导出报价");
    await until("!!document.querySelector('.qc-quote-export-form fieldset')","limited export");
    assert.equal(await evaluate("!!document.querySelector('.qc-quote-export-form details')"),false);
    await visit("/quote-center");
    await click(target(".wn-compare"));
    await has("对比需要报价成本、估算成本、销售价和工价查看权限");
    assert.ok(await evaluate(button("横向对比")+".disabled"));
    assert.deepEqual(errors,[]);
  });
});
