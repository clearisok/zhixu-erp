import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test(
  "Next toolbox · scoped navigation, keyboard search and isolated launches",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const who = async (job) => (await f.request(job, "auth/me")).user.id;
    const finance = await who("finance"),
      buyer = await who("buyer");
    const policy = {
      origin: "https://assistant.example.invalid",
      enabled: new Set(["upload", "plan", "review"]),
      audience: { upload: new Set([finance, buyer]), reconcile: new Set([finance]) },
    };
    const origin = await f.serve("enabled", undefined, policy);
    await withDeskBrowser(
      t,
      { ...f, origin, offlineToolbox: true },
      async ({ command, evaluate, login, visit, until, screen, has, errors }) => {
        const size = (width) =>
          command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width < 600 ? 844 : 960,
            deviceScaleFactor: 1,
            mobile: width < 600,
          });
        const click = (selector) =>
          evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
        const titles = () =>
          evaluate("[...document.querySelectorAll('.toolbox-row strong')].map(n=>n.textContent)");
        const checkRows = async () => {
          await until("document.querySelectorAll('.toolbox-row').length===3", "toolbox rows");
          assert.deepEqual(await titles(), ["发票与合同上传", "开票需求", "付款资料核对"]);
          assert.ok(
            await evaluate(
              "[...document.querySelectorAll('.toolbox-row')].every(a=>a.target==='_blank'&&a.relList.contains('noreferrer')&&a.relList.contains('noopener')&&a.pathname==='/api/v1/toolbox/open/'+a.id.slice(5)&&!a.search)",
            ),
          );
        };
        const search = async (query) => {
          await click("[aria-label=全局搜索]");
          await until("document.activeElement?.getAttribute('role')==='combobox'", "search focus");
          await command("Input.insertText", { text: query });
          await until(
            "document.querySelector('[role=combobox]')?.value===" + JSON.stringify(query),
            "search text",
          );
        };
        await size(1440);
        await login("finance");
        await visit("/workbench");
        await until(
          "!!document.querySelector('.ops-sidebar [aria-label=工具箱]')",
          "desktop entry",
        );
        await click(".ops-sidebar [aria-label=工具箱]");
        await checkRows();
        await until("document.title==='工具箱 · WeaveOps Next'", "static title");
        await evaluate(
          "Promise.all(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished.catch(()=>{}))).then(()=>true)",
        );
        await screen("toolbox-desktop");
        await search("合同上传");
        await until(
          "document.querySelector('#wf-hit-0 b')?.textContent==='发票与合同上传'",
          "alias",
        );
        await command("Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "Enter",
          code: "Enter",
          windowsVirtualKeyCode: 13,
        });
        await until(
          "document.activeElement?.id==='tool-upload' && location.search==='?tool=upload'",
          "locate only",
        );
        assert.equal(
          await evaluate(
            "performance.getEntriesByType('resource').some(e=>e.name.includes('/toolbox/open/'))",
          ),
          false,
        );
        for (const id of ["upload", "plan", "review"]) {
          await until("!document.hidden && document.hasFocus()", "toolbox focused");
          const point = await evaluate(
            "(()=>{const r=document.getElementById('tool-" +
              id +
              "').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()",
          );
          for (const type of ["mousePressed", "mouseReleased"])
            await command("Input.dispatchMouseEvent", {
              type,
              button: "left",
              clickCount: 1,
              ...point,
            });
          let tab;
          for (let attempt = 0; attempt < 80 && !tab; attempt++) {
            const { targetInfos } = await command("Target.getTargets");
            tab = targetInfos.find((target) => target.url === policy.origin + "/#" + id);
            if (!tab) await pause(50);
          }
          assert.ok(tab, "separate tab with fixed fragment " + id);
          assert.equal(tab.canAccessOpener, false);
          await command("Target.closeTarget", { targetId: tab.targetId });
          assert.equal(await evaluate("location.pathname"), "/toolbox");
        }
        await search("对账");
        await until(
          "document.querySelector('#wf-hit-1 b')?.textContent==='付款资料核对'",
          "both billing options",
        );
        await screen("toolbox-search");
        await click("#wf-hit-1");
        await until("document.activeElement?.id==='tool-review'", "selected review");
        for (const width of [390, 320]) {
          await size(width);
          await visit("/workbench");
          await until("!!document.querySelector('[aria-label=打开主导航]')", "mobile menu");
          await click("[aria-label=打开主导航]");
          const mobileLink =
            "[...document.querySelectorAll('.ops-touch-navigation button')].find(b=>b.querySelector('b')?.textContent==='工具箱')";
          await until("!!" + mobileLink, "mobile entry");
          await evaluate(mobileLink + ".click()");
          await checkRows();
          await until("!document.querySelector('.ops-touch-navigation')", "drawer closed");
          await screen("toolbox-" + width);
        }
        policy.enabled.delete("plan");
        await visit("/toolbox");
        await has("入口已停用");
        assert.ok(
          await evaluate(
            "!document.querySelector('#tool-plan').hasAttribute('href') && !!document.querySelector('#tool-review[href]')",
          ),
        );
        await screen("toolbox-disabled");
        await visit("/api/v1/toolbox/open/plan");
        await has("此入口暂不可用，请返回工具箱");
        await command("Network.setBlockedURLs", { urls: [origin + "/api/v1/toolbox"] });
        await visit("/toolbox");
        await has("无法读取工具箱");
        await command("Network.setBlockedURLs", { urls: [] });
        await click(".qc-error-state button");
        await has("入口已停用");
        await login("buyer");
        await evaluate("window.dispatchEvent(new Event('focus'))");
        await until("document.querySelectorAll('.toolbox-row').length===1", "new user");
        assert.deepEqual(await titles(), ["发票与合同上传"]);
        await search("发票对账");
        assert.equal(
          await evaluate("document.querySelector('#wf-results').innerText.includes('付款资料核对')"),
          false,
        );
        await login("planner");
        await visit("/toolbox?tool=upload");
        await has("当前账号没有可用的工具权限");
        assert.equal(
          await evaluate(
            "!!document.querySelector('.toolbox-row,.ops-sidebar [aria-label=工具箱]')",
          ),
          false,
        );
        await visit("/api/v1/toolbox/open/upload");
        await has("当前账号没有此工具的使用权限");
        await command("Network.clearBrowserCookies");
        await visit("/api/v1/toolbox/open/review");
        await until(
          "location.pathname==='/login' && new URLSearchParams(location.search).get('returnTo')==='/toolbox'",
          "login returns to the directory",
        );
        assert.deepEqual(errors, []);
      },
    );
  },
);
