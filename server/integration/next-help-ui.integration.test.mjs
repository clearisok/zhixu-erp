import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test(
  "Next login, mobile navigation, static titles and both editions of the manual",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const web = process.env.WEAVEOPS_TEST_JUNTO === "1";
    const route = web ? "/manual/web.html" : "/manual/index.html";
    await withDeskBrowser(
      t,
      f,
      async ({
        login,
        visit,
        until,
        evaluate,
        command,
        has,
        screen,
        errors,
      }) => {
        const title = async (name) => {
          if (web)
            await until(
              "document.title===" + JSON.stringify(name + " · WeaveOps Next"),
              name + " tab",
            );
        };
        const link = async (selector) => {
          const query =
            "document.querySelector(" + JSON.stringify(selector) + ")";
          await until(query + "?.offsetWidth>0", selector);
          assert.equal(await evaluate(query + ".getAttribute('href')"), route);
        };
        for (const width of [1440, 390]) {
          await command("Network.clearBrowserCookies");
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 1000,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await visit("/login");
          await has(web ? "登录 WeaveOps" : "登录织序");
          await title("登录");
          assert.equal(
            await evaluate("document.querySelectorAll('.wn-guide,.zx-login-intro,a[href*=manual]').length"),
            0,
          );
          assert.doesNotMatch(await evaluate("document.body.textContent"), /试用账号|启动窗口|Junto 版|使用手册|使用帮助/);
          await screen("login-" + width);
          await login("follow");
          await visit(route);
          await has("打开「订单流程」");
          if (web) {
            await has("权限");
            await title("网页版使用帮助");
            assert.equal(
              await evaluate("document.head.querySelector('link[rel=icon]').getAttribute('href')"),
              "/branding/jingwei.svg",
            );
            for (const label of ["网页登录", "本站登记", "Cargo-GPS 快照"])
              await has(label);
            await screen("guide-" + width);
            assert.equal(
              await evaluate("document.querySelector('footer a').pathname"),
              "/manual/index.html",
            );
            await visit("/manual/index.html");
          }
          assert.equal(
            await evaluate("document.querySelectorAll('article').length"),
            46,
          );
          await visit(
            "/workbench?space=buy&focus=" +
              f.primary +
              "&customer=PRIVATE&amount=12345",
          );
          await has("采购协同");
          await title("采购协同");
          const mobile = width === 390;
          const root = mobile ? ".ops-touch-navigation" : ".ops-sidebar";
          if (mobile)
            await evaluate(
              "document.querySelector('[aria-label=打开主导航]').click()",
            );
          await link(root + " a.wn-manual");
          if (mobile)
            await evaluate(
              "document.querySelector('.ops-touch-navigation a').scrollIntoView({block:'center'})",
            );
          await screen("sidebar-" + width);
          await evaluate(
            "[...document.querySelectorAll('" +
              root +
              " button')].find(b=>b.textContent.includes('生产排单')).click()",
          );
          await until(
            "location.pathname==='/production-scheduling' && !location.search && !document.querySelector('.v5-nav')",
            "navigate directly to schedule management",
          );
          await has("生产计划");
          await title("生产排单");
          await visit("/materials?order=" + f.primary);
          await title("物料追踪");
        }
        assert.deepEqual(errors, []);
      },
    );
  },
);
