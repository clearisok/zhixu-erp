import assert from "node:assert/strict";
import { test } from "node:test";
import { changeFixture } from "./material-changes-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";

test(
  "Changes, evidence, team notes and read confirmation in the Next follow-up drawer",
  { timeout: 115000 },
  async (t) => {
    const app = await changeFixture(t, true);
    await withDeskBrowser(
      t,
      app,
      async ({
        command,
        evaluate,
        until,
        login,
        visit,
        has,
        screen,
        errors,
      }) => {
        const selector = (s) =>
          "document.querySelector(" + JSON.stringify(s) + ")";
        const button = (s) =>
          "Array.from(document.querySelectorAll('button')).find(b=>!b.disabled&&b.textContent.trim()===" +
          JSON.stringify(s) +
          ")";
        const click = async (expr, mobile) => {
          await until("!!" + expr, expr);
          const point = await evaluate(
            "(()=>{const b=" +
              expr +
              ";b.scrollIntoView({block:'center',inline:'nearest'});b.focus();const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()",
          );
          if (mobile) {
            await command("Input.dispatchTouchEvent", {
              type: "touchStart",
              touchPoints: [point],
            });
            await command("Input.dispatchTouchEvent", {
              type: "touchEnd",
              touchPoints: [],
            });
          } else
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
        const noteText = "已联系仓库，周五复核回单。";
        const row = selector('.cb-row[aria-label^="DEMO-670"] .cb-line');
        const open = async (mobile) => {
          await visit("/materials");
          await has("斜纹布");
          await click(button("跟进"), mobile);
          await until("!!" + selector(".mt-follow-title"), "supplier first");
          assert.equal(
            await evaluate(
              selector(".mt-follow .wn-tabs button[aria-pressed=true]") +
                ".textContent",
            ),
            "按供应商",
          );
        };
        const change = "Array.from(document.querySelectorAll('.mt-follow .cb-switch button')).find(b=>b.textContent.trim().startsWith('变更'))";
        try {
          for (const width of [1440, 390, 320]) {
            const mobile = width < 500;
            await login(mobile ? "planner" : "follow");
            await command("Emulation.setDeviceMetricsOverride", {
              width,
              height: mobile ? 844 : 980,
              deviceScaleFactor: 1,
              mobile,
            });
            await command("Emulation.setTouchEmulationEnabled", {
              enabled: mobile,
            });
            await open(mobile);
            await click(change, mobile);
            if (width === 320) {
              await has("120 米");
              assert.equal(
                await evaluate("document.querySelectorAll('.cb-row').length"),
                1,
              );
            } else await has("回退后恢复");
            await click(button("今日变化"), mobile);
            await has("净变 0 米");
            await click(row, mobile);
            await has("IN-101");
            await new Promise((resolve) => setTimeout(resolve, 250));
            assert.deepEqual(
              await evaluate(
                "[...document.querySelectorAll('.cb-step time')].filter(n=>n.offsetWidth&&n.offsetHeight).map(n=>n.innerText)",
              ),
              ["09:05", "10:28"],
            );
            await screen("changes-" + width);
            assert.ok(
              await evaluate(
                "[...document.querySelectorAll('.qc-drawer-body,.cb-main,.cb-line,.cb-open')].every(n=>n.scrollWidth<=n.clientWidth+1)",
              ),
            );
            await click(selector(".cb-step button"), mobile);
            await has("变更前");
            assert.ok(
              await evaluate(
                selector(".cb-doc") + ".innerText.includes('80 米')",
              ),
            );
            await screen("evidence-" + width);
            await click(button("返回变更"), mobile);
            await until(
              "document.activeElement.hasAttribute('data-event')",
              "focus restored",
            );
            await click(selector(".cb-notes button"), mobile);
            if (!mobile) {
              await click(selector(".cb-noteform textarea"), false);
              await command("Input.insertText", { text: noteText });
              await click(button("追加备注"), false);
              await has("备注已追加");
            }
            await has(noteText);
            await new Promise((resolve) => setTimeout(resolve, 250));
            await screen("notes-" + width);
            if (width === 1440) {
              await click(button("按供应商"), false);
              await click(selector(".mt-follow-title"), false);
              await click(
                "Array.from(document.querySelectorAll('.mt-follow-row')).find(r=>r.innerText.includes('DEMO-670'))?.querySelector('.cb-notes button')",
                false,
              );
              await has(noteText);
              await click(button("预览催料清单"), false);
              const preview = selector("textarea[aria-label=催料清单]");
              await until(preview + "?.readOnly", "supplier preview");
              assert.ok(
                !(await evaluate(preview + ".value")).includes(noteText),
              );
            } else if (width === 390) {
              await click(selector(".cb-filter input[type=checkbox]"), true);
              await until(
                "document.querySelectorAll('.cb-row').length===2",
                "risk filter",
              );
              await click(selector(".cb-info button"), true);
              await has("仅标记本页 3 条");
              await click(button("确认"), true);
              await has("已标记 3 条");
              await screen("read-" + width);
            }
          }
          await login("buyer");
          await open(true);
          await click(change, true);
          await has("回退后恢复");
          await click(row, true);
          await click(selector(".cb-notes button"), true);
          await has("当前账号仅可查看备注");
          await has(noteText);
          assert.equal(
            await evaluate("!!" + selector(".cb-notes textarea")),
            false,
          );
          app.edition.changes.interrupted = () => true;
          await open(true);
          await click(change, true);
          await has("同步中断");
          await has("回退后恢复");
          app.edition.changes.interrupted = () => false;
          await app.pool.query("UPDATE material_change_heads SET initial=true");
          await open(true);
          await click(change, true);
          await has("回退后恢复");
          await click(selector(".cb-info button"), true);
          await click(button("确认"), true);
          await has("首轮已建立基准");
          app.edition.changes = undefined;
          await open(true);
          assert.equal(await evaluate("!!" + change), false);
          assert.deepEqual(errors, []);
        } catch (e) {
          t.diagnostic(await evaluate("document.body.innerText.slice(-530)"));
          await screen("failure");
          throw e;
        }
      },
    );
  },
);
