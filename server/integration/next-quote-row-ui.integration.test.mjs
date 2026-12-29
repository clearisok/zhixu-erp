import assert from "node:assert/strict";
import test from "node:test";
import { quoteSnapshotFromBrowser } from "../quotes/model.ts";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { createSyntheticQuoteFixture } from "./quote-fixture.ts";

test("Next quote row previews, arrow opens its own quote and Back restores board context", { timeout: 120000 }, async t => {
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => { delete process.env.WEAVEOPS_FX_LEDGER; });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions VALUES ('drill-buyer','quote.view')");
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, screen, errors }) => {
    const resize = async width => {
      await command("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900,
        deviceScaleFactor: 1, mobile: width < 700 });
      await until("innerWidth===" + width, "viewport");
    };
    const back = "document.querySelector('button[aria-label=返回报价中心]')";
    const rows = "document.querySelectorAll('.wb-quote-row')";
    const pane = "document.querySelector('.wb-split .wb-pane')";
    const search = "document.querySelector('[aria-label=搜索报价]')";
    const preview = "document.querySelector('.wb-inspector h2')?.textContent";
    const selected = "document.querySelector('.wb-quote[aria-pressed=true] b')?.textContent";
    const arrow = "document.querySelector('.wb-quote-open[aria-label=\"打开报价 DR-992\"]')";
    await resize(1440);
    await login("finance");
    await visit("/quote-center?view=board");
    await until(rows + ".length===5 && !!" + arrow, "seed quotes");
    await evaluate("[...document.querySelectorAll('.wb-quote')].find(b=>b.innerText.includes('FX-670')).click()");
    await until(preview + "==='FX-670' && location.pathname==='/quote-center'", "row only previews");
    await until("[...document.querySelectorAll('.wb-quote img')].filter(i=>i.naturalWidth>0).length===5", "style images");
    await evaluate(arrow + ".focus()");
    await screen("W19-board");
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", unmodifiedText: "\r" });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await until("!!" + back + " && new URLSearchParams(location.search).get('id')==='DR-992'", "keyboard opens exact row");
    const sheet = "[...document.querySelectorAll('button')].find(b=>b.innerText==='查看报价单')";
    await until("!!" + sheet + " && location.search.includes('prices=1')", "opens the matching price overview");
    await evaluate(sheet + ".click()");
    const basePage = "[...document.querySelectorAll('.qe-track button')].find(b=>b.textContent==='基础资料')";
    await until("!!" + basePage, "basic information page");
    await evaluate(basePage + ".click()");
    await until("!!document.querySelector('.qc-style-image img')?.naturalWidth", "detail style image");
    await screen("W19-detail");
    await evaluate("document.querySelector('button[aria-label=返回报价版本与价格]').click()");
    await until("!!" + sheet + " && !!" + back, "price overview retains the board return key");
    await evaluate(back + ".click()");
    await until(preview + "==='DR-992'", "editor return selects opened quote");
    await resize(390);
    await until("!!" + arrow + " && " + arrow + ".offsetWidth>=40", "touch target");
    await until("!!document.querySelector('.wb-inspector img')?.naturalWidth && " +
      "[...document.querySelectorAll('.wb-quote img')].filter(i=>i.naturalWidth>0).length>=3", "mobile style images");
    assert.ok(await evaluate(pane + ".scrollWidth<=" + pane + ".clientWidth+1"));
    await screen("W19-mobile");
    const point = await evaluate("(() => {const r=" + arrow + ".getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    await command("Emulation.setTouchEmulationEnabled", { enabled: true });
    await command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await until("!!" + back + " && new URLSearchParams(location.search).get('id')==='DR-992'", "touch opens exact row");
    await evaluate(back + ".click()");
    await until(preview + "==='DR-992'", "mobile return");
    await command("Emulation.setTouchEmulationEnabled", { enabled: false });
    await resize(1440);

    // Populate a second, scrollable results page only in the disposable test database.
    const repository = createQuoteRepository(f.pool);
    for (let i = 1; i <= 42; i++) {
      const quote = createSyntheticQuoteFixture("W19-" + String(i).padStart(3, "0"));
      for (const revision of quote.revisions) {
        revision.imageAttachmentIds = [];
        revision.fileAttachmentIds = [];
        revision.styleImageAttachmentId = null;
        revision.garmentMedia = [];
        revision.baseInfo.quoteStyleNo = quote.id;
      }
      await repository.create(quoteSnapshotFromBrowser(quote));
    }
    const searchFor = async text => {
      await evaluate(search + ".focus()");
      await command("Input.insertText", { text });
    };
    await searchFor("W19-");
    await until(rows + ".length===25 && document.body.innerText.includes('/ 42')", "first filtered page");
    await evaluate("[...document.querySelectorAll('.qc-batch-selection-toolbar button')].find(b=>b.innerText==='下一页').click()");
    await until(rows + ".length===17", "second filtered page");
    await evaluate("(() => { const el=document.querySelector('.wp-rail-title select'); el.selectedIndex=1; el.dispatchEvent(new Event('change',{bubbles:true})); })()");
    await until(rows + ".length===17 && document.querySelector('.wp-rail-title select').selectedIndex===1", "local filter");
    const launch = rows + "[11].querySelector('.wb-quote-open')";
    await evaluate(launch + ".scrollIntoView({block:'center'})");
    const top = await evaluate(pane + ".scrollTop");
    const id = await evaluate(rows + "[11].querySelector('b').textContent");
    assert.ok(top > 0);
    await evaluate(launch + ".click()");
    await until("!!" + back + " && new URLSearchParams(location.search).get('id')===" + JSON.stringify(id), "scrolled detail");
    await evaluate(back + ".click()");
    const restored = rows + ".length===17 && " + selected + "===" + JSON.stringify(id)
      + " && " + search + ".value==='W19-' && document.querySelector('.wp-rail-title select').selectedIndex===1"
      + " && Math.abs(" + pane + ".scrollTop-" + top + ")<=1";
    await until(restored, "editor back restores query, page, phase, selected quote and scroll");
    const returnPath = await evaluate("location.pathname+location.search");
    assert.doesNotMatch(returnPath, /W19-/);
    await evaluate("document.querySelector('.wn-file-buttons button:first-child').click()");
    await until("!!" + back + " && location.search.includes('prices=1')", "versions shortcut");
    await evaluate("history.back()");
    await until(restored, "browser back restores the same context");

    await evaluate("document.querySelector('.wn-file-buttons button:last-child').click()");
    await until("!!" + back + " && !location.search.includes('prices=1') && location.pathname==='/quote-center/detail'", "direct sheet shortcut");
    await evaluate(back + ".click()");
    await until(restored, "the direct sheet has its own board return path");

    // A full reload or an unrelated user cannot recover the prior tab's search.
    await visit(returnPath);
    await until(rows + ".length===25 && " + search + ".value===''", "missing return state uses regular board");
    await login("buyer");
    await visit(returnPath);
    await until(rows + ".length===25 && " + search + ".value===''", "fresh account");
    await searchFor("DR-992");
    await until(rows + ".length===1 && !!" + arrow, "restricted board");
    await evaluate(arrow + ".click()");
    const restrictedBack = "[...document.querySelectorAll('button')].find(b=>b.innerText==='返回报价列表')";
    await until("!!" + restrictedBack + " && document.body.innerText.includes('内部成本受限')", "restricted quote details");
    await evaluate(restrictedBack + ".click()");
    await until(preview + "==='DR-992' && " + search + ".value==='DR-992'", "restricted board restored");
    assert.equal(await evaluate("document.querySelector('.wb-inspector').innerText.includes('单件成本')"), false);
    assert.deepEqual(errors, []);
  });
});
