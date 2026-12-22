import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { prepareTwoPages } from "./next-fulfillment-timing.mjs";

test(
  "order center at native Chrome 125% zoom keeps counts, filters and paging visible",
  { timeout: 90000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await prepareTwoPages(f);
    const nativeZoom = 1.25;
    await withDeskBrowser(
      t,
      { ...f, nativeZoom },
      async ({
        command,
        login,
        visit,
        until,
        evaluate,
        has,
        screen,
        errors,
      }) => {
        await login("follow");
        await visit("/order-center");
        await has("1–50 / 51");
        await evaluate(
          "document.querySelector('.wb-tabs button:last-child').click()",
        );
        await until(
          "!!document.querySelector('.oc-server-order-table table')",
          "order detail table",
        );
        const { windowId } = await command("Browser.getWindowForTarget");
        const measurements = [];
        const toggle = "document.querySelector('.ops-sidebar-toggle')";
        const summary =
          "document.querySelector('.oc-server-order-toolbar .qc-toolbar-summary')";
        const settle = () =>
          evaluate(
            "document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))",
          );
        for (const pixels of [1024, 1100, 1180, 1240, 1280, 1366, 1440]) {
          await command("Browser.setWindowBounds", {
            windowId,
            bounds: { width: pixels, height: 960 },
          });
          await until(
            `outerWidth===${pixels} && Math.abs(innerWidth*devicePixelRatio-outerWidth)<2`,
            "native window width",
          );
          await settle();
          const nav = await evaluate("!!" + toggle);
          assert.equal(nav, Math.round(pixels / nativeZoom) >= 1100);
          for (const side of nav ? ["expanded", "collapsed"] : ["compact"]) {
            if (nav) {
              const chosen = `document.querySelector('.ops-shell').dataset.sidebarState==='${side}'`;
              if (!(await evaluate(chosen)))
                await evaluate(toggle + ".click()");
              await until(chosen, side);
            }
            await settle();
            const m = await evaluate(`(()=>{
          const host=document.querySelector('.oc-server-order-toolbar');
          const counter=${summary};
          const c=counter.getBoundingClientRect();
          const controls=[...host.querySelectorAll(".qc-search-field,button,select")].filter(el=>el.offsetWidth);
          const overlap=Math.max(0,...controls.map(el=>{
            const r=el.getBoundingClientRect();
            if(r.bottom<=c.top || r.top>=c.bottom) return 0;
            return Math.min(c.right,r.right)-Math.max(c.left,r.left);
          }));
          return {
            pixels:outerWidth,width:innerWidth,ratio:devicePixelRatio,pinch:visualViewport.scale,
            count:c.width,rows:counter.innerText,
            search:host.querySelector('.qc-search-field').getBoundingClientRect().width,
            overlap,overflow:host.scrollWidth-host.clientWidth
          };
        })()`);
            // Confirm desktop page zoom, without a simulated viewport or pinch zoom.
            assert.equal(m.ratio, nativeZoom);
            assert.equal(m.pinch, 1);
            assert.equal(m.rows, "1–50 / 51");
            assert.ok(
              m.count > 0 &&
                m.search >= 220 &&
                m.overlap === 0 &&
                m.overflow <= 1,
              JSON.stringify(m),
            );
            measurements.push({ ...m, side });
            if ((pixels === 1180 || pixels === 1440) && side !== "collapsed")
              await screen("native-125-" + pixels);
          }
        }
        t.diagnostic("Native toolbar " + JSON.stringify(measurements));
        await evaluate(
          "document.querySelector('.oc-server-pagination button:last-child').click()",
        );
        await until(summary + ".innerText==='51–51 / 51'", "last order");
        assert.deepEqual(errors, []);
      },
    );
  },
);
