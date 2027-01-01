import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next serially saves edits made during a draft save, while image uploads keep edits for manual save", { timeout: 120000 }, async t => {
  const previous = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = previous;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING");
  const repo = createQuoteRepository(f.pool);
  const id = "SK-222";
  const page = "/quote-center/detail?id=" + id;
  const initial = await repo.getById(id);
  const original = initial.quote.revisions[0];
  const filename = "sample-seam.png";
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, errors, temp, screen }) => {
    // Hold real PUT responses after commit, and the upload before sending its
    // bytes. Never fabricate an API result. Record overlaps before any awaits.
    await command("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const send = window.fetch.bind(window);
      const root = "/api/v1/quotes/${id}";
      const pause = kind => new Promise(resolve => {
        window.waitingFor = kind;
        window.releaseWrite = () => { window.waitingFor = null; resolve(); };
      });
      window.writes = [];
      window.overlap = false;
      let busy = false;
      let saves = 0;
      window.fetch = async (input, options) => {
        const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
        const method = options?.method || input.method;
        const save = method === "PUT" && path === root;
        const upload = method === "POST" && path.startsWith(root + "/revisions/") && path.endsWith("/attachments");
        if (!save && !upload) return send(input, options);
        if (busy) window.overlap = true;
        busy = true;
        const kind = upload ? "upload" : "save" + (++saves);
        window.writes.push(kind);
        try {
          if (upload) await pause(kind);
          const response = await send(input, options);
          if (save && (saves <= 3 || saves === 7)) await pause(kind);
          if (save && window.dropNextAck) {
            window.dropNextAck = false;
            throw new TypeError("Connection lost after commit");
          }
          return response;
        } finally {
          busy = false;
        }
      };
    })()` });
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    const note = "#quote-section-base-info input[placeholder=请输入简短报价说明]";
    const labor = "#quote-section-labor input[placeholder=请输入工价]";
    const field = selector => `document.querySelector(${JSON.stringify(selector)})`;
    const button = (text, scope = "") =>
      `[...document.querySelectorAll('${scope} button')].find(b => b.offsetWidth && (b.getAttribute('aria-label') === '${text}' || b.textContent.trim() === '${text}'))`;
    const click = async (text, scope) => {
      const target = button(text, scope);
      await until(target + "?.matches(':enabled')", text);
      await evaluate(target + ".click()");
    };
    const switchTo = async label => {
      await click(label, ".qe-flow nav");
      await until(`document.querySelector('.qe-flow [aria-current=page]')?.textContent === '${label}'`, "switch to " + label);
    };
    const expectValue = (selector, text) =>
      until(field(selector) + "?.value === " + JSON.stringify(text), selector + " = " + text);
    const fill = async (selector, text) => {
      const input = field(selector);
      await until(`${input}?.offsetWidth && ${input}.matches(':enabled') && !${input}.readOnly`, "editable " + selector);
      await evaluate(input + ".focus(); " + input + ".select()");
      await command("Input.insertText", { text });
      await expectValue(selector, text);
      await evaluate(input + ".blur()");
    };
    const editDuring = async (kind, newNote, newLabor) => {
      await until(`window.waitingFor === '${kind}'`, "pending " + kind);
      await switchTo("基础资料");
      await fill(note, newNote);
      await switchTo("成本");
      await fill(labor, newLabor);
      await switchTo("报价");
      assert.equal(await evaluate("window.waitingFor"), kind);
      assert.equal(await evaluate("window.overlap"), false);
      await evaluate("window.releaseWrite()");
    };
    const checkDraft = async (newNote, newLabor) => {
      await switchTo("基础资料");
      await expectValue(note, newNote);
      await switchTo("成本");
      await expectValue(labor, newLabor);
    };
    const checkSaved = async (newNote, newLabor) => {
      const saved = await repo.getById(id);
      const revision = saved.quote.revisions[0];
      assert.equal(revision.baseInfo.note, newNote);
      assert.equal(revision.priceVersions[0].labor.value, newLabor);
      return saved;
    };

    await login("planner");
    await visit(page);
    await switchTo("基础资料");
    await fill(note, "第一份草稿");
    await click("保存草稿");
    await until("window.waitingFor === 'save1'", "committed PUT with delayed response");
    assert.equal((await repo.getById(id)).quote.revisions[0].baseInfo.note, "第一份草稿");
    await editDuring("save1", "保存期间补充", "2.65");
    await until("window.waitingFor === 'save2'", "automatic second PUT");
    const second = await checkSaved("保存期间补充", "2.65");
    assert.equal(second.version, initial.version + 2);
    await editDuring("save2", "续存期间补充", "2.75");
    await until("window.waitingFor === 'save3'", "automatic third PUT");
    const saved = await checkSaved("续存期间补充", "2.75");
    assert.equal(saved.version, initial.version + 3);
    // No edits during this acknowledgement: the queue must drain here.
    await evaluate("window.releaseWrite()");
    await until(button("已最新") + "?.disabled", "automatic saves settled");
    await checkDraft("续存期间补充", "2.75");
    assert.deepEqual(await evaluate("window.writes"), ["save1", "save2", "save3"]);

    await switchTo("基础资料");
    const path = join(temp, filename);
    await writeFile(path, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64"));
    const { root } = await command("DOM.getDocument");
    const { nodeId } = await command("DOM.querySelector", {
      nodeId: root.nodeId, selector: "#quote-section-attachments input[type=file][accept='image/*'][multiple]",
    });
    assert.ok(nodeId);
    await command("DOM.setFileInputFiles", { nodeId, files: [path] });
    await editDuring("upload", "上传期间改工价", "2.85");
    await until(button("保存草稿") + "?.matches(':enabled')", "upload did not save the new draft");
    await checkDraft("上传期间改工价", "2.85");
    assert.equal((await checkSaved("续存期间补充", "2.75")).version, saved.version + 1);
    await click("保存草稿");
    await until(button("已最新") + "?.disabled", "manual save after upload");
    const uploaded = await checkSaved("上传期间改工价", "2.85");
    assert.equal(uploaded.version, saved.version + 2);
    const revision = uploaded.quote.revisions[0];
    assert.equal(revision.styleImageAttachmentId, original.styleImageAttachmentId);
    assert.equal(revision.imageAttachmentIds.length, original.imageAttachmentIds.length + 1);
    assert.deepEqual(await evaluate("window.writes"), ["save1", "save2", "save3", "upload", "save4"]);
    assert.equal(await evaluate("window.overlap"), false);
    await visit(page);
    await switchTo("基础资料");
    await expectValue(note, "上传期间改工价");
    await has(filename);
    await switchTo("成本");
    await expectValue(labor, "2.85");
    // On the reloaded page the first PUT is delayed again. A cross-plan
    // selection waits for that save and then uses the acknowledged revision.
    await switchTo("基础资料");
    if (!await evaluate("!!" + button("创建价格版本"))) await click("更多报价操作");
    await click("创建价格版本");
    await fill(".qc-modal input[placeholder=请填写价格版本名称]", "春季加内衬");
    await fill(".qc-modal input[placeholder=请输入数量]", "1200");
    await fill(".qc-modal input[aria-label=方案简称]", "加内衬");
    await click("确认创建", ".qc-modal");
    const selectedPlan = "document.querySelector('.plan-switch [aria-pressed=true]')?.textContent";
    await until(selectedPlan + "?.includes('春季加内衬')", "new plan selected");
    await fill(note, "取消切换的说明");
    await click("保存草稿");
    await until("window.waitingFor === 'save1'", "save while cancelling plan switch");
    await evaluate("document.querySelector('.plan-switch button').click()");
    await has("取消切换");
    await evaluate("document.querySelector('.plan-switch [aria-pressed=true]').click()");
    await until("!" + button("取消切换"), "current plan cancels the outstanding switch");
    await evaluate("window.releaseWrite()");
    await until(button("已最新") + "?.disabled", "ack after cancellation");
    assert.ok((await evaluate(selectedPlan)).includes("春季加内衬"));
    await visit(page);
    await switchTo("基础资料");
    await evaluate("document.querySelectorAll('.plan-switch button')[1].click()");
    await until(selectedPlan + "?.includes('春季加内衬')", "select second plan again");
    await switchTo("基础资料");
    await fill(note, "切换前的说明");
    await click("保存草稿");
    await until("window.waitingFor === 'save1'", "save while switching plans");
    await evaluate("document.querySelector('.plan-switch button').click()");
    assert.ok((await evaluate(selectedPlan)).includes("春季加内衬"));
    await evaluate("window.releaseWrite()");
    await until(selectedPlan + "?.includes('基础价格')", "queued plan selection");
    assert.deepEqual(await evaluate("window.writes"), ["save1"]);
    assert.equal((await repo.getById(id)).quote.revisions[0].baseInfo.note, "切换前的说明");
    // A concurrent edit after the first write commits invalidates its
    // follow-up. Keep even later typing local and never retry a stale version.
    await switchTo("基础资料");
    await fill(note, "冲突前提交");
    await click("保存草稿");
    await until("window.waitingFor === 'save2'", "committed before concurrent editor");
    await fill(note, "待续存的本地修改");
    await switchTo("成本");
    await fill(labor, "2.91");
    await switchTo("基础资料");
    const concurrent = await repo.getById(id);
    assert.equal(concurrent.quote.revisions[0].baseInfo.note, "冲突前提交");
    concurrent.quote.revisions[0].baseInfo.note = "其他用户已保存";
    concurrent.quote.revisions[0].baseInfo.styleName = "另一人改款名";
    concurrent.quote.revisions[0].priceVersions[0].labor.value = "2.96";
    await repo.save(concurrent.quote, concurrent.version);
    await evaluate("window.releaseWrite()");
    await until("window.waitingFor === 'save3'", "stale automatic PUT");
    await fill(note, "冲突回包前的最新输入");
    await evaluate("window.releaseWrite()");
    await has("HTTP 409");
    await expectValue(note, "冲突回包前的最新输入");
    assert.equal(await evaluate("window.overlap"), false);
    assert.deepEqual(await evaluate("window.writes"), ["save1", "save2", "save3"]);
    const accepted = await repo.getById(id);
    assert.equal(accepted.version, concurrent.version + 1);
    assert.equal(accepted.quote.revisions[0].baseInfo.note, "其他用户已保存");
    const review = async () => {
      await click("恢复草稿", ".qd-recovery");
      await until("document.querySelector('.qd-row')?.innerText.includes('冲突回包前的最新输入')", "latest client value");
      assert.ok(await evaluate("document.querySelector('.qd-row').innerText.includes('其他用户已保存')"));
      assert.ok(await evaluate(button("恢复到编辑页", ".qd-review") + "?.disabled"));
    };
    await review();
    const wage = "document.querySelector('.qd-row[aria-label*=工价]')";
    assert.equal(await evaluate("document.querySelectorAll('.qd-row').length"), 2);
    assert.ok(await evaluate(wage + ".innerText.includes('2.91') && " + wage + ".innerText.includes('2.96')"));
    await screen("draft-review");
    await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await until("document.documentElement.clientWidth === 390", "narrow review");
    await screen("draft-review-mobile");
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await click("取消", ".qd-review");
    await expectValue(note, "冲突回包前的最新输入");
    await review();
    await evaluate("document.querySelector('.qd-row input[value=local]').click()");
    assert.ok(await evaluate(button("恢复到编辑页", ".qd-review") + "?.disabled"));
    await evaluate(wage + ".querySelector('input[value=server]').click()");
    await click("恢复到编辑页", ".qd-review");
    await until(button("保存草稿") + "?.matches(':enabled')", "recovered, waiting for manual save");
    await expectValue(note, "冲突回包前的最新输入");
    assert.equal((await repo.getById(id)).version, accepted.version);
    // A third edit between the review and our explicit save must still cause a conflict.
    accepted.quote.revisions[0].baseInfo.note = "核对后又修改";
    await repo.save(accepted.quote, accepted.version);
    await click("保存草稿");
    await click("恢复草稿", ".qd-recovery");
    await until("document.querySelector('.qd-row')?.innerText.includes('核对后又修改')", "second CAS protection");
    await evaluate("document.querySelector('.qd-row input[value=local]').click()");
    await click("恢复到编辑页", ".qd-review");
    await click("保存草稿");
    await until(button("已最新") + "?.disabled", "reviewed draft saved");
    const merged = await repo.getById(id);
    assert.equal(merged.version, accepted.version + 2);
    assert.equal(merged.quote.revisions[0].baseInfo.styleName, "另一人改款名");
    assert.equal(merged.quote.revisions[0].baseInfo.note, "冲突回包前的最新输入");
    assert.equal(merged.quote.revisions[0].priceVersions[0].labor.value, "2.96");
    // Dropping only the response must not duplicate the committed write.
    await fill(note, "响应丢失");
    await evaluate("window.dropNextAck = true");
    await click("保存草稿");
    await click("恢复草稿", ".qd-recovery");
    await click("使用最新内容", ".qd-review");
    await until(button("已最新") + "?.disabled", "lost acknowledgement reconciled");
    await expectValue(note, "响应丢失");
    assert.equal((await repo.getById(id)).version, merged.version + 1);
    assert.deepEqual(await evaluate("window.writes"), ["save1", "save2", "save3", "save4", "save5", "save6"]);
    // Precision errors entered while the conflict response is in flight are
    // not serializable. Discard only the bad input and recover the valid wage.
    await switchTo("成本");
    await fill(labor, "2.99");
    const ahead = await repo.getById(id);
    ahead.quote.revisions[0].baseInfo.note = "同时修改备注";
    await repo.save(ahead.quote, ahead.version);
    await click("保存草稿");
    await until("window.waitingFor === 'save7'", "blocked by concurrent edit");
    await fill(labor, "1.0000000000000001");
    await evaluate("window.releaseWrite()");
    await has("仅放弃无效数值");
    assert.equal(await evaluate(button("恢复草稿") + "?.disabled"), true);
    await evaluate("window.confirm = () => false");
    await click("仅放弃无效数值");
    await expectValue(labor, "1.0000000000000001");
    await evaluate("window.confirm = () => true");
    await click("仅放弃无效数值");
    await expectValue(labor, "2.99");
    await click("恢复草稿", ".qd-recovery");
    await click("恢复到编辑页", ".qd-review");
    await click("保存草稿");
    await until(button("已最新") + "?.disabled", "valid draft saved after discarding unsafe input");
    await checkSaved("同时修改备注", "2.99");
    assert.deepEqual(errors, []);
  });
});
