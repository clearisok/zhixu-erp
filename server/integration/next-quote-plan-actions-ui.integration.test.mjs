import assert from "node:assert/strict";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createQuoteRepository } from "../quotes/repository.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test(
  "Next configures costs before confirmation, locks the revision, exports costs and resumes a staged adjustment across reload",
  { timeout: 150000 },
  async (t) => {
    const prior = process.env.WEAVEOPS_FX_LEDGER;
    process.env.WEAVEOPS_FX_LEDGER = "1";
    t.after(() => {
      if (prior === undefined) delete process.env.WEAVEOPS_FX_LEDGER;
      else process.env.WEAVEOPS_FX_LEDGER = prior;
    });
    const f = await startFulfillment(t, { withUi: true });
    await f.pool.query(
      "INSERT INTO app_role_permissions SELECT 'drill-planner',key FROM app_permissions ON CONFLICT DO NOTHING",
    );
    const quoteId = "SK-222";
    const summary = () =>
      f.request("planner", "quotes/fx-event", { action: "v5.priceSummary", quoteId, includeOrders: true });
    const initial = (await summary()).groups[0].rows[0];
    assert.equal(initial.confirmed, null);
    assert.ok(initial.estimateTotal > 0);
    await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors, temp }) => {
      const button = (name, root = "body") =>
        `[...document.querySelectorAll('${root} button')].find(b=>b.offsetWidth&&!b.disabled&&b.innerText.trim()===${JSON.stringify(name)})`;
      async function click(name, scope) {
        const target = button(name, scope);
        await until("!!" + target, name);
        await evaluate(target + ".click()");
      }
      async function fill(label, text) {
        const el = `document.querySelector('.qc-modal input[aria-label="${label}"]')`;
        await until("!!" + el, label);
        await evaluate(el + ".focus();" + el + ".select()");
        await command("Input.insertText", { text });
        await until(el + ".value===" + JSON.stringify(text), label);
      }
      async function select() {
        await visit("/quote-center?view=board");
        const plan = "[...document.querySelectorAll('.wb-quote')].find(b=>b.innerText.includes('SK-222'))";
        await until("!!" + plan, "list");
        await evaluate(plan + ".click()");
        await until(
          "document.querySelector('.wb-inspector h2')?.innerText.includes('SK-222') && !!document.querySelector('.wp-actions')",
          "skirt",
        );
      }
      const modalGone = async () => until("!document.querySelector('.qc-modal')", "command completed");
      await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
      await login("planner");
      await select();
      try {
        const readCost = async (revision = "V1") => {
          await click("成本明细");
          await until("!!document.querySelector('.pe-view .pe-fees')", "cost breakdown");
          assert.equal(await evaluate("document.querySelector('.pe-view header p').innerText"), revision + " · 基础价格");
          assert.ok(await evaluate(`(() => {
            const material = document.querySelector('.pe-materials tbody td:last-child');
            const labor = document.querySelector('.pe-fees tbody td:last-child');
            return Math.abs(material.getBoundingClientRect().right - labor.getBoundingClientRect().right) < 1;
          })()`), "material amounts and labor costs align");
          assert.equal(await evaluate("document.querySelectorAll('.pe-view input, .pe-view textarea').length"), 0);
          assert.equal(await evaluate("!!" + button("保存本方案")), false);
          assert.ok(await evaluate("parseFloat(getComputedStyle(document.querySelector('.pe-lines tbody td')).fontSize) >= 13"));
        };
        await readCost();
        assert.equal(await evaluate("!!document.querySelector('.pe-view select')"), false);
        await click("关闭", ".pe-view");
        await visit("/quote-center/detail?id=SK-222");
        await click("保存成本，填写报价");
        await click("配置成本");
        await fill("工价（USD / 件）", "2.60");
        await screen("cost-configure");
        await click("保存本方案");
        await modalGone();
        const edited = (await summary()).groups[0].rows[0];
        assert.ok(edited.estimateTotal > initial.estimateTotal);
        assert.equal(edited.quoted, initial.quoted);
        await select();
        await click("确认价格");
        await fill("客户确认价（¥ / 件）", "10.00");
        await fill("确认依据", "试单核价");
        await screen("v3-low-price");
        await fill("客户确认价（¥ / 件）", "48.50");
        await screen("v3-confirm");
        await click("确认并留档");
        await modalGone();
        await has("调价试算");
        const verified = (await summary()).groups[0].rows[0];
        assert.equal(Number(verified.confirmed), 48.5);
        assert.equal(verified.frozenEstimate, edited.estimateTotal);
        const overview = await f.request("planner", "quotes/fx-event", { action: "v5.overview", quoteId });
        assert.equal(overview.prices.find((p) => p.price.id === verified.id)?.evidence, "试单核价");
        await readCost();
        assert.equal(await evaluate("!!document.querySelector('.pe-view option[value=confirmed]')"), false);
        await screen("cost-locked");
        const downloadPath = join(temp, "estimate-download");
        await mkdir(downloadPath);
        await command("Browser.setDownloadBehavior", { behavior: "allow", downloadPath });
        await click("导出 Excel", ".pe-view");
        await t.waitFor(async () => assert.ok((await readdir(downloadPath)).some(name => name.endsWith(".xlsx"))), { timeout: 10000 });
        const filename = (await readdir(downloadPath)).find(name => name.endsWith(".xlsx"));
        assert.equal((await readFile(join(downloadPath, filename))).subarray(0, 2).toString(), "PK");
        await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await until("document.querySelector('.pe-view').scrollWidth <= document.querySelector('.pe-view').clientWidth+1", "narrow estimate");
        await screen("cost-390");
        await click("关闭", ".pe-view");
        await modalGone();
        await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
        await has("调价试算");
        await click("调价试算");
        await click("客户议价");
        await fill("新客户确认价（¥ / 件）", "48.20");
        await screen("v3-negotiation");
        await click("汇率变化");
        await fill("调整后汇率 USD/CNY", "6.60");
        await click("发起调价");
        await fill("调价原因", "汇率回落");
        await screen("v3-adjust");
        await click("暂存待确认");
        await modalGone();
        const held = (await summary()).groups[0];
        assert.ok(held.pendingAdjustment);
        assert.equal(held.rows.length, 1);
        await select();
        await click("待确认调价");
        await fill("客户确认依据", "试单复核");
        await screen("v3-resume");
        await click("确认调价");
        await modalGone();
        await has("调价 1 次");
        const updated = (await summary()).groups[0];
        assert.equal(updated.rows.length, 2);
        assert.equal(Number(updated.rows[0].confirmed), 48.2);
        assert.equal(updated.rows[0].quoted, edited.quoted);
        assert.equal(updated.rows[0].frozenEstimate, updated.rows[0].estimateTotal);
        assert.ok(updated.rows[0].estimateTotal < edited.estimateTotal);
        assert.equal(updated.rows[1].frozenEstimate, edited.estimateTotal);
        assert.ok(!updated.pendingAdjustment);
        await until(
          "document.querySelector('.wb-feature img')?.naturalWidth>0 && document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.naturalWidth>0)",
          "loaded style images",
        );
        await screen("v3-confirmed");
        await click("调价 1 次");
        await has("汇率回落");
        await until(
          "document.querySelector('.wp-tools b')?.innerText.includes('V1 · 基础价格')",
          "legacy revision without a short name",
        );
        await screen("v3-history");

        // A new revision starts unconfirmed even if the older one was confirmed.
        // Confirm only the first option and check both the rail and the two groups.
        const pants = "[...document.querySelectorAll('.wb-quote')].find(b=>b.innerText.includes('PT-042'))";
        const repo = createQuoteRepository(f.pool);
        const pending = await repo.getById("PT-042");
        const revision = pending.quote.revisions.find(r => r.revisionId === pending.quote.defaultRevisionId);
        const sibling = revision.priceVersions[1];
        const originalLength = sibling.fabrics[0].segmentLengthCm;
        sibling.fabrics[0].segmentLengthCm = null;
        await repo.save(pending.quote, pending.version);
        const openPants = async () => {
          await visit("/quote-center?view=board");
          await until("!!" + pants, "revised quote loaded");
          await evaluate(pants + ".click()");
          await until(
            "document.querySelector('.wb-inspector h2')?.innerText.includes('PT-042') && document.querySelectorAll('.wp-actions').length===2",
            "two revised plans",
          );
          await click("确认价格");
        };
        await openPants();
        await until("document.querySelector('.qc-first-check')?.innerText.includes('段长')", "first confirmation lists incomplete fields");
        await screen("first-check");
        await click("补成本", ".qc-first-check");
        await until("document.activeElement?.matches('#quote-section-fabrics .ws-entry:not([hidden]) .is-segment input')",
          "missing fabric length is focused on the sibling's own cost page");
        assert.equal(await evaluate("new URL(location.href).searchParams.get('plan')"), sibling.id);
        assert.equal(await evaluate("document.querySelector('.qe-flow [aria-current=page]').innerText"), "成本");
        await command("Input.insertText", { text: String(originalLength) });
        await click("保存草稿");
        await has("已最新");
        assert.equal((await repo.getById("PT-042")).quote.revisions.find(r => r.revisionId === revision.revisionId)
          .priceVersions[1].fabrics[0].segmentLengthCm, originalLength);
        await openPants();
        await fill("客户确认价（¥ / 件）", "45.20");
        await fill("确认依据", "改版核价");
        await until("!!document.querySelector('.qc-first-check input[type=checkbox]')", "exception choice");
        await evaluate("document.querySelector('.qc-first-check input[type=checkbox]').click()");
        await fill("例外原因", "保留原方案供订单核对");
        await screen("first-exception");
        await click("确认并留档");
        await modalGone();
        await until(pants + "?.innerText.includes('部分确认')", "partial confirmation");
        await has("客户已确认");
        await has("待客户确认");
        const result = await f.request("planner", "quotes/fx-event", { action: "v5.priceSummary", quoteId: "PT-042" });
        const plans = result.groups.filter((g) => g.current);
        assert.equal(plans.filter((g) => g.rows[0].confirmed != null).length, 1);
        assert.equal(plans.filter((g) => g.rows[0].confirmed == null).length, 1);
        await until(
          "document.querySelector('.wb-feature img')?.naturalWidth>0 && document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.naturalWidth>0)",
          "loaded style images",
        );
        await screen("v3-partial");
        await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await click("确认价格");
        await fill("客户确认价（¥ / 件）", "50.75");
        await until(
          "document.querySelector('.qc-modal').scrollWidth<=document.querySelector('.qc-modal').clientWidth+1",
          "narrow confirmation form",
        );
        await screen("v3-confirm-390");
        await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
        await visit("/quote-center/detail?id=PT-042");
        await has("本版明细已锁定");
        const currentPage = "document.querySelector('.qe-flow [aria-current=page]')?.innerText";
        await until(currentPage + "==='报价'", "confirmed quote opens at pricing");
        await until("!!document.querySelector('fieldset.qc-editor-surface:disabled')", "partial confirmation locks the revision");
        await until("!!" + button("更新报价版本"), "create a fresh revision");
        assert.equal(await evaluate("!!" + button("配置成本")), false);
        await screen("revision-locked");
        await click("成本", ".qe-flow nav");
        await until(currentPage + "==='成本'", "review locked cost");
        assert.equal(await evaluate("!!" + button("配置成本")), false);
        assert.equal(await evaluate("!!" + button("成本设置")), false);
        assert.equal(await evaluate("!!document.querySelector('#quote-section-labor input:enabled, .qe-cost-review input:enabled')"), false);
        await click("基础资料", ".qe-flow nav");
        await until(currentPage + "==='基础资料' && !!document.querySelector('#quote-section-base-info')", "review locked base");
        assert.equal(await evaluate("!!document.querySelector('.ws-facts input:enabled:not([readonly])')"), false);
        const otherPlan = await evaluate("document.querySelector('.plan-switch button[aria-pressed=false]').innerText");
        await evaluate("document.querySelector('.plan-switch button[aria-pressed=false]').click()");
        await until("document.querySelector('.plan-switch button[aria-pressed=true]')?.innerText===" + JSON.stringify(otherPlan), "switched plan");
        assert.equal(await evaluate(currentPage), "基础资料", "switching plans preserves the page");
        await click("报价", ".qe-flow nav");
        await until("!!document.querySelector('fieldset.qc-editor-surface:disabled')", "other plan remains locked");
        await until("!!" + button("客户确认"), "pending plan may still confirm");
        await click("更新报价版本");
        await click("更新");
        await click("复制后更新");
        await until("!!document.querySelector('.qc-revision-update-form .qc-select-trigger')", "revision dialog");
        await evaluate("document.querySelector('.qc-revision-update-form .qc-select-trigger').click()");
        await click("面料价格变化");
        await fill("报价简称", "换面料");
        await click("确认创建新报价版本");
        await until(currentPage + "==='基础资料'", "fresh revision starts at basics");
        assert.equal(await evaluate("!!document.querySelector('#quote-section-labor, .qe-amounts')"), false);
        await screen("revision-editable");
        await click("下一步，填写成本");
        await until("!!document.querySelector('fieldset.qc-editor-surface:enabled') && !!" + button("保存成本，填写报价"), "unlocked costs");
        await screen("revision-cost");
        await click("保存成本，填写报价");
        await until("!!document.querySelector('.qe-amounts') && !!" + button("配置成本"), "reviewed starting price");
        await screen("revision-price");
        await visit("/quote-center?view=board");
        const dress = "[...document.querySelectorAll('.wb-quote')].find(b=>b.innerText.includes('DR-992'))";
        await until("!!" + dress, "dress");
        await evaluate(dress + ".click()");
        await until("document.querySelector('.wb-inspector h2')?.innerText.includes('DR-992') && !!document.querySelector('.wp-actions')", "confirmed");
        await readCost("V2");
        assert.equal(await evaluate("!!document.querySelector('.pe-view select')"), false);
        await screen("cost-confirmed");
        await click("关闭", ".pe-view");
        await click("版本与价格", ".wn-file-buttons");
        await click("查看报价单", ".lv-summary");
        await has("本版明细已锁定");
        assert.ok(await evaluate("new URLSearchParams(location.search).has('revision')"));
        await click("更新报价版本");
        await click("更新");
        await click("复制后更新");
        await until("!!document.querySelector('.qc-revision-update-form .qc-select-trigger')", "revision dialog");
        await evaluate("document.querySelector('.qc-revision-update-form .qc-select-trigger').click()");
        await click("面料价格变化");
        await fill("报价简称", "样板改小");
        const firstOrder = "document.querySelector('.qr-follow input[type=checkbox]')";
        await until(firstOrder + "?.checked", "linked order selected by default");
        await screen("revision-follow-all");
        await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await until("innerWidth===390 && document.querySelector('.qr-follow').getBoundingClientRect().right <= innerWidth", "order picker fits narrow screen");
        await screen("revision-follow-mobile");
        await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
        await evaluate(firstOrder + ".click()");
        await has("已选 0 / 1 单");
        await click("全选", ".qr-follow");
        await until(firstOrder + "?.checked", "select orders again");
        await click("取消全选", ".qr-follow");
        await until("!" + firstOrder + ".checked", "explicitly empty order list");
        await evaluate(firstOrder + ".click()");
        await click("确认创建新报价版本");
        await until(currentPage + "==='基础资料'", "fresh revision starts at basics");
        await has("待客户确认");
        await screen("new-revision-base");
        if (!await evaluate("!!" + button("报价版本"))) await evaluate("document.querySelector('button[aria-label=更多报价操作]').click()");
        await click("报价版本");
        await until("document.querySelector('.qc-revision-manager details summary')?.innerText.includes('1 单')", "saved follow-up history");
        await evaluate("document.querySelector('.qc-revision-manager details summary').click()");
        await has("SO-00000003");
        await screen("follow-history");
        await click("关闭", ".qc-revision-manager-modal");
        await modalGone();
        await evaluate("history.back()");
        await until("!!document.querySelector('.lv-summary')", "browser back after revision");
        assert.match(await evaluate("document.querySelector('.lv-revisions [aria-pressed=true]').innerText"), /样板改小/);
        assert.ok(await evaluate("[...document.querySelectorAll('.lv-summary')].every(x=>x.innerText.includes('待确认'))"));
        await visit("/quote-center?view=board");
        await until("!!" + dress, "updated dress");
        await evaluate(dress + ".click()");
        await has("跟进 样板改小");
        assert.match(await evaluate(dress + ".innerText"), /未确认/);
        assert.ok(await evaluate("document.querySelector('.wb-inspector').innerText.includes('待客户确认')"));
        await has("订单按 V2 计价");
        await until("document.querySelector('.wb-feature img')?.naturalWidth>0", "style image");
        await screen("follow-board");
        await click("版本与价格", ".wn-file-buttons");
        await until("document.querySelector('.lv-follow')?.innerText.includes('样板改小')", "follow-up on new revision");
        await has("订单按 V2 计价");
        await has("109.30");
        assert.equal(await evaluate("document.querySelectorAll('.lv-order').length"), 1);
        await until("document.querySelector('.qc-card img')?.naturalWidth>0", "version image");
        await screen("follow-prices");
        assert.deepEqual(errors, []);
      } catch (error) {
        await screen("v3-failure");
        t.diagnostic(await evaluate("document.body.innerText.slice(-540)"));
        throw error;
      }
    });
  },
);
