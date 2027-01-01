import assert from "node:assert/strict";
import test from "node:test";
import { createQuoteDraft } from "../../features/quote-center/model/quote-view-model.ts";
import { quoteSnapshotFromBrowser } from "../quotes/model.ts";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next quote tasks filter the whole follow-up list and survive the detail round trip", { timeout: 120000 }, async t => {
  const prior = process.env.WEAVEOPS_FX_LEDGER;
  process.env.WEAVEOPS_FX_LEDGER = "1";
  t.after(() => {
    if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
    else process.env.WEAVEOPS_FX_LEDGER = prior;
  });
  const f = await startFulfillment(t, { withUi: true });
  await f.pool.query("INSERT INTO app_role_permissions SELECT 'drill-finance',key FROM app_permissions ON CONFLICT DO NOTHING");
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, screen, errors }) => {
    const resize = async width => {
      await command("Emulation.setDeviceMetricsOverride", {
        width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 700,
      });
      await until("innerWidth===" + width, "viewport");
    };
    const click = async (selector, label) => {
      const button = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.offsetWidth && !b.disabled && ` +
        (label ? `b.innerText.includes(${JSON.stringify(label)})` : "true") + ")";
      await until("!!" + button, label ?? selector);
      await evaluate(button + ".click()");
    };
    const task = key => `.wp-task-filter [data-task="${key}"]`;
    const total = key => `Number(document.querySelector('${task(key)} .wb-counter')?.textContent)`;
    const rows = "document.querySelectorAll('.wb-quote-row')";
    const search = "document.querySelector('[aria-label=搜索报价]')";
    const active = key => `document.querySelector('.wp-task-filter [aria-pressed=true]')?.dataset.task==='${key}'`;
    const waitFor = (key, count, size) => until(
      `${active(key)} && ${total(key)}===${count} && ${rows}.length===${size}`,
      `${key} task with ${size} of ${count} rows`,
    );
    const styles = () => evaluate("Array.from(document.querySelectorAll('.wb-quote'), b=>b.querySelector('b').textContent).sort()");
    await resize(1440);
    await login("finance");
    await visit("/quote-center?view=board");
    await waitFor("all", 5, 5);
    await until("document.querySelectorAll('.wb-quote img').length===5 && " +
      "[...document.querySelectorAll('.wb-quote img')].every(i=>i.naturalWidth>0) && " +
      "!!document.querySelector('.wp-grid tbody tr')", "seed thumbnails and selected plan");
    assert.equal(await evaluate(total("confirm")), 3, "two plans in a single quote only count once");
    assert.ok(await evaluate(`document.querySelectorAll('.wb-quote .wp-next-action').length>=3 &&
      [...${rows}].every(row=>row.querySelectorAll('.wp-next-action').length<=1)`), "one next action per pending quote");
    assert.equal(await evaluate("document.querySelectorAll('.wp-task-filter [data-task]').length"), 7);
    assert.equal(await evaluate(total("cost")), 5);
    await screen("quote-tasks-all-1440");
    await click(task("negative"));
    await until(`${active("negative")} && ${rows}.length===${total("negative")} &&
      [...${rows}].every(row=>row.querySelector('.wp-next-action[data-task=negative]')?.textContent.includes("−¥"))`,
      "negative confirmed differences");
    await click(task("cost"));
    await waitFor("cost", 5, 5);
    await until("document.querySelectorAll('.wp-next-action[data-task=cost]').length===5", "review hints");

    await click(task("confirm"));
    await waitFor("confirm", 3, 3);
    assert.deepEqual(await styles(), ["JK-318", "PT-042", "SK-222"]);
    assert.equal(await evaluate(total("all")), 5, "sibling totals are independent of the selected task");
    assert.ok(await evaluate(`[...${rows}].every(row=>row.querySelector('.wp-next-action')?.innerText.trim())`));
    await click(".wb-quote", "PT-042");
    await until("document.querySelector('.wb-inspector h2')?.innerText==='PT-042' && " +
      "document.querySelectorAll('.wp-grid tbody tr').length===2", "both unconfirmed plans");
    await until("document.querySelectorAll('.wb-quote img').length===3 && " +
      "[...document.querySelectorAll('.wb-quote img')].every(i=>i.naturalWidth>0)", "filtered thumbnails");
    await screen("quote-tasks-confirm-1440");
    await resize(390);
    await until("document.querySelector('.wp-task-filter')?.offsetWidth>0", "mobile filters");
    assert.ok(await evaluate(`[...document.querySelectorAll('.wp-task-filter,.wb-split .wb-pane:first-child,.wb-quote-row')]
      .every(n=>n.getBoundingClientRect().left>=-1 && n.getBoundingClientRect().right<=innerWidth+1) &&
      [...document.querySelectorAll('.wb-split .wb-pane:first-child,.wb-quote-row')]
      .every(n=>n.scrollWidth<=n.clientWidth+1)`), "no horizontal overflow in the mobile quote list");
    await until("document.querySelectorAll('.wb-quote img').length===3 && " +
      "[...document.querySelectorAll('.wb-quote img')].every(i=>i.naturalWidth>0)", "mobile thumbnails");
    await screen("quote-tasks-confirm-390");
    await click(task("all"));
    await waitFor("all", 5, 5);
    await resize(1440);

    // File an unrelated quote. A task carried into the archived view would hide it.
    await click(".wb-quote", "FX-670");
    await until("document.querySelector('.wb-inspector h2')?.innerText==='FX-670'", "quote to archive");
    await click(".wb-inspector .qc-button-text", "归档报价");
    await click(".qc-modal footer button", "归档");
    await waitFor("all", 4, 4);
    await click(task("confirm"));
    await waitFor("confirm", 3, 3);
    await click(".ops-page-actions button[aria-label=更多报价操作]");
    await click(".qc-list-more-menu button", "查看已归档");
    await until(`${rows}.length===1 && document.querySelector('[aria-label=报价范围]')?.value==='archived'`, "archived row");
    assert.deepEqual(await styles(), ["FX-670"]);
    assert.equal(await evaluate("!!document.querySelector('.wp-task-filter,.wp-next-action')"), false);
    await click(".ops-page-actions button[aria-label=更多报价操作]");
    await click(".qc-list-more-menu button", "返回跟进中");
    await waitFor("all", 4, 4);

    // Add more than a page only after capturing the standard five-style fixture.
    const repository = createQuoteRepository(f.pool);
    for (let i = 1; i <= 26; i++) {
      const id = "TASK-" + String(i).padStart(2, "0");
      const draft = createQuoteDraft(id, "QT-" + id, "2026-12-20");
      draft.revisions[0].baseInfo.quoteStyleNo = id;
      await repository.create(quoteSnapshotFromBrowser(draft));
    }
    await evaluate(search + ".focus()");
    await command("Input.insertText", { text: "TASK-" });
    await waitFor("all", 26, 25);
    await click(task("quote"));
    await waitFor("quote", 26, 25);
    assert.equal(await evaluate(total("confirm")), 0, "search scopes all task counts");
    await click(".qc-batch-selection-toolbar button", "下一页");
    await waitFor("quote", 26, 1);
    const [last] = await styles();
    await click(".wb-quote-open");
    const back = "button[aria-label=返回报价中心]";
    await until(`!!document.querySelector('${back}') && new URLSearchParams(location.search).get('id')===${JSON.stringify(last)}`,
      "filtered quote opens its own pricing page");
    await click(back);
    await waitFor("quote", 26, 1);
    assert.deepEqual(await styles(), [last]);
    assert.equal(await evaluate(search + ".value"), "TASK-");
    await click(task("all"));
    await waitFor("all", 26, 25);
    assert.deepEqual(errors, []);
  });
});
