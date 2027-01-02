import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import JSZip from "jszip";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { bootstrapAdmin } from "../auth/bootstrap.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next serves a standalone public login, protects the full release and restores private links after sign-in", { timeout: 90000 }, async t => {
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
  const login = "/login";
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
  const publicPage = await (await read(login)).text();
  assert.match(publicPage, /<title>WeaveOps<\/title>/);
  assert.match(publicPage, /property="og:title" content="WeaveOps"/);
  assert.doesNotMatch(publicPage, /assets\/|returnTo|og.png|工作台|报价|订单|排单|manual|build-info/);
  const scripts = await (await read("/entry/login.js")).text();
  assert.ok(scripts.includes("登录 WeaveOps"));
  assert.doesNotMatch(scripts, /quote-center|user-admin|role-quote|权限目录|付款资料|发票|报价|订单|手册|单价|\.xlsx|weaveops-next-junto|Git Commit|Build ID/);
  const publicAssets = new Set([
    "entry/login.css", "entry/login.js", "branding/weaveops-home.json",
    "branding/jingwei.svg", "branding/jingwei-180.png", "branding/jingwei-192.png", "branding/jingwei-512.png",
  ]);
  const files = await readdir("dist/client", { recursive: true, withFileTypes: true });
  const workbooks = [];
  let pages = 0;
  for (const file of files.filter(entry => entry.isFile())) {
    const name = relative(resolve("dist/client"), resolve(file.parentPath, file.name)).split(sep).join("/");
    const path = "/" + name;
    const page = name.endsWith(".html") && !name.startsWith("manual/") && name !== "404.html";
    const response = await read(path, null, page ? "GET" : "HEAD");
    assert.match(response.headers.get("cache-control"), /private, no-store/, path);
    if (page) {
      pages++;
      assert.equal(response.status, 200, path);
      assert.equal(await response.text(), publicPage, path);
    } else {
      assert.equal(response.status, publicAssets.has(name) ? 200 : 401, path);
    }
    if (name.endsWith(".xlsx")) workbooks.push(path);
  }
  assert.ok(pages >= 50);
  assert.equal(workbooks.length, 2);
  const templateEndpoint = "/api/v1/quotes/customer-template";
  assert.equal((await read(templateEndpoint)).status, 401);
  assert.equal((await read(templateEndpoint, cookie)).status, 403);
  let builtInDigest;
  for (const path of workbooks) {
    const filename = path.includes("placeholder") ? "quote-customer-placeholder-v1.xlsx" : "quote-export-template-v1.xlsx";
    const source = await JSZip.loadAsync(await readFile("templates/" + filename));
    const response = await read(path, cookie);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /spreadsheetml/);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!path.includes("placeholder")) builtInDigest = createHash("sha256").update(bytes).digest("hex");
    const clean = await JSZip.loadAsync(bytes);
    for (const [name, entry] of Object.entries(source.files)) {
      if (entry.dir) continue;
      const part = clean.file(name);
      assert.ok(part, name);
      if (["docProps/core.xml", "docProps/custom.xml", "xl/workbook.xml"].includes(name)) {
        assert.doesNotMatch(await part.async("string"), /creator|lastModifiedBy|absPath|<property |[\\/]Users[\\/]/i);
      } else {
        assert.ok((await part.async("nodebuffer")).equals(await entry.async("nodebuffer")), name);
      }
    }
  }
  for (const path of ["/build-info.json", "/.vite/manifest.json", "/toolbox-kit/desk.js", "/toolbox-kit/payment.js", "/toolbox-kit/payment.css", "/workbench.rsc", "/og.png", ...workbooks, "/api/v1/health"]) {
    const denied = await read(path);
    assert.equal(denied.status, 401, path);
    if (!path.startsWith("/api")) assert.equal(await denied.text(), "");
    const signedIn = await read(path, cookie);
    assert.equal(signedIn.status, 200, path);
    await signedIn.body.cancel();
  }
  const tools = await f.serve("enabled", undefined, { site: { assets: new Map() } });
  for (const path of ["/toolbox/upload", "/toolbox/plan", "/toolbox/plan/settings", "/toolbox/reconcile", "/toolbox/reconcile/invoices"]) {
    const res = await fetch(tools + path, { redirect: "manual" });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), publicPage);
  }
  const logout = await fetch(f.origin + "/api/v1/auth/logout", {
    method: "POST", headers: { Cookie: cookie, Origin: f.origin, "X-Zhixu-Request": "1", "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(logout.status, 200);
  await entry(cookie, login);
  for (const path of ["/manual/web.html", "/workbench.rsc", ...workbooks]) {
    assert.equal((await read(path, cookie, "HEAD")).status, 401);
  }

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
    await visit("/basic-settings/templates");
    await has("保持登录 5 天");
    assert.equal(await evaluate("location.pathname+location.search+location.hash"), login);
    assert.doesNotMatch(await evaluate("document.body.innerText"), /候选|Browser|未启用/);
    assert.equal(await evaluate("document.title"), "WeaveOps");
    const requests = await evaluate("performance.getEntriesByType('resource').map(e => new URL(e.name).pathname)");
    assert.ok(requests.includes("/entry/login.js"));
    assert.ok(!requests.some(p => p.startsWith("/assets/") || p.endsWith(".xlsx")));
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
    assert.equal(await evaluate("location.pathname+location.search+location.hash"), login);
    await command("Page.reload");
    await until("performance.getEntriesByType('navigation')[0]?.type==='reload' && !!document.getElementById('login-username')", "clean URL reload");
    assert.equal(await evaluate("location.pathname+location.search+location.hash"), login);
    await evaluate(`(() => {
      for (const [name, value] of [["username","entry.test"],["password",${JSON.stringify(password)}]]) {
        const field = document.querySelector("input[name=" + name + "]");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      document.querySelector("form").requestSubmit();
    })()`);
    await until("document.body?.innerText.includes('采购协同')", "signed-in workspace after document navigation");
    assert.equal(await evaluate("location.pathname+location.search+location.hash"), link);
    await visit("/");
    await until("location.pathname==='/workbench' && !!document.querySelector('.wn-manual')", "signed-in entry");
    assert.equal(await evaluate("document.querySelectorAll('.zhixu-build-indicator').length"), 1);
    const download = await evaluate(`(async () => {
      const response = await fetch(${JSON.stringify(templateEndpoint)});
      const digest = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
      return [response.status, Array.from(new Uint8Array(digest), n=>n.toString(16).padStart(2,"0")).join("")];
    })()`);
    assert.deepEqual(download, [200, builtInDigest]);
    await visit("/basic-settings/templates");
    await has("此模块未在当前候选中启用");
    await evaluate("document.querySelector('[aria-label=用户菜单]').click()");
    await until("!!document.querySelector('.wn-user-popover button')", "logout action");
    await evaluate("document.querySelector('.wn-user-popover button').click()");
    await until("location.pathname==='/login' && !!document.querySelector('#login-username')", "logout from disabled page");
    assert.equal(await evaluate("location.search+location.hash"), "");
    await checkPrivateUI();
    await visit("/order-center");
    await has("保持登录 5 天");
    assert.equal(await evaluate("location.pathname+location.search+location.hash"), login);
    await checkPrivateUI();
    assert.deepEqual(errors, []);
  });
});
