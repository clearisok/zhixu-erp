import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import art from "../../scripts/next-local/art.cjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next quote preview keeps zoom and gestures inside the dialog and restores the editor", { timeout: 120000 }, async t => {
  const app = await startFulfillment(t, { withUi: true });
  await app.pool.query("INSERT INTO app_role_permissions VALUES ('drill-finance','quote.edit'),('drill-finance','quote.cost.edit')");
  await withDeskBrowser(t, app, async ({ command, evaluate, login, visit, until, screen, errors, temp }) => {
    const modal = ".qc-attachment-preview-modal";
    const element = selector => "document.querySelector(" + JSON.stringify(selector) + ")";
    const stage = element(modal + " [aria-label=图片缩放与平移]");
    const image = element(modal + " img");
    const picture = image + ".getBoundingClientRect()";
    const viewport = stage + ".getBoundingClientRect()";
    const percent = element(modal + " output") + "?.textContent";
    const fitted = "Math.abs(" + picture + ".width / " + image + ".naturalWidth - Math.min("
      + viewport + ".width / " + image + ".naturalWidth, " + viewport + ".height / " + image + ".naturalHeight)) < .001";
    const ready = width => until(image + "?.naturalWidth===" + width + " && " + percent + "?.endsWith('%') && " + fitted, "fit " + width);
    const click = text => evaluate("[...document.querySelectorAll('" + modal + " footer button')].find(b=>(b.ariaLabel || b.textContent)===" + JSON.stringify(text) + ").click()");
    const resize = async width => {
      await command("Emulation.setDeviceMetricsOverride", { width, height: width === 390 ? 844 : 900, deviceScaleFactor: 1, mobile: width === 390 });
      await until("innerWidth===" + width, "viewport");
    };
    const capture = async name => {
      await screen(name);
      assert.ok(await evaluate(element(modal) + ".scrollWidth<=" + element(modal) + ".clientWidth+1"));
      assert.ok(await evaluate("[...document.querySelectorAll('" + modal + " footer button')].every(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})"));
    };
    const center = () => evaluate("(()=>{const r=" + viewport + ";return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    const key = async (key, code, windowsVirtualKeyCode) => {
      for (const type of ["keyDown", "keyUp"]) await command("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode });
    };
    await resize(1440);
    await login("finance");
    await visit("/quote-center/detail?id=DR-992");
    const launch = element(".qc-style-image");
    await until(launch + "?.querySelector('img')?.naturalWidth===480", "seeded style image");
    const file = join(temp, "JK-318.png");
    const source = await sharp(await art(4)).resize(1440, 1710).png().toBuffer();
    await writeFile(file, source);
    const { root } = await command("DOM.getDocument");
    const { nodeId } = await command("DOM.querySelector", { nodeId: root.nodeId, selector: "#quote-section-attachments input[type=file][multiple][accept]" });
    assert.ok(nodeId);
    await command("DOM.setFileInputFiles", { nodeId, files: [file] });
    await until("document.querySelectorAll('.qc-attachment-thumbnail').length===2 && !document.querySelector('.qc-attachment-upload-status')", "second image");
    await visit("/quote-center/detail?id=DR-992");
    await until(launch + "?.querySelector('img')?.naturalWidth===480 && document.querySelectorAll('.qc-attachment-thumbnail').length===2", "persisted quote and gallery");
    await evaluate(launch + ".focus(); " + launch + ".click()");
    await ready(480);
    await capture("W22-fit");
    await click("原尺寸");
    await until(percent + "==='100%' && " + picture + ".width===480", "original width");
    await click("放大");
    await until(percent + "==='125%' && " + picture + ".width===600", "zoom in");
    await click("缩小");
    await until(percent + "==='100%'", "zoom out");
    for (let i = 0; i < 3; i++) await click("放大");
    await until(percent + "==='195%'", "detail zoom");
    const { x, y } = await center();
    const top = await evaluate(picture + ".top");
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: y + 120, button: "left", buttons: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x, y: y + 120, button: "left", buttons: 0 });
    await until("Math.abs(" + picture + ".top - (" + top + ") - 120)<1", "drag zoomed image");
    await capture("W22-detail");
    await click("下一张");
    await ready(1440);
    await click("原尺寸");
    await until(percent + "==='100%' && " + picture + ".width===1440", "large image original size");
    await evaluate(stage + ".focus()");
    const largeTop = await evaluate(picture + ".top");
    await key("ArrowDown", "ArrowDown", 40);
    await until("Math.abs(" + picture + ".top - (" + largeTop + ") + 48)<1", "keyboard pan");
    await key("Home", "Home", 36);
    await ready(1440);
    await key("0", "Digit0", 48);
    await until(percent + "==='100%'", "keyboard original size");
    await click("适屏");
    await ready(1440);
    const downloads = join(temp, "preview-download");
    await mkdir(downloads);
    await command("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    await click("下载");
    await t.waitFor(async () => {
      try { return (await readFile(join(downloads, "JK-318.png"))).equals(source); }
      catch (e) { if (e.code === "ENOENT") return false; throw e; }
    }, { timeout: 10000 });
    await key("Escape", "Escape", 27);
    await until("!" + element(modal) + " && document.activeElement===" + launch, "focus on style button");

    await resize(390);
    await command("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
    const thumb = element('.qc-attachment-thumbnail[aria-label*="DR-992"]');
    await evaluate(thumb + ".scrollIntoView({block:'center'}); " + thumb + ".focus()");
    await screen("W22-editor");
    const prior = await evaluate(thumb + ".getBoundingClientRect().top");
    await evaluate(thumb + ".click()");
    await ready(480);
    await capture("W22-mobile-fit");
    const width = await evaluate(picture + ".width");
    const mid = await center();
    const pinch = (type, distance) => command("Input.dispatchTouchEvent", { type, touchPoints:
      distance ? [{ id: 0, x: mid.x - distance, y: mid.y }, { id: 1, x: mid.x + distance, y: mid.y }] : [] });
    await pinch("touchStart", 40);
    for (const d of [48, 56, 64, 72, 80]) await pinch("touchMove", d);
    await pinch("touchEnd");
    await until("Math.abs(" + picture + ".width - " + width * 2 + ")<2", "two-finger zoom");
    assert.equal(await evaluate("visualViewport.scale"), 1);
    await capture("W22-mobile");
    await click("下一张");
    await ready(1440);
    await click("上一张");
    await ready(480);
    await evaluate(element(modal + " header button") + ".click()");
    await until("!" + element(modal) + " && document.activeElement===" + thumb, "focus on original thumbnail");
    assert.ok(Math.abs(await evaluate(thumb + ".getBoundingClientRect().top") - prior) < 1);
    assert.deepEqual(errors, []);
  });
});
