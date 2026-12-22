import test from "node:test";
import assert from "node:assert/strict";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { prepareTwoPages } from "./next-fulfillment-timing.mjs";

test(
  "order controls reserve the count and preserve selection through resizes and paging",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await prepareTwoPages(f);
    await withDeskBrowser(
      t,
      f,
      async ({
        command,
        evaluate,
        login,
        visit,
        until,
        has,
        screen,
        errors,
      }) => {
        const resize = async (pixels, zoom = 1) => {
          // Emulate the layout viewport and device scale produced by desktop page zoom.
          const width = Math.round(pixels / zoom);
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: Math.round(940 / zoom),
            deviceScaleFactor: zoom,
            mobile: false,
          });
          await until("innerWidth===" + width, "layout viewport");
        };
        const settle = () =>
          evaluate(
            "document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))",
          );
        const summary =
          "document.querySelector('.oc-server-order-toolbar .qc-toolbar-summary')";
        const more =
          "document.querySelector('.oc-server-order-toolbar .qc-toolbar-more-filters')";
        const inline =
          "document.querySelector('.oc-server-order-toolbar .qc-toolbar-desktop-more')";
        const direction =
          inline +
          ".querySelector('label:last-child select, .qc-form-item:last-child select')";
        const sidebar = "document.querySelector('.ops-sidebar-toggle')";
        const setSide = async (state) => {
          const test =
            "document.querySelector('.ops-shell').dataset.sidebarState===" +
            JSON.stringify(state);
          if (!(await evaluate(test))) await evaluate(sidebar + ".click()");
          await until(test, state);
          await settle();
        };
        const geometry = async () =>
          evaluate(`(()=>{
    const host=document.querySelector('.oc-server-order-toolbar');
    const count=${summary}.getBoundingClientRect();
    const controls=[...host.querySelectorAll(".qc-search-field,button,select")].filter(n=>n.offsetWidth).map(n=>n.getBoundingClientRect());
    return {width:innerWidth,area:host.querySelector('.qc-toolbar-query').clientWidth,
     search:controls[0].width,count:count.width,inline:!!${inline}.offsetWidth,
     overlap:Math.max(0,...controls.map(r=>r.right-count.left)),outside:host.scrollWidth-host.clientWidth,
     side:document.querySelector('.ops-shell').dataset.sidebarState,rows:${summary}.innerText,
     table:document.querySelector('.oc-server-order-table').offsetWidth};
   })()`);
        await resize(1440);
        await login("follow");
        await visit("/order-center");
        await until(summary + "?.innerText==='1–50 / 51'", "first order page");
        await evaluate(
          "document.querySelector('.wb-tabs button:last-child').click()",
        );
        await until(
          "!!document.querySelector('.oc-server-order-table table')",
          "existing detail table",
        );
        const measurements = [];
        for (const zoom of [1, 1.25])
          for (const pixels of [1024, 1100, 1180, 1240, 1280, 1366, 1440]) {
            await resize(pixels, zoom);
            await until(
              "!!" + sidebar + "===" + (Math.round(pixels / zoom) >= 1100),
              "navigation mode",
            );
            for (const state of (await evaluate("!!" + sidebar))
              ? ["expanded", "collapsed"]
              : ["compact"]) {
              if (state !== "compact") await setSide(state);
              await settle();
              const m = await geometry();
              measurements.push({ pixels, zoom, state, ...m });
              assert.ok(
                m.search >= 220 &&
                  m.count > 0 &&
                  m.overlap === 0 &&
                  m.outside <= 1,
                JSON.stringify(m),
              );
              assert.equal(m.rows, "1–50 / 51");
              if (
                (pixels === 1180 && zoom === 1) ||
                (pixels === 1440 && state === "expanded")
              )
                await screen(
                  "orders-" + pixels + "-" + state + "-" + zoom * 100,
                );
            }
          }
        t.diagnostic("Toolbar measurements " + JSON.stringify(measurements));
        await resize(1440);
        await until("!!" + sidebar, "desktop");
        await setSide("expanded");
        await until(inline + ".offsetWidth>0", "inline controls");
        await evaluate(direction + ".focus()");
        await resize(1180);
        await until(more + ".offsetWidth>0", "compact filters");
        await settle();
        assert.equal(
          await evaluate("document.activeElement===" + more),
          true,
          "focus follows hidden sort",
        );
        await evaluate(more + ".click()");
        await until(
          "!!document.querySelector('.qc-toolbar-sheet-fields select')",
          "sort sheet",
        );
        await evaluate(
          `(()=>{const a=document.querySelectorAll('.qc-toolbar-sheet-fields select');const e=a[a.length-1];e.value='asc';e.dispatchEvent(new Event('change',{bubbles:true}))})()`,
        );
        await until(
          more + ".textContent.includes('(1)')",
          "selected filter count",
        );
        await until(summary + ".innerText==='1–50 / 51'", "results sorted");
        await screen("order-filter");
        await resize(1440);
        await settle();
        await evaluate(
          "document.querySelector('.qc-mobile-sheet footer button').click()",
        );
        await settle();
        assert.equal(
          await evaluate(
            "document.activeElement===" +
              more +
              " || document.activeElement===" +
              direction,
          ),
          true,
          "restore keyboard focus if the open drawer widened",
        );
        await evaluate(
          "document.querySelector('.oc-server-order-toolbar input').focus()",
        );
        await resize(1180);
        await settle();
        await evaluate(more + ".focus();" + more + ".click()");
        await until(
          "!!document.querySelector('.qc-toolbar-sheet-fields select')",
          "reopened sheet",
        );
        await settle();
        assert.equal(
          await evaluate(
            "[...document.querySelectorAll('.qc-toolbar-sheet-fields select')].at(-1).value",
          ),
          "asc",
        );
        await evaluate(
          "document.querySelector('.qc-mobile-sheet footer button').click()",
        );
        await until(
          "document.activeElement===" + more,
          "filter focus restored",
        );
        await evaluate(
          "document.querySelector('.oc-server-pagination button:last-child').click()",
        );
        await until(summary + ".innerText==='51–51 / 51'", "second page");
        await resize(1440);
        await settle();
        assert.equal(await evaluate(direction + ".value"), "asc");
        const before = await geometry();
        await evaluate(
          "(()=>{const s=document.querySelector('.oc-server-order-toolbar input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,'FX-670');s.dispatchEvent(new Event('input',{bubbles:true}))})()",
        );
        await evaluate(
          "document.querySelector('.oc-server-order-toolbar button[type=submit]').click()",
        );
        await until(summary + ".innerText==='1–1 / 1'", "one search result");
        await has("FX-670");
        await settle();
        const after = await geometry();
        assert.equal(after.table, before.table);
        assert.equal(after.overlap, 0);
        assert.equal(await evaluate(direction + ".value"), "asc");
        await screen("order-search");
        assert.deepEqual(errors, []);
      },
    );
  },
);
