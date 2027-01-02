import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { bootstrapAdmin } from "../auth/bootstrap.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next opens login before the workspace and serves guides only to active sessions", { timeout: 90000 }, async t => {
  const f = await startFulfillment(t, { withUi: true, cookieScope: "junto-next" });
  const read = (path, cookie, method = "GET") => fetch(f.origin + path, {
    method, redirect: "manual", headers: cookie ? { Cookie: cookie } : {},
  });
  const entry = async (cookie, expected, method) => {
    const res = await read("/?source=home", cookie, method);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), expected);
    assert.match(res.headers.get("cache-control"), /private, no-store/);
  };
  const login = "/login?returnTo=%2Fworkbench";
  await entry(undefined, login);
  await entry("__Host-weaveops_next=invalid", login, "HEAD");
  const cookie = await f.login("follow");
  await entry(cookie, "/workbench");
  t.mock.method(f.pool, "query", async () => { throw new Error("session check unavailable"); }, { times: 1 });
  await entry(cookie, login);
  await entry(cookie, "/workbench");
  for (const path of ["/manual", "/manual/web.html", "/manual/index.html", "/manual/01.png", "/%6Danual%2Fweb", "/assets/%2e%2e%2fmanual%2f01.png"]) {
    const denied = await read(path);
    assert.equal(denied.status, 401, path);
    assert.match(denied.headers.get("cache-control"), /private, no-store/);
    assert.equal(await denied.text(), "");
    const allowed = await read(path, cookie);
    assert.equal(allowed.status, 200, path);
    assert.match(allowed.headers.get("cache-control"), /private, no-store/);
    await allowed.body.cancel();
  }
  const logout = await fetch(f.origin + "/api/v1/auth/logout", {
    method: "POST", headers: { Cookie: cookie, Origin: f.origin, "X-Zhixu-Request": "1", "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(logout.status, 200);
  await entry(cookie, login);
  assert.equal((await read("/manual/web.html", cookie, "HEAD")).status, 401);

  // The exported HTML can be painted before hydration or any session request.
  for (const path of ["/login", "/workbench", "/order-center"]) {
    const document = await read(path);
    assert.equal(document.status, 200);
    assert.doesNotMatch(await document.text(), /ops-sidebar|ops-topbar|wn-manual|zhixu-build-indicator|\/manual\/|试用账号|Junto 版/);
  }
  const password = randomUUID();
  await bootstrapAdmin(f.pool, { username: "entry.test", displayName: "入口测试", password });
  await withDeskBrowser(t, f, async ({ command, visit, evaluate, until, has, screen, errors }) => {
    const privateUI = ".qc-app-shell,.ops-sidebar,.ops-topbar,.wn-manual,.zhixu-build-indicator,a[href*=manual]";
    const checkPrivateUI = async () => {
      assert.equal(await evaluate(`document.querySelectorAll('${privateUI}').length`), 0);
    };
    for (const width of [390, 1440]) {
      await command("Emulation.setDeviceMetricsOverride", {
        width, height: width === 390 ? 844 : 900, deviceScaleFactor: 1, mobile: width === 390,
      });
      await visit("/");
      await has("保持登录 5 天");
      assert.equal(await evaluate("location.pathname+location.search"), login);
      assert.equal(await evaluate("performance.getEntriesByType('navigation')[0].redirectCount"), 1);
      await checkPrivateUI();
      await screen("entry-" + width);
    }
    const { identifier } = await command("Page.addScriptToEvaluateOnNewDocument", { source: `
      const original = window.fetch;
      window.fetch = async (...args) => {
        if (!window.failOnce && String(args[0]?.url ?? args[0]).includes("/api/v1/auth/me")) {
          await new Promise(resolve => window.failOnce = resolve);
          throw new TypeError("Offline");
        }
        return original(...args);
      };
    ` });
    const link = "/workbench?space=buy#resume";
    await visit(link);
    await until("!!window.failOnce", "session request");
    await checkPrivateUI();
    await screen("checking");
    await evaluate("failOnce()");
    await has("暂时无法确认登录状态");
    await checkPrivateUI();
    await command("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    await evaluate("document.querySelector('[role=alert] button').click()");
    await has("保持登录 5 天");
    await checkPrivateUI();
    assert.equal(await evaluate("new URLSearchParams(location.search).get('returnTo')"), link);
    await evaluate(`(() => {
      for (const [name, value] of [["username","entry.test"],["password",${JSON.stringify(password)}]]) {
        const field = document.querySelector("input[name=" + name + "]");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      document.querySelector("form").requestSubmit();
    })()`);
    await has("采购协同");
    assert.equal(await evaluate("location.pathname+location.search+location.hash"), link);
    await visit("/");
    await until("location.pathname==='/workbench' && !!document.querySelector('.wn-manual')", "signed-in entry");
    assert.deepEqual(errors, []);
  });
});
