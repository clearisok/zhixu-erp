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
    execFileSync(runtime, ["-B", "-c", `
import sys, pathlib
sys.path.insert(0, "tests")
from test_invoice_plan import sheet, row
pathlib.Path(sys.argv[1]).write_bytes(sheet(
    row(base="8", amount="8"), row(2, declared="2", base="6", amount="6")
))
`, book], { cwd: source, env: { PATH: process.env.PATH, DATA_DIR: tools.base } });
    const who = async (job) => (await f.request(job, "auth/me")).user.id;
    const admin = await who("planner");
    const staff = await who("finance");
    await f.pool.query("INSERT INTO app_user_roles SELECT id,'role-server-admin' FROM app_users WHERE public_id=$1", [admin]);
    const policy = {
      site: createToolSite(source, "public", tools.socket),
      audience: { upload: new Set(), reconcile: new Set([staff]) },
      enabled: new Set(["plan"]),
    };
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
      assert.equal(await evaluate("!!document.querySelector('#planSettingsLink')"), false);
      await has("× 6.5 ×");
      const { root } = await command("DOM.getDocument");
      const { nodeId } = await command("DOM.querySelector", { nodeId: root.nodeId, selector: "#planFile" });
      await command("DOM.setFileInputFiles", { nodeId, files: [book] });
      await evaluate("document.querySelector('#planTarget').value='14';document.querySelector('#planRun').click()");
      await has("确认金额并重新核算");
      assert.equal(await evaluate("document.querySelector('#planOutput').hidden"), true);
      assert.equal(await evaluate("document.querySelector('#planTrial').disabled"), false);
      assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#planGroups [data-line]'), e=>e.value)"), ["7.49", "6.51"]);
      await screen("plan-trial");
      await size(320);
      await screen("plan-trial-320");
      await evaluate("document.querySelector('#planUpdate').click()");
      await until("!document.querySelector('#planOutput').hidden", "confirmed instructions");
      assert.ok(await evaluate("document.querySelector('#planText').value.includes('14.00 元')"));
      assert.equal((await save(adminCookie, admin, { ...defaultPlanRule, version: 1 })).status, 200);
      await evaluate("document.querySelector('#planCopy').click()");
      await has("上限规则已更新");
      assert.equal(await evaluate("document.querySelector('#planText').value"), "");
      assert.equal(await evaluate("document.querySelector('#planGroups [data-cap]').textContent"), "待重算");
      assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#planGroups [data-line]'), e=>e.value)"), ["7.49", "6.51"]);
      await has("× 6.7 ×");
      await evaluate("document.querySelector('#planUpdate').click()");
      await until("!document.querySelector('#planOutput').hidden", "recalculated after changed limits");
      assert.equal(await evaluate("document.querySelector('#planGroups [data-cap]').textContent"), "7.72");
      await evaluate(`(() => {
        const field = document.querySelector('#planGroups [data-line]');
        field.value = "7.23";
        field.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
      assert.equal((await save(adminCookie, admin, { ...defaultPlanRule, version: 2, taxFactor: "1.12" })).status, 200);
      await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
      await has("× 1.12 ×");
      assert.equal(await evaluate("document.querySelector('#planGroups [data-line]').value"), "7.23");
      assert.equal(await evaluate("document.querySelector('#planGroups input[type=checkbox]').checked"), true);
      assert.equal(await evaluate("document.querySelector('#planOutput').hidden"), true);
      assert.deepEqual(errors, []);
    });
  });
