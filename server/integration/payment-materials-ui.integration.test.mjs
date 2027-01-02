import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { isolatedTools, missing, runtime, source } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";

test("payment materials · one click, two verified files, invalidation and upload return",
  {skip: missing, timeout: 160000}, async t => {
    const f = await startFulfillment(t, {withUi:true});
    const actor = (await f.request("finance","auth/me")).user.id;
    const audience = new Set([actor]);
    const grants = {edgeUploadUsers:audience,edgeReviewUsers:audience};
    const tools = await isolatedTools(t, {...grants, transport:"toolbox-edge-fixture.py"});
    const scenario = join(tools.storage,actor,"offline-scenario");
    const fault = async value => value ? writeFile(scenario,value) : rm(scenario,{force:true});
    const bind = async () => {
      tools.advance();
      const rec = await tools.port(actor,{action:"save", username:"sample-one",
        password:randomUUID(), consent:true, revision:(await tools.port(actor,{action:"view"})).revision});
      assert.ok(rec.connected);
    };
    await bind();
    const origin = await f.serve("enabled", {...await syntheticEdition(f.pool), personalAccount:tools.port}, {
      ...grants, site:createToolSite(source,"dist/client",tools.socket,"intranet-simulation"),
      audience:{upload:audience,reconcile:audience}, enabled:new Set(["upload","plan","review"]),
    });
    await withDeskBrowser(t, {...f, origin, offlineToolbox:true},
      async ({command, evaluate, visit, login, errors, until, screen, has, temp}) => {
        const size = width => command("Emulation.setDeviceMetricsOverride",
          {width,height:width<600?900:960,deviceScaleFactor:1,mobile:width<600});
        const click = async selector => {
          const query = "document.querySelector(" + JSON.stringify(selector) + ")";
          await until(query+"?.offsetHeight>0 && !"+query+".disabled",selector);
          const point = await evaluate(`(()=>{const e=${query};e.scrollIntoView({block:"center"});
            const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
            return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`);
          assert.ok(point,selector);
          for (const type of ["mousePressed","mouseReleased"])
            await command("Input.dispatchMouseEvent", {type,...point,button:"left",clickCount:1});
        };
        const enter = async text => {
          await evaluate("document.querySelector('#paymentNumber').select()");
          await command("Input.insertText",{text});
          assert.equal(await evaluate("document.querySelector('#paymentNumber').value"),text);
        };
        const ready = () => has("下载付款资料");
        const noDownload = async () => {
          assert.equal(await evaluate("document.body.innerText.includes('下载付款资料')"),false);
        };
        const action = () => click("#paymentAction");
        const evidence = process.env.WEAVEOPS_DRILL_EVIDENCE === "1"
          ? await mkdtemp(join(tmpdir(),"pp-evidence-")) : null;
        // Repository evidence stops before the fixed legal entity from the locked template.
        // Full, unmodified screenshots and both saved PDFs stay with the local reviewer.
        const panel = async name => {
          if (!evidence) return;
          const height = await evaluate("Math.floor(document.querySelector('#paymentHeader').getBoundingClientRect().top-8)");
          const shot = await command("Page.captureScreenshot", {format:"png", clip:{x:0,y:0,width:1440,height,scale:1}});
          await writeFile(join(evidence,name+".png"),Buffer.from(shot.data,"base64"));
        };
        const downloads = join(temp,"documents");
        await mkdir(downloads);
        await command("Browser.setDownloadBehavior",{behavior:"allow", downloadPath:downloads});
        await size(1440);
        await login("finance");
        await visit("/toolbox");
        await until("!!document.querySelector('#tool-review')","available tools");
        await screen("payments-toolbox");
        assert.equal(await evaluate("document.querySelector('#tool-review').innerText.includes('付款资料核对')"),true);
        assert.equal(await evaluate("document.querySelector('#tool-review').pathname"),"/toolbox/reconcile");
        await click("#tool-review");
        let opened;
        for (let i=0;i<60 && !opened;i++) {
          const {targetInfos} = await command("Target.getTargets");
          opened = targetInfos.find(info=>info.url===origin+"/toolbox/reconcile");
          if (!opened) await delay(50);
        }
        assert.ok(opened);
        assert.equal(opened.canAccessOpener,false);
        await command("Target.closeTarget",{targetId:opened.targetId});
        await visit("/toolbox/reconcile");
        await until("location.pathname==='/toolbox/reconcile' && !!document.querySelector('#paymentForm')","PP page");
        await has("艾诺科已连接");
        assert.equal(await evaluate("document.querySelectorAll('#reviewForm,#reviewDraft,[type=file]').length"),0);
        assert.equal(await evaluate("document.querySelector('.wo-home').pathname"),"/toolbox");
        assert.equal(await evaluate("performance.getEntriesByType('resource').some(r=>r.name.includes('/toolbox/tasks/'))"),false);
        await screen("payments-start");
        await enter("PP0000001,PP0000002");
        await action();
        await has("请输入一个 PP");
        await noDownload();
        await fault("missing");
        await enter("PP0000002");
        await action();
        await has("合同实际附件为空");
        await has("尚无实际增值税发票号");
        await has("报表标记已上传，开票表单无实际附件");
        await has("实票尚未确认上传");
        await noDownload();
        await screen("payments-missing");
        await panel("payments-gaps");
        await click("#paymentUpload");
        let tab;
        for (let i=0;i<60 && !tab;i++) {
          const {targetInfos} = await command("Target.getTargets");
          tab = targetInfos.find(info=>info.url===origin+"/toolbox/upload");
          if (!tab) await delay(50);
        }
        assert.ok(tab);
        assert.equal(tab.canAccessOpener,false);
        await command("Target.closeTarget",{targetId:tab.targetId});
        await command("Page.bringToFront");
        await fault("complete");
        await action();
        await ready();
        await enter("PP00000001");
        await noDownload();
        await action();
        await ready();
        assert.equal(await evaluate("document.querySelectorAll('#paymentRows tr').length"),3);
        assert.deepEqual(await evaluate("[...document.querySelectorAll('button')].filter(b=>b.offsetHeight).map(b=>b.innerText)"),["下载付款资料"]);
        await has("9.50");
        await has("20.50");
        await has("00000000000000005678");
        await screen("payments-ready");
        await panel("payments-checked");
        for (const width of [1024, 840, 390, 320]) {
          await size(width);
          await screen("payments-ready-"+width);
        }
        await size(1440);
        // Observe real link clicks separately from the files Chrome permits on disk.
        await evaluate(`(()=>{
          window.ppDownloadAttempts=[];
          document.addEventListener("click",e=>{
            if(e.target.matches?.("a[download]")) window.ppDownloadAttempts.push(e.target.download);
          },true)
        })()`);
        const attempts = () => evaluate("[...window.ppDownloadAttempts].sort()");
        await action();
        await has("请在下载列表中核实");
        await has("请允许本站自动下载多个文件");
        await screen("payments-download");
        const files = ["PP00000001_付款申请单与采购合同_A4.pdf","PP00000001_增值税发票_A5双份.pdf"];
        for (let i=0;i<120 && (await readdir(downloads)).filter(n=>n.endsWith(".pdf")).length<2;i++) await delay(50);
        assert.deepEqual((await readdir(downloads)).sort(),files);
        assert.deepEqual(await attempts(),files);
        execFileSync(runtime, ["-B", "server/integration/payment_pdf_check.py", ...files.map(n=>join(downloads,n))]);
        if (evidence) {
          for (const file of files) await copyFile(join(downloads,file),join(evidence,file));
          t.diagnostic("Payment files " + evidence);
        }
        await action();
        await ready();
        // Simulate an interrupted second part *after* the server verified the pair. The
        // first PDF is valid but must not be offered on its own.
        await evaluate(`(()=>{const original=deskClient.request;deskClient.request=async(...args)=>{
          deskClient.request=original;
          const res=await original(...args),bytes=await res.arrayBuffer();
          return new Response(bytes.slice(0,-8),{headers:{"Content-Type":"application/octet-stream"}})
        }})()`);
        await action();
        await has("双份校验失败");
        await noDownload();
        assert.deepEqual(await attempts(),files);
        assert.deepEqual((await readdir(downloads)).sort(),files);
        await action();
        await ready();
        await fault("replaced");
        await action();
        await has("付款单或附件已变化");
        await noDownload();
        assert.deepEqual(await attempts(),files);
        await fault("");
        // Chrome may silently reject automatic downloads. The UI must never assert that
        // either file reached disk and must offer a fresh check before retrying.
        // Keep the policy until this isolated browser exits. Chrome queues saves
        // asynchronously and can otherwise release a late download into the next case.
        await command("Browser.setDownloadBehavior", {behavior:"deny"});
        await enter("PP000000001");
        await action();
        await ready();
        await action();
        await has("请允许本站自动下载多个文件");
        assert.doesNotMatch(await evaluate("document.body.innerText"), /下载成功|已保存|已下载两份/);
        assert.deepEqual(await evaluate("window.ppDownloadAttempts.slice(2).sort()"),
          files.map(file => file.replace("PP00000001_", "PP000000001_")));
        assert.deepEqual((await readdir(downloads)).sort(),files);
        await action();
        await ready();
        await bind();
        await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
        await has("连接或权限已变化");
        await noDownload();
        await fault("hold");
        await action();
        await has("正在核对");
        await enter("PP00001000");
        await fault("");
        await delay(650);
        assert.equal(await evaluate("document.querySelector('#paymentNumber').value"),"PP00001000");
        await noDownload();
        await fault("fail");
        await action();
        await has("无法核实完整付款资料");
        await noDownload();
        assert.deepEqual((await readdir(downloads)).sort(),files);
        await click(".pp-alt");
        await until("location.pathname==='/toolbox/reconcile/invoices' && !!document.querySelector('#reviewForm')","invoice tool");
        await has("收票对账");
        await click('nav [href="/toolbox/reconcile"]');
        await has("付款申请单号");
        assert.equal(await evaluate("typeof window.deskTransfer"),"undefined");
        await fault("");
        await enter("PP00000001");
        await action();
        await ready();
        await login("buyer");
        await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
        await has("账号或权限已变更");
        assert.equal(await evaluate("document.querySelector('#paymentForm, #paymentResult') === null"),true);
        assert.doesNotMatch(await evaluate("document.body.innerText"), /PP00000001|示例面料厂|下载付款资料/);
        assert.deepEqual((await readdir(downloads)).sort(),files);
        assert.deepEqual(errors,[]);
        assert.doesNotMatch(await readFile(join(tools.storage,actor,"offline-events"),"utf8"),/draft|save|unexpected/);
      });
  });
