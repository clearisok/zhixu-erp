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
      const info = await evaluate(panel+".innerText");
      if (role!=="finance") {
        assert.doesNotMatch(info,/估算成本|目标价|31\.50/);
        assert.equal(info.includes("单件成本"),role==="planner");
        continue;
      }
      assert.match(info,/加成前单件成本\s*¥30\.00/);
      assert.match(info,/估算成本（含加成）\s*来源 V1\s*¥31\.50/);
      assert.match(info,/目标价 —/);
      await select("JK-318");
      await until("document.querySelector('.wb-feature img')?.naturalWidth>0","thumbnail");
      assert.match(await evaluate(panel+".innerText"),/目标价 ¥68\.00/);
      await until("document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.naturalWidth>0)", "board images");
      await screen("w13-estimate");
      await select("DR-992");
      assert.ok(await evaluate(panel+".innerText.includes('¥109.30 / ¥116.50')"));
      await screen("w14-slots");
      await resize(command,390);
      await screen("w13-mobile");
      await resize(command,1440);
      await evaluate(button("明细表")+".click()");
      await until("!!document.querySelector('.qc-list-estimate')","detail list");
      await has("¥31.50");
      await screen("w13-detail");
    }
    await visit(detail(id));
    await until("!!"+button("成本版本"), "estimate action");
    await evaluate(button("成本版本")+".click()");
    await until("document.querySelector('.qc-estimate-metrics .total')?.innerText.includes('31.50')","estimate amount");
    const centerMetrics = () => evaluate("document.querySelector('.qc-estimate-metrics').scrollIntoView({block:'center',behavior:'instant'})");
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
    await has("请先补齐 1 条辅料用量");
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

test("Next commercial actions retain the chosen plan, evidence and customer export boundaries", { timeout: 110000 }, async t => {
  const f = await startFulfillment(t, { withUi:true });
  const permissions = ["quote.edit","quote.cost.edit","quote.revision.view","quote.confirm","quote.export",
    "commercial.sale.edit","commercial.labor.edit","settings.template.edit","quote.settings.edit","estimate.view"];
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

    await visit(detail("SK-222"));
    const first = await read("SK-222");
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
    await visit(detail("SK-222"));
    await click(button("客户确认"));
    await click(button("查看历次确认日期和凭证"));
    await has("查看凭证");
    await click(target("[data-validation-anchor=confirmation-fields] details summary"));
    await until("document.querySelector('img[alt=价格凭证]')?.naturalWidth>0","readback proof");
    await screen("w07-history");
    await click(button("取消"));

    const before = await read("PT-042");
    const current = x => x.quote.revisions.find(r=>r.revisionId===x.quote.defaultRevisionId);
    await visit(detail("PT-042"));
    await more("报价设置");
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
