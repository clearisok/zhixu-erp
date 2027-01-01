import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { isolatedTools, missing, source, runtime } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";
import { defaultPlanRule } from "../toolbox-plan-rules.ts";

test("invoice plan · administrator rules, constrained trial, confirmation and stale results",
  { skip: missing, timeout: 100000 }, async (t) => {
    const f = await startFulfillment(t);
    const tools = await isolatedTools(t);
    const book = join(tools.base, "trial.xlsx");
    const fees = join(tools.base, "fees.xlsx");
    execFileSync(runtime, ["-B", "-c", `
import sys, pathlib
sys.path.insert(0, "tests")
from test_invoice_plan import sheet, row
pathlib.Path(sys.argv[1]).write_bytes(sheet(
    row(base="8", amount="8"), row(2, declared="2", base="6", amount="6")
))
pathlib.Path(sys.argv[2]).write_bytes(sheet(
    row(supplier_invoice="A", invoice_quantity="8"),
    row(2, declaration="", description="SHIPPING AND HANDLING",
        quantity="", invoice_quantity="", supplier_invoice="A")
))
`, book, fees], { cwd: source, env: { PATH: process.env.PATH, DATA_DIR: tools.base } });
    const who = async (job) => (await f.request(job, "auth/me")).user.id;
    const admin = await who("planner");
    const staff = await who("finance");
    await f.pool.query("INSERT INTO app_user_roles SELECT id,'role-server-admin' FROM app_users WHERE public_id=$1", [admin]);
    const policy = {
      site: createToolSite(source, "public", tools.socket, "intranet"),
      audience: { upload: new Set(), reconcile: new Set([staff]) },
      enabled: new Set(["plan"]),
    };
    assert.equal(policy.site.writes, false);
    const origin = await f.serve("enabled", undefined, policy);
    const settings = "/toolbox/plan/settings";
    const rules = "/api/v1/toolbox/plan-rule";
    const staffCookie = await f.login("finance", origin);
    const adminCookie = await f.login("planner", origin);
    const get = (path, cookie) => fetch(origin + path, { headers: { cookie }, redirect: "manual" });
    assert.equal((await get(settings, adminCookie)).status, 403);
    policy.audience.reconcile.add(admin);
    assert.equal((await get(settings, staffCookie)).status, 403);
    assert.equal((await get(settings, "")).status, 303);
    assert.equal((await get(settings + "?admin=1", adminCookie)).status, 404);
    const headers = (cookie, actor) => ({
      cookie, origin, "X-Zhixu-Request": "1", "X-Zhixu-Current-User": actor,
    });
    const save = (cookie, actor, body, from = origin) => fetch(origin + rules, {
      method: "POST", body: JSON.stringify(body),
      headers: { ...headers(cookie, actor), "Content-Type": "application/json", origin: from },
    });
    assert.equal((await save(staffCookie, staff, defaultPlanRule)).status, 403);
    assert.equal((await save(staffCookie, admin, defaultPlanRule)).status, 409);
    assert.equal((await save(adminCookie, admin, defaultPlanRule, "https://bad.invalid")).status, 403);
    assert.equal((await save(adminCookie, admin, { ...defaultPlanRule, actor: admin })).status, 400);

    const calculate = async (version, target = "14") => {
      const body = new FormData();
      body.set("file", new Blob([await readFile(book)]), "trial.xlsx");
      body.set("target", target);
      return fetch(origin + "/api/v1/toolbox/tasks/instructions", {
        method: "POST", body,
        headers: {
          ...headers(staffCookie, staff), "X-Plan-Version": version,
          "X-Plan-Rule": JSON.stringify({ ...defaultPlanRule, exchangeRate: "100" }),
        },
      });
    };
    const short = await (await calculate("0", "24")).json();
    assert.match(short.note, /还差 0.84 元/);
    assert.equal(short.groups[0].purpose, "内销");
    assert.equal(short.trial, false);
    const adjusted = await (await calculate("0", "13.90")).json();
    assert.equal(adjusted.trial, true);
    assert.equal(adjusted.text, "");
    assert.equal(adjusted.net, "-0.10");
    assert.match(adjusted.note, /1 项调减 0.28 元，1 项调增 0.18 元/);
    assert.equal(adjusted.difference, "0.00");
    assert.deepEqual(adjusted.groups.map((g) => g.sum), ["7.72", "6.18"]);
    assert.ok(adjusted.groups.every((g) => g.purpose === "退税候选"));
    await withDeskBrowser(t, { ...f, origin }, async ({ login, visit, has, command, evaluate, screen, until, errors }) => {
      const size = (width) => command("Emulation.setDeviceMetricsOverride", {
        width, height: width < 600 ? 844 : 960, deviceScaleFactor: 1, mobile: width < 600,
      });
      await size(1440);
      await login("planner");
      await visit("/toolbox/plan");
      assert.equal(await evaluate("document.querySelector('#planSettingsLink').pathname"), settings);
      await visit(settings);
      await has("772.24 元");
      await screen("plan-settings");
      for (const width of [390, 320]) {
        await size(width);
        await screen("plan-settings-" + width);
      }
      const rate = (s) => evaluate(`(() => {
        const input = document.querySelector('[name=exchangeRate]');
        input.value=${JSON.stringify(s)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await rate("0");
      assert.equal(await evaluate("document.querySelector('[type=submit]').disabled"), true);
      await rate("6.5");
      await has("749.19 元");
      await evaluate("document.querySelector('[type=submit]').click()");
      await has("已保存");
      await has("当前版本 1");
      assert.equal((await save(adminCookie, admin, defaultPlanRule)).status, 409);
      assert.equal((await calculate("0")).status, 409);
      await size(1440);
      await login("finance");
      await visit("/toolbox/plan");
      await evaluate("document.querySelector('#planNew').click()");
      await until("!!document.querySelector('#planForm').getClientRects().length", "new invoice plan");
      assert.equal(await evaluate("document.documentElement.dataset.intranet"), "true");
      assert.equal(await evaluate("!!document.querySelector('#planSettingsLink')"), false);
      const formula = (factor) => until(
        "document.querySelector('#planAdjust #planFormula')?.textContent.includes(" + JSON.stringify("× " + factor + " ×") + ")",
        "current rule " + factor,
      );
      const previewVisible = "!document.querySelector('#planPreview').hidden && document.querySelector('#planPreview').getClientRects().length";
      const review = async () => {
        await evaluate("document.querySelector('#planReviewTab').click()");
        await until("document.querySelector('#planAdjust #planGroups').getClientRects().length", "invoice review");
      };
      const supplier = async () => {
        await evaluate("document.querySelector('#planSupplierTab').click()");
        await until(previewVisible, "supplier preview");
      };
      const internal = /退税候选|上限|原额|净调整|试算|规则版本/;
      const printable = async () => {
        await command("Emulation.setEmulatedMedia", { media: "print" });
        const page = await evaluate("document.body.innerText.trim()");
        await command("Emulation.setEmulatedMedia", { media: "screen" });
        return page;
      };
      const { root } = await command("DOM.getDocument");
      const { nodeId } = await command("DOM.querySelector", { nodeId: root.nodeId, selector: "#planFile" });
      await command("DOM.setFileInputFiles", { nodeId, files: [book] });
      await evaluate("document.querySelector('#planTarget').value='14';document.querySelector('#planRun').click()");
      await until(previewVisible, "balanced draft visible without an extra click");
      await has("确认金额");
      await formula("6.5");
      const draft = await evaluate("document.querySelector('#planPreview').innerText");
      for (const value of ["开票需求", adjusted.buyer, adjusted.supplier, "棉布", "14.00"])
        assert.ok(draft.includes(value), "supplier document is missing a required field");
      assert.doesNotMatch(draft, internal);
      const invoices = await evaluate("Array.from(document.querySelectorAll('#planPreview tbody'), body=>body.innerText)");
      assert.equal(invoices.length, 2);
      assert.equal(await evaluate("Array.from(document.querySelectorAll('#planPreview tbody tr')).filter(row => row.innerText.includes('棉布')).length"), 2);
      assert.match(invoices[0], /7\.49/);
      assert.match(invoices[1], /6\.51/);
      assert.equal(await evaluate("document.querySelector('#planOutput').hidden"), true);
      assert.equal(await evaluate("document.querySelector('#planText').value"), "");
      assert.equal(await printable(), "");
      await screen("plan-trial");
      for (const width of [390, 320]) {
        await size(width);
        await screen("plan-trial-" + width);
        assert.ok(await evaluate("document.querySelector('#planPreview .planItem').clientWidth > 75"));
      }
      await review();
      assert.equal(await evaluate("document.querySelector('#planTrial').disabled"), false);
      assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#planGroups [data-line]'), e=>e.value)"), ["7.49", "6.51"]);
      await screen("plan-review-320");
      await size(1440);
      await screen("plan-review");
      await supplier();
      await evaluate("document.querySelector('#planUpdate').click()");
      await until("!document.querySelector('#planOutput').hidden", "confirmed instructions");
      await until(previewVisible, "confirmed supplier document");
      const text = await evaluate("document.querySelector('#planText').value");
      for (const value of ["棉布", "D1", "D2", "7.49", "6.51", "14.00 元"])
        assert.ok(text.includes(value), "confirmed text is missing a required field");
      assert.doesNotMatch(text, internal);
      const printed = await printable();
      assert.doesNotMatch(printed, internal);
      assert.doesNotMatch(printed, /trial\.xlsx|重新匹配|核对与调整|复制开票需求|WeaveOps/);
      for (const field of [adjusted.buyer, adjusted.supplier, "D1", "D2", "7.49", "6.51", "14.00"])
        assert.ok(printed.includes(field), "missing field in print layout");
      await screen("plan-confirmed");
      // Keep the test browser isolated from the system printer and clipboard.
      await evaluate(`(() => {
        window.printCount = 0;
        window.print = () => { window.printCount++; };
        Object.defineProperty(navigator, 'clipboard', { value: {
          writeText: async value => { window.copiedPlan = value; }
        }});
        document.querySelector('#planPrint').click();
      })()`);
      await until("window.printCount===1", "print confirmed document");
      await evaluate("document.querySelector('#planCopy').click()");
      await until("!!window.copiedPlan", "copy confirmed document");
      assert.equal(await evaluate("window.copiedPlan"), text);
      assert.equal((await save(adminCookie, admin, { ...defaultPlanRule, version: 1 })).status, 200);
      await evaluate("window.copiedPlan='';document.querySelector('#planCopy').click()");
      await has("上限规则已更新");
      assert.equal(await evaluate("window.copiedPlan"), "");
      assert.equal(await evaluate("document.querySelector('#planOutput').hidden"), true);
      assert.equal(await evaluate("document.querySelector('#planPreview').hidden"), true);
      assert.equal(await evaluate("document.querySelector('#planText').value"), "");
      assert.equal(await evaluate("document.querySelector('#planGroups [data-cap]').textContent"), "待重算");
      assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#planGroups [data-line]'), e=>e.value)"), ["7.49", "6.51"]);
      await formula("6.7");
      await evaluate("document.querySelector('#planUpdate').click()");
      await until("!document.querySelector('#planOutput').hidden", "recalculated after changed limits");
      assert.equal(await evaluate("document.querySelector('#planGroups [data-cap]').textContent"), "7.72");
      await review();
      await evaluate(`(() => {
        const field = document.querySelector('#planGroups [data-line]');
        field.value = "7.23";
        field.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
      assert.equal(await evaluate("document.querySelector('#planOutput').hidden"), true);
      assert.equal(await evaluate("document.querySelector('#planText').value"), "");
      assert.equal((await save(adminCookie, admin, { ...defaultPlanRule, version: 2, taxFactor: "1.12" })).status, 200);
      await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
      await formula("1.12");
      assert.equal(await evaluate("document.querySelector('#planGroups [data-line]').value"), "7.23");
      assert.equal(await evaluate("document.querySelector('#planGroups input[type=checkbox]').checked"), true);
      assert.equal(await evaluate("document.querySelector('#planOutput').hidden"), true);
      await evaluate("document.querySelector('#planGroups input[type=checkbox]').click();document.querySelector('#planUpdate').click()");
      await until("!document.querySelector('#planResult').inert", "recalculated with outstanding balance");
      assert.ok(await evaluate("document.querySelector('#planBalance').hasAttribute('data-warn')"));
      assert.equal(await evaluate("document.querySelector('#planSupplierTab').disabled"), true);
      assert.equal(await evaluate("document.querySelector('#planPreview').childElementCount"), 0);
      await evaluate(`(() => {
        const target = document.querySelector('#planTarget');
        target.value = "6.51";
        target.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#planUpdate').click();
      })()`);
      await until(previewVisible, "rebalanced with one selected group");
      assert.match(await evaluate("document.querySelector('#planPreview').innerText"), /D2/);
      assert.doesNotMatch(await evaluate("document.querySelector('#planText').value"), /D1/);
      await command("DOM.setFileInputFiles", { nodeId, files: [fees] });
      assert.equal(await evaluate("document.querySelector('#planResult').hidden"), true);
      assert.equal(await evaluate("document.querySelector('#planText').value"), "");
      assert.equal(await evaluate("document.querySelector('#planPreview').childElementCount"), 0);
      await evaluate("document.querySelector('#planTarget').value='14';document.querySelector('#planRun').click()");
      await until(previewVisible, "domestic invoice with fee");
      const domestic = await printable();
      for (const label of ["内销", "Invoice Number A", "SHIPPING AND HANDLING", "不列数量", "14.00"])
        assert.ok(domestic.includes(label), "domestic invoice or fee omitted");
      assert.doesNotMatch(domestic, /出口|不一致|原表/);
      assert.equal(await evaluate("document.querySelectorAll('#planPreview tbody').length"), 1);
      assert.deepEqual(errors, []);
    });
  });
