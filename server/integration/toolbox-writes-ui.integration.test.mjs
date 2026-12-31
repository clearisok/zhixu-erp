import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { isolatedTools, missing, source, writeExamples } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";

for (const [edge, linked] of [[false, false], [true, false], [true, true]]) test(
  linked ? "Intranet browser · select two uploaded invoices without another file import" :
    (edge ? "Intranet" : "Next") + " browser · original upload confirmation and payment draft with a personal offline connection",
  { skip: missing, timeout: 150000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const actor = (await f.request("finance", "auth/me")).user.id;
    const grants = edge ? {edgeUploadUsers: new Set([actor]), edgeReviewUsers: new Set([actor])} : {};
    const tools = await isolatedTools(t, edge
      ? {...grants, transport:"toolbox-edge-fixture.py"} : {writes:true});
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
    const origin = await f.serve(
      "enabled",
      { ...(await syntheticEdition(f.pool)), personalAccount: tools.port },
      {
        ...grants,
        site: createToolSite(source, "public", tools.socket, edge ? "intranet-simulation" : "simulation"),
        audience: { upload: new Set([actor]), reconcile: new Set([actor]) },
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
        if (linked) await writeFile(join(tools.storage,actor,"offline-scenario"), "paired invoices");
        await select("#files", linked ? "linked.pdf" : "invoice.pdf");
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
        if (linked) {
          const boxes = "#resultRows [data-pick-invoice]";
          await until("document.querySelectorAll('#resultRows [data-pick-invoice]').length===2", "verified pair");
          const uploaded = await ledger();
          assert.equal(uploaded.filter(s => s.endsWith("invoice-file")).length, 2);
          await click(boxes);
          await click("#pickUploaded");
          await until("document.querySelectorAll('#uploadedRows input').length===2","uploaded list");
          assert.equal(await evaluate("document.querySelectorAll('#uploadedRows :checked').length"), 1);
          for (const width of [1440,390,320]) {
            await size(width);
            assert.ok(await evaluate("document.getElementById('uploadedPicker').scrollWidth <= document.getElementById('uploadedPicker').clientWidth"));
            await screen("linked-picker-" + width);
          }
          await click("#uploadedRows input:not(:checked)");
          await click("#closeUploaded");
          assert.equal(await evaluate("document.querySelectorAll('#resultRows [data-pick-invoice]:checked').length"), 2);
          await click("#reviewChecked");
          await until("location.pathname==='/toolbox/reconcile' && !!(document.querySelector('#reviewDraft') || document.querySelector('#reviewError').innerText)", "linked preview");
          assert.equal(await evaluate("document.querySelector('#reviewError').innerText"), "");
          await has("已选 2 张已上传发票");
          await has("金额一致");
          await verifyRequests();
          await screen("linked-preview");
          await click("#reviewDraft");
          await click("#reviewCancel");
          assert.deepEqual(await ledger(),uploaded);
          await size(1440);
          await click("#reviewDraft");
          await click("#reviewAccept");
          await has("草稿已保存，表头金额一致");
          assert.deepEqual(await ledger(),[...uploaded,"1 draft-create","1 draft-save","1 draft-after-save"]);
          await click("#reviewClear");
          await click("#reviewUploaded");
          await until("document.querySelectorAll('#uploadedRows input').length===2","reopen from reconciliation");
          assert.equal(await evaluate("document.querySelectorAll('#uploadedRows :checked').length"), 0);
          await click("#uploadedRows input");
          await click("#uploadedRows input:not(:checked)");
          await click("#sendUploaded");
          await has("历史回查");
          assert.equal(await evaluate("!!document.getElementById('reviewDraft')"), false);
          assert.deepEqual(await ledger(),[...uploaded,"1 draft-create","1 draft-save","1 draft-after-save"]);
          await verifyRequests();
          assert.deepEqual(errors, []);
          return;
        }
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
        await click("#resultRows [data-task] button");
        await until(
          "document.querySelector('#sheet')?.naturalWidth > 0",
          "render the contract before approving it",
        );
        await verifyRequests();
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
