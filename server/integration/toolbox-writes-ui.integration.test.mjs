import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { serveGrantChecks } from "../personal-ainuoke/grant-check.ts";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { isolatedTools, missing, source, writeExamples } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";

for (const mode of ["Next", "Intranet", "Managed"]) test(
  mode + " browser · original upload confirmation and payment draft with a personal offline connection",
  { skip: missing, timeout: 150000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const actor = (await f.request("finance", "auth/me")).user.id;
    const edge = mode !== "Next", managed = mode === "Managed";
    const accounts = new Set(managed ? [] : [actor]);
    const grants = edge ? {edgeUploadUsers: accounts, edgeReviewUsers: accounts} : {};
    const policy = {enabled:{upload:true,review:true},legacy:{upload:new Set(),review:new Set()}};
    let grantSocket;
    if (managed) {
      const dir = await mkdtemp(join(tmpdir(), "toolg-"));
      grantSocket = join(dir, "check.sock");
      const authority = await serveGrantChecks(f.pool, policy, grantSocket);
      t.after(async () => {
        await new Promise(resolve => authority.close(resolve));
        await rm(dir, { recursive: true, force: true });
      });
    }
    const tools = await isolatedTools(t, edge
      ? {...grants, grantSocket, transport:"toolbox-edge-fixture.py"} : {writes:true});
    writeExamples(tools.base);
    const view = () => tools.port(actor, { action: "view" });
    const bind = async (username) => {
      tools.advance();
      const rec = await tools.port(actor, {
        action: "save",
        username,
        password: randomUUID(),
        consent: true,
        revision: (await view()).revision,
      });
      assert.ok(rec.connected);
    };
    await bind("sample-one");
    // Grant both actions after binding, with no entry in any legacy list.
    if (managed) await f.pool.query(`INSERT INTO toolbox_user_grants(user_id,manual_upload,review_draft)
      SELECT id,true,true FROM app_users WHERE public_id=$1`, [actor]);
    const origin = await f.serve(
      "enabled",
      { ...(await syntheticEdition(f.pool)), personalAccount: tools.port },
      {
        ...grants,
        site: createToolSite(source, "public", tools.socket, edge ? "intranet-simulation" : "simulation"),
        audience: { upload: accounts, reconcile: accounts },
        managedGrants: managed ? policy : undefined,
        enabled: new Set(["upload", "review", "plan"]),
      },
    );
    const ledger = async () =>
      (await readFile(join(tools.storage, actor, "offline-events"), "utf8"))
        .trim()
        .split("\n")
        .filter((event) => event && !event.endsWith("profile"));
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({ command, evaluate, visit, login, errors, until, screen, has }) => {
        const verifyRequests = async () => {
          const failures = await evaluate(`performance.getEntriesByType("resource")
            .filter(e=>e.responseStatus>=400 && e.name.startsWith(location.origin+"/api/v1/toolbox/"))
            .map(e=>[e.responseStatus,new URL(e.name).pathname.replace(/[a-f0-9]{32}/g,":id"),Array.from(new URL(e.name).searchParams.keys())])`);
          assert.deepEqual(failures, []);
        };
        const size = (width) =>
          command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width < 600 ? 844 : 940,
            deviceScaleFactor: 1,
            mobile: width < 600,
          });
        const select = async (selector, file) => {
          const { root } = await command("DOM.getDocument");
          const { nodeId } = await command("DOM.querySelector", { nodeId: root.nodeId, selector });
          await command("DOM.setFileInputFiles", { nodeId, files: [join(tools.base, file)] });
        };
        // Real hit testing catches covered controls and off-screen buttons.
        const click = async (selector) => {
          const name = JSON.stringify(selector);
          await until(
            `(()=>{const e=document.querySelector(${name});return e&&e.offsetHeight>0&&!e.disabled})()`,
            selector,
          );
          await evaluate(
            `document.querySelector(${name}).scrollIntoView({block:"center",behavior:"instant"})`,
          );
          const point = await evaluate(
            `new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const e=document.querySelector(${name}),r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;done(e.contains(document.elementFromPoint(x,y))?{x,y}:null)})))`,
          );
          assert.ok(point, "blocked control " + selector);
          for (const type of ["mousePressed", "mouseReleased"])
            await command("Input.dispatchMouseEvent", {
              type,
              button: "left",
              clickCount: 1,
              ...point,
            });
        };
        await size(1440);
        await login("finance");
        await visit("/toolbox/upload");
        await has("模拟艾诺科");
        await has("艾诺科已连接");
        const auto = () =>
          evaluate("document.querySelector('#autoSwitch').getAttribute('aria-checked')");
        assert.equal(await auto(), "false");
        if (edge) {
          await has("核对后手动确认单份或批量上传");
          assert.equal(await evaluate("document.querySelector('#modeTitle').textContent"), "手动确认上传");
          assert.ok(await evaluate("!document.querySelector('#recheckBatch').getClientRects().length"));
          assert.ok(await evaluate("document.querySelector('#autoSwitch').disabled && !document.querySelector('#autoSwitch').getClientRects().length"));
        } else {
          await click("#autoSwitch");
          await has("开启自动上传");
          assert.ok(await evaluate("document.querySelector('#approve').disabled"));
          await click("#exclusiveBatch");
          await click("#approve");
          await until(
            "document.querySelector('#autoSwitch').getAttribute('aria-checked')==='true'",
            "enable automatic upload",
          );
          await visit("/toolbox/upload");
          assert.equal(await auto(), "false");
        }
        await select("#files", "invoice.pdf");
        await until(
          "!document.querySelector('#uploadSelection').disabled && location.hash.startsWith('#batch-')",
          "checked invoice",
        );
        // Buttons inside the batch panel are not individual document rows.
        for (const view of ["ready", "all"]) {
          await click('[data-result="' + view + '"]');
          await until(
            `!!document.querySelector('[data-result="${view}"][aria-pressed="true"]')`,
            "filter " + view,
          );
        }
        await click("#uploadSelection");
        await has("确认批量上传");
        await has("本机模拟上传");
        assert.ok(await evaluate("document.querySelector('#approve').disabled"));
        await verifyRequests();
        await screen("v3-invoice-confirm");
        await click("#backApproval");
        assert.deepEqual(await ledger(), []);
        await click("#uploadSelection");
        await click("#exclusiveBatch");
        await click("#approve");
        await until(
          "document.querySelector('#resultRows')?.innerText.includes('本次已上传')",
          "verified invoice upload",
        );
        await verifyRequests();
        await screen("v3-invoice-receipt");
        assert.deepEqual(await ledger(), [
          "1 invoice-file",
          "1 invoice-save",
          "1 invoice-after-save",
        ]);
        await visit("/toolbox/upload");
        await select("#files", "contract.pdf");
        await until(
          "Array.from(document.querySelectorAll('#resultRows [data-task] button')).some(x=>x.innerText.includes('复核'))",
          "contract review",
        );
        if (managed) {
          const before = await ledger();
          // Model a one-character omission in this test's temporary OCR data.
          // Keep the real queue, live lookup, eligibility and submit checks.
          const db = new DatabaseSync(join(tools.storage, actor, "jobs.db"));
          try {
            const { id, number, end, info } = db.prepare(
              "SELECT id,number,end,info FROM jobs WHERE number='M2600102' AND state='checked'",
            ).get();
            const facts = JSON.parse(info);
            assert.equal(facts.api.records[0]["供应商"], "甲乙针织公司");
            facts.scan = {number, number_twice:true, standard:true, suppliers:["甲乙织公司"],
              amount:"845.00", seals:[end]};
            db.prepare("UPDATE jobs SET info=? WHERE id=?").run(JSON.stringify(facts), id);
          } finally {
            db.close();
          }
          await has("导入时未自动上传");
          await size(320);
          await click("#moreBatch");
          await has("下载完整 JSON");
          assert.equal(await evaluate("document.querySelectorAll('#recheck').length"), 0);
          await click("#close");
          await click("#recheckBatch");
          await has("已加入 1 份只读核对任务");
          await until("!document.querySelector('#recheckBatch').disabled && document.querySelector('#resultRows').innerText.includes('复核')", "recheck complete");
          await has("供方疑似漏识别「针」");
          assert.ok(await evaluate("document.querySelector('#uploadSelection').disabled"));
          assert.deepEqual(await ledger(), before);
          await until("document.querySelector('#toast').hidden", "dismiss recheck status");
          for (const width of [1440, 390, 320]) {
            await size(width);
            await evaluate("document.querySelector('#reportActions').scrollIntoView({block:'center',behavior:'instant'})");
            await screen("contract-recheck-" + width);
            assert.ok(await evaluate(`[...document.querySelectorAll('#reportActions>*')].every(e=>{
              const r=e.getBoundingClientRect();return r.width>0 && r.left>=0 && r.right<=innerWidth
            })`));
          }
          await size(1440);
        }
        await click("#resultRows [data-task] button");
        await until(
          "document.querySelector('#sheet')?.naturalWidth > 0",
          "render the contract before approving it",
        );
        await verifyRequests();
        if (managed) {
          await has("甲乙织公司");
          assert.equal(await evaluate("document.querySelector('.wo-supplier mark')?.textContent"), "针");
          assert.ok(await evaluate("document.querySelector('.wo-supplier').textContent.includes('甲乙针织公司')"));
          await evaluate("document.querySelector('.wo-supplier').scrollIntoView({block:'center',behavior:'instant'})");
        }
        await screen("v3-contract-preview");
        await click("[data-op=deliver]");
        await has("核实并上传本份");
        await screen("v3-contract-confirm");
        await size(390);
        await click("#exclusiveBatch");
        await screen("v3-contract-confirm-390");
        await click("#approve");
        await until(
          "document.querySelector('#resultRows')?.innerText.includes('本次已上传')",
          "verified contract",
        );
        assert.deepEqual((await ledger()).slice(-2), ["1 contract-file", "1 contract-confirm"]);
        await verifyRequests();
        await size(1440);
        await visit("/toolbox/reconcile");
        await has("艾诺科已连接");
        const preview = async () => {
          await select("#reviewFiles", "review.pdf");
          await click("#reviewSubmit");
          await until(
            "!!document.querySelector('#reviewDraft') || !!document.querySelector('#reviewError').innerText",
            "draft preview",
          );
          assert.equal(await evaluate("document.querySelector('#reviewError').innerText"), "");
        };
        await preview();
        for (const width of [1440, 390, 320]) {
          await size(width);
          await click("#reviewDraft");
          await has("确认生成并保存草稿");
          await has("不提交审批");
          await has("不占用真实待应付");
          await screen("v3-draft-confirm-" + width);
          await click("#reviewCancel");
          assert.equal((await ledger()).length, 5);
        }
        await size(1440);
        await click("#reviewDraft");
        await bind("sample-two");
        await click("#reviewAccept");
        await has("本人艾诺科连接已变化");
        assert.equal((await ledger()).length, 5);
        await visit("/toolbox/reconcile");
        await has("艾诺科已连接");
        await preview();
        await click("#reviewDraft");
        await click("#reviewAccept");
        await has("草稿已保存，表头金额一致");
        await has("PP9900001");
        await verifyRequests();
        await screen("v3-draft-receipt");
        assert.deepEqual((await ledger()).slice(5), [
          "2 draft-create",
          "2 draft-save",
          "2 draft-after-save",
        ]);
        await click("#reviewClear");
        await click(".wo-home");
        await until(
          "location.pathname==='/toolbox' && !!document.getElementById('tool-upload')",
          "return",
        );
        assert.deepEqual(errors, []);
      },
    );
  },
);
