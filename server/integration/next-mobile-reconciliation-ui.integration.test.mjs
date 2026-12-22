import assert from "node:assert/strict";
import test from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { dispatch } from "./next-fulfillment-scenario.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
test(
  "mobile materials keep risk, accessible line details and documents together",
  { timeout: 100000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    await dispatch(f);
    const origin = await f.serve("enabled", await syntheticEdition(f.pool));
    const journal = () => f.request("buyer", "cargo", undefined, 200, origin);
    const before = await journal();
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        visit,
        screen,
        command,
        login,
        until,
        has,
        evaluate,
        errors,
      }) => {
        const home = "/workbench?space=buy&focus=" + f.primary;
        const row =
          "Array.from(document.querySelectorAll('.v5-risk-summary')).find(e=>e.innerText.includes('缝线'))";
        const key = async () => {
          for (const type of ["keyDown", "keyUp"])
            await command("Input.dispatchKeyEvent", {
              type,
              key: "Enter",
              code: "Enter",
              windowsVirtualKeyCode: 13,
              ...(type === "keyDown"
                ? { text: "\r", unmodifiedText: "\r" }
                : {}),
            });
        };
        for (const width of [390, 320]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: 844,
            deviceScaleFactor: 1,
            mobile: true,
          });
          await command("Emulation.setTouchEmulationEnabled", {
            enabled: true,
            maxTouchPoints: 1,
          });
          await login("buyer");
          await visit(home);
          await until(
            "!!document.querySelector('.wg-panel tbody .wn-link')",
            "GPS material",
          );
          await screen("materials-" + width);
          const bottom = await evaluate(
            "document.querySelector('.wg-panel tbody .wn-link').getBoundingClientRect().bottom",
          );
          t.diagnostic(width + "px GPS item bottom " + bottom);
          assert.ok(bottom > 0 && bottom <= 844, "first item above fold");
          await login("follow");
          await visit(home);
          await has("物料对账");
          await evaluate("document.querySelector('.v5-step-toggle').click()");
          await until(
            "document.querySelector('.v5-nav nav').offsetWidth>0",
            "expand workflow",
          );
          await evaluate("document.querySelector('.v5-step-toggle').click()");
          await evaluate(
            "document.querySelector('.v5-reconciliation summary').click()",
          );
          await has("最早上线");
          await evaluate(
            "document.querySelector('.v5-reconciliation').scrollIntoView({block:'start'})",
          );
          await screen("risks-" + width);
          const cards = await evaluate(
            "Array.from(document.querySelectorAll('.v5-risk-summary'),b=>b.innerText)",
          );
          assert.ok(
            cards.some(
              (s) => s.includes("棉氨汗布") && s.includes("尚差 200 米"),
            ),
          );
          assert.ok(
            cards.some(
              (s) =>
                s.includes("缝线") &&
                s.includes("套") &&
                s.includes("预计晚于上线 3 天"),
            ),
          );
          const fits = async () =>
            assert.ok(
              await evaluate(
                "Array.from(document.querySelectorAll('.v5-report-grid,.v5-risk-summary,.v5-reconciliation td')).every(el=>el.scrollWidth<=el.clientWidth+1)",
              ),
            );
          await fits();
          const ax = await command("Accessibility.getFullAXTree");
          assert.ok(
            ax.nodes.some(
              (n) =>
                n.role?.value === "button" &&
                /缝线.*套.*晚于上线/.test(n.name?.value),
            ),
          );
          await evaluate(row + ".focus()");
          await key();
          await until(
            row + ".getAttribute('aria-expanded')==='true'",
            "keyboard disclosure",
          );
          await until(
            row + ".closest('tr').innerText.includes('100 / 60 / 40 套')",
            "same line quantities",
          );
          const docs = await evaluate(
            row + ".closest('tr').querySelector('.v5-risk-docs').innerText",
          );
          for (const ref of ["PO-5", "P5-A", "P5-B"])
            assert.ok(docs.includes(ref));
          await fits();
          await evaluate(row + ".scrollIntoView({block:'start'})");
          await screen("documents-" + width);
          const href = await evaluate(
            row + ".closest('tr').querySelector('a').getAttribute('href')",
          );
          const link = new URL(href, origin);
          assert.equal(link.searchParams.get("order"), f.primary);
          assert.equal(link.searchParams.get("source"), "manual");
          assert.equal(
            link.searchParams.get("line"),
            before.lines.find(
              (l) => l.order_id === f.primary && l.name === "缝线",
            ).id,
          );
          await key();
          await until(
            row + ".getAttribute('aria-expanded')==='false'",
            "keyboard close",
          );
          assert.ok(await evaluate("document.activeElement===" + row));
          await evaluate(row + ".scrollIntoView({block:'center'})");
          const pt = await evaluate(
            "(()=>{const r=" +
              row +
              ".getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()",
          );
          for (const target of ["true", "false"]) {
            await command("Input.dispatchTouchEvent", {
              type: "touchStart",
              touchPoints: [pt],
            });
            await command("Input.dispatchTouchEvent", {
              type: "touchEnd",
              touchPoints: [],
            });
            await until(
              row +
                ".getAttribute('aria-expanded')===" +
                JSON.stringify(target),
              "touch " + target,
            );
          }
          assert.ok(await evaluate("document.activeElement===" + row));
        }
        assert.deepEqual(errors, []);
      },
    );
    const after = await journal();
    assert.deepEqual(after.lines, before.lines);
    assert.deepEqual(after.shipments, before.shipments);
    assert.deepEqual(after.documents, before.documents);
  },
);
