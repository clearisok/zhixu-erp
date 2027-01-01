import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next retries only rejected files, keeps unsaved edits and stops on a lost upload response", { timeout: 120000 }, async t => {
  const previous = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = previous;
  });
  const app = await startFulfillment(t, { withUi: true });
  await app.pool.query("INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING");
  const repo = createQuoteRepository(app.pool);
  const id = "SK-222";
  const initial = await repo.getById(id);
  const original = initial.quote.revisions[0];
  await withDeskBrowser(t, app, async ({ command, evaluate, login, visit, until, errors, temp, screen }) => {
    // Corrupt only the first transmission of selected synthetic PNG files.
    // The real server must reject the bytes before writing an attachment.
    await command("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const send = window.fetch.bind(window);
      const reject = new Set(["retry.png", "cancel.png", "one.png", "two.png"]);
      window.writes = [];
      window.overlap = false;
      let busy = false;
      window.fetch = async (input, options) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (options?.method !== "POST" || !url.pathname.startsWith("/api/v1/quotes/SK-222/revisions/") ||
          !url.pathname.endsWith("/attachments")) return send(input, options);
        if (busy) window.overlap = true;
        busy = true;
        const headers = new Headers(options.headers);
        const name = url.searchParams.get("name");
        const row = { name, version: Number(headers.get("X-Quote-Version")), token: headers.get("Idempotency-Key") };
        window.writes.push(row);
        try {
          if (name === "first.png") await new Promise(resolve => { window.resume = resolve; });
          const response = await send(input, reject.delete(name) ? { ...options, body: new Blob(["not a PNG"]) } : options);
          row.status = response.status;
          if (name === "lost.png") throw new TypeError("synthetic dropped reply after commit");
          return response;
        } finally { busy = false; }
      };
    })()` });
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await login("planner");
    await visit("/quote-center/detail?id=" + id);
    const button = (name, scope = "body") =>
      `[...document.querySelectorAll('${scope} button')].find(b => b.offsetWidth && (b.getAttribute("aria-label") === '${name}' || b.textContent.trim() === '${name}'))`;
    const click = async (name, scope) => {
      const target = button(name, scope);
      await until(target + "?.matches(':enabled')", name);
      await evaluate(target + ".click()");
    };
    const switchTo = async name => {
      await click(name, ".qe-flow nav");
      await until(`document.querySelector('.qe-flow [aria-current=page]')?.textContent === '${name}'`, name);
    };
    const upload = async names => {
      await until(button("从相册选择") + "?.matches(':enabled')", "ready to upload");
      const files = [];
      for (const name of names) {
        const path = join(temp, name);
        await writeFile(path, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64"));
        files.push(path);
      }
      const { root } = await command("DOM.getDocument");
      const { nodeId } = await command("DOM.querySelector", {
        nodeId: root.nodeId, selector: "#quote-section-attachments input[type=file][multiple][accept='image/*']",
      });
      await command("DOM.setFileInputFiles", { nodeId, files });
    };
    const queue = '[aria-label="附件上传进度"]';
    const rows = state => `document.querySelectorAll('${queue} li[data-state="${state}"]').length`;
    const note = "document.querySelector('#quote-section-base-info input[placeholder=请输入简短报价说明]')";
    await switchTo("基础资料");
    await upload(["first.png", "retry.png", "last.png", "cancel.png", "one.png", "two.png"]);
    await until("!!window.resume && " + rows("uploading") + " === 1 && " + rows("waiting") + " === 5", "one active upload");
    await evaluate(note + ".focus(); " + note + ".select()");
    await command("Input.insertText", { text: "上传期间补充备注" });
    await switchTo("成本");
    await switchTo("报价");
    assert.equal(await evaluate("window.writes.length"), 1);
    await evaluate("window.resume()");
    await until(rows("failed") + " === 4 && " + rows("done") + " === 2", "all non-rejected files committed");
    await switchTo("基础资料");
    assert.equal(await evaluate(note + ".value"), "上传期间补充备注");
    assert.equal(await evaluate(rows("failed")), 4);
    await evaluate("document.querySelector('" + queue + "').scrollIntoView({block:'center'})");
    await screen("attachment-failures");
    await click("取消 cancel.png", queue);
    await click("重试 retry.png", queue);
    await until(rows("failed") + " === 2 && " + rows("done") + " === 3", "one retry");
    await click("重试失败项", queue);
    await until(rows("failed") + " === 0 && " + rows("done") + " === 5", "remaining retries only");
    const writes = await evaluate("window.writes");
    assert.deepEqual(writes.map(w => w.name), [
      "first.png", "retry.png", "last.png", "cancel.png", "one.png", "two.png", "retry.png", "one.png", "two.png",
    ]);
    assert.deepEqual(writes.map(w => w.status), [201, 415, 201, 415, 415, 415, 201, 201, 201]);
    assert.deepEqual(writes.map(w => w.version - initial.version), [0, 1, 1, 2, 2, 2, 2, 3, 4]);
    assert.equal(new Set(writes.map(w => w.token)).size, 6);
    for (const [first, retry] of [[1, 6], [4, 7], [5, 8]]) assert.equal(writes[first].token, writes[retry].token);
    assert.equal(await evaluate("window.overlap"), false);
    const uploaded = await repo.getById(id);
    assert.equal(uploaded.version, initial.version + 5);
    assert.equal(uploaded.quote.revisions[0].imageAttachmentIds.length, original.imageAttachmentIds.length + 5);
    assert.equal(uploaded.quote.revisions[0].baseInfo.note, original.baseInfo.note);
    await click("保存草稿");
    await until(button("已最新") + "?.disabled", "manual save of retained edit");
    const saved = await repo.getById(id);
    assert.equal(saved.quote.revisions[0].baseInfo.note, "上传期间补充备注");
    assert.equal(saved.version, uploaded.version + 1);

    await upload(["lost.png", "unsent.png"]);
    await until(rows("review") + " === 1 && " + rows("waiting") + " === 1", "uncertain result stops following uploads");
    assert.equal(await evaluate("!!" + button("重试 lost.png", queue)), false);
    assert.equal(await evaluate(button("继续上传未发送项", queue) + "?.disabled"), true);
    assert.deepEqual(await evaluate("window.writes.slice(-1).map(w=>[w.name,w.status])"), [["lost.png", 201]]);
    assert.equal((await repo.getById(id)).version, saved.version + 1);
    await click("核对附件与草稿");
    await until("document.querySelector('.qd-files')?.innerText.includes('lost.png')", "lost acknowledgement was committed");
    assert.equal(await evaluate("document.querySelector('.qd-files').innerText.includes('unsent.png')"), false);
    await screen("attachment-reconcile");
    await click("使用最新内容");
    await until(button("继续上传未发送项", queue) + "?.matches(':enabled')", "explicit review keeps the unsent file");
    assert.equal(await evaluate("window.writes.length"), 10);
    assert.equal(await evaluate(rows("review")), 0);
    await click("继续上传未发送项", queue);
    await until(rows("waiting") + " === 0 && " + rows("done") + " === 1", "only the unsent tail uploaded after review");
    assert.deepEqual(await evaluate("window.writes.slice(9).map(w=>[w.name,w.version])"),
      [["lost.png", saved.version], ["unsent.png", saved.version + 1]]);
    const resumed = await repo.getById(id);
    assert.equal(resumed.version, saved.version + 2);
    assert.equal(resumed.quote.revisions[0].imageAttachmentIds.length, original.imageAttachmentIds.length + 7);
    assert.equal(resumed.quote.revisions[0].baseInfo.note, "上传期间补充备注");
    assert.deepEqual(errors, []);
  });
});
