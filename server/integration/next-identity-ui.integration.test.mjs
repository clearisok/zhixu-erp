import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("Next shares the tab mark, keeps the rail aligned and discloses logout on request", { timeout: 90000 }, async t => {
  const f = await startFulfillment(t, { withUi: true });
  await withDeskBrowser(t, f, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
    const resize = width => command("Emulation.setDeviceMetricsOverride", {
      width, height: width < 600 ? 844 : 960, deviceScaleFactor: 1, mobile: width < 600,
    });
    const key = async (key, code, modifiers = 0) => {
      for (const type of ["rawKeyDown", "keyUp"]) {
        await command("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, modifiers });
      }
    };
    const menu = "document.querySelector('[aria-label=用户菜单]')";
    const exit = "document.querySelector('.wn-user-popover button')";
    const toggle = "document.querySelector('.ops-sidebar-toggle')";
    const brand = async () => {
      await until("!!document.querySelector('.wn-brand i')", "brand");
      const icon = "document.querySelector('link[rel=icon]')";
      assert.equal(await evaluate("document.querySelectorAll('link[rel=icon]').length"), 1);
      assert.equal(await evaluate(icon + ".getAttribute('href')"), "/branding/jingwei.svg");
      assert.ok(await evaluate("getComputedStyle(document.querySelector('.wn-brand i')).backgroundImage.includes(" + icon + ".href)"));
      assert.ok(await evaluate("(()=>{const i=new Image();i.src=" + icon + ".href;return i.decode().then(()=>i.naturalWidth>0)})()"));
      for (const name of ["apple-mobile-web-app-title", "application-name"]) {
        assert.equal(await evaluate(`document.head.querySelector('meta[name="${name}"]').content`), "Weaveops");
      }
      assert.equal(await evaluate("document.head.querySelector('link[rel=apple-touch-icon]').href"), f.origin + "/branding/jingwei-180.png");
      assert.equal(await evaluate("document.head.querySelector('link[rel=manifest]').href"), f.origin + "/branding/weaveops-home.json");
    };
    const rail = async (width, collapsed) => {
      await until("document.querySelector('.ops-sidebar')?.offsetWidth===" + width, "rail size");
      assert.ok(await evaluate("document.querySelector('.ops-sidebar .wn-brand-mark').checkVisibility()"));
      await evaluate("Promise.all(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished.catch(()=>{}))).then(()=>true)");
      const positions = await evaluate(`[...document.querySelectorAll('.ops-sidebar :is(.wn-brand i,.wf-find svg,nav button svg,.wn-manual svg,.ops-user>span)')].map(n=>{
        const r=n.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})`);
      assert.ok(positions.length >= 8);
      assert.ok(positions.every(([x]) => Math.abs(x - (collapsed ? width / 2 : 33)) <= 1), JSON.stringify(positions));
      assert.equal(await evaluate("!!document.querySelector('.ops-sidebar .organization')"), false);
      return positions.map(([,y]) => y);
    };
    const checkMenu = async (name, expanded) => {
      await until(exit + "?.getBoundingClientRect().top>8", "menu visible");
      const [x,y,gap,width,anchor] = await evaluate(`(()=>{
        const a=${menu}.getBoundingClientRect(),b=${exit}.closest('.wn-user-popover').getBoundingClientRect();
        return [b.left-a.left,b.top,a.top-b.bottom,b.width,a.width]})()`);
      assert.equal(x,0);
      assert.ok(y>0 && gap>=5 && gap<=7 && width>=150);
      if (expanded) assert.equal(width, anchor);
      await screen(name);
    };
    // A phone must be able to resolve the full identity before receiving any login cookie.
    await resize(390);
    await visit("/login?returnTo=%2Fquote-center");
    await until("!!document.querySelector('input[name=username]')","login ready");
    await brand();
    const manifest = await command("Page.getAppManifest");
    assert.deepEqual(manifest.errors, []);
    const { name, short_name, start_url, icons } = JSON.parse(manifest.data);
    assert.equal(name, "Weaveops");
    assert.equal(short_name, name);
    assert.equal(start_url, "/");
    const sizes = await evaluate(`Promise.all([
      document.head.querySelector('link[rel=apple-touch-icon]').href,
      ...${JSON.stringify(icons.map(i => new URL(i.src, manifest.url).href))}
    ].map(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return image.naturalWidth + "x" + image.naturalHeight;
    }))`);
    assert.deepEqual(sizes, ["180x180", ...icons.map(i => i.sizes)]);
    assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
    await screen("jingwei-mobile-login");
    await resize(1440);
    await screen("w18-login");
    await login("finance");
    await visit("/quote-center");
    await until("!!document.querySelector('.wb-quote') && !!" + menu, "workspace");
    await brand();
    await until("document.querySelectorAll('.wb-quote img').length===5 && [...document.querySelectorAll('.wb-quote img')].every(i=>i.naturalWidth>0)", "thumbnails");
    const expanded = await rail(186, false);
    await screen("jingwei-expanded");
    await evaluate(menu + ".focus()");
    assert.equal(await evaluate(menu + ".getAttribute('aria-expanded')"), "false");
    await key("ArrowDown",40);
    await until("document.activeElement===" + exit, "focus action");
    await checkMenu("w26-expanded", true);
    await key("Tab",9,8);
    assert.ok(await evaluate("document.activeElement===" + menu));
    await key("Tab",9);
    assert.ok(await evaluate("document.activeElement===" + exit));
    await key("Escape",27);
    await until("document.activeElement===" + menu + " && !" + exit,"escape to user");
    await evaluate(toggle + ".click()");
    assert.deepEqual(await rail(78,true), expanded);
    await screen("w27-collapsed");
    await evaluate(menu + ".click()");
    await checkMenu("w26-collapsed", false);
    await evaluate(menu + ".click()");
    await until("!" + exit, "toggle close");
    await evaluate(toggle + ".click()");
    assert.deepEqual(await rail(186,false), expanded);
    await resize(1060);
    await rail(78,true);
    await screen("w27-compact");
    await evaluate(menu + ".click()");
    await checkMenu("w26-compact", false);
    await resize(390);
    await until("!" + exit + " && !!document.querySelector('[aria-label=打开主导航]')","drawer trigger");
    await evaluate("document.querySelector('[aria-label=打开主导航]').click()");
    await until("!!" + menu,"drawer identity");
    await evaluate(menu + ".click()");
    await until(exit + "?.getBoundingClientRect().bottom<=innerHeight", "logout in drawer");
    await screen("w26-drawer");
    await key("Escape",27);
    await until("!" + exit + " && !!" + menu, "close only disclosure");
    await key("Escape",27);
    await until("!" + menu, "close drawer");
    await resize(1440);
    await until("!!document.querySelector('.qc-user-menu-sidebar')","desktop");
    await command("Network.setBlockedURLs",{ urls: ["*/api/v1/auth/logout"] });
    await evaluate(menu + ".click()");
    await until("!!" + exit,"logout active");
    await evaluate(exit + ".click()");
    await has("退出未完成");
    await until("document.activeElement===" + exit, "retry with keyboard");
    await screen("w26-retry");
    await command("Network.setBlockedURLs",{urls:[]});
    await evaluate(exit + ".click()");
    await until("!!document.querySelector('input[name=username]') && !" + menu,"retry logs out");
    await brand();
    assert.deepEqual(errors,[]);
  });
});
