import assert from "node:assert/strict";
import { test } from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startGroupFixture } from "./personal-groups-fixture.mjs";

const find = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const button = (name) =>
  `Array.from(document.querySelectorAll('button')).find(b=>!b.disabled &&
    (b.getAttribute('aria-label') || b.textContent.trim())===${JSON.stringify(name)})`;

test(
  "Personal order groups scope materials, shipping, supplier copies and navigation without crossing users",
  { timeout: 110000 },
  async (t) => {
    const app = await startGroupFixture(t, true);
    const [a, b, c, d] = app.contracts;
    await withDeskBrowser(
      t,
      app,
      async ({ command, evaluate, until, login, visit, has, screen, errors }) => {
        let mobile = false;
        async function resize(width) {
          mobile = width < 600;
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: mobile ? 844 : 980,
            deviceScaleFactor: 1,
            mobile,
          });
          await command("Emulation.setTouchEmulationEnabled", { enabled: mobile });
        }
        async function press(name, element = button(name)) {
          await until(`!!${element}`, name);
          // Let Drawer finish its scheduled focus transfer before sending a key.
          await evaluate(
            "new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))",
          );
          const point = await evaluate(`(() => {
          const e = ${element};
          e.scrollIntoView({block:'center', inline:'nearest'});
          e.focus({preventScroll:true});
          const r = e.getBoundingClientRect();
          return { x:r.x + r.width / 2, y:r.y + r.height / 2 };
        })()`);
          if (mobile) {
            await command("Input.dispatchTouchEvent", {
              type: "touchStart",
              touchPoints: [point],
            });
            await command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          } else {
            for (const type of ["keyDown", "keyUp"])
              await command("Input.dispatchKeyEvent", {
                type,
                key: "Enter",
                code: "Enter",
                windowsVirtualKeyCode: 13,
                ...(type === "keyDown" ? { text: "\r", unmodifiedText: "\r" } : {}),
              });
          }
        }
        async function fill(selector, text) {
          const input = find(selector);
          await until(`!!${input}`, selector);
          await evaluate(`${input}.focus(); ${input}.select()`);
          if (text) await command("Input.insertText", { text });
          else
            for (const type of ["keyDown", "keyUp"])
              await command("Input.dispatchKeyEvent", {
                type,
                key: "Backspace",
                code: "Backspace",
                windowsVirtualKeyCode: 8,
              });
          await until(`${input}?.value===${JSON.stringify(text)}`, selector + " text");
        }
        const chosen = (name) =>
          until(`${button(name)}?.getAttribute('aria-pressed')==='true'`, "scope " + name);
        const rows = (expected, advice = false) => {
          const cells = advice
            ? "Array.from(document.querySelectorAll('.mt-advice tbody td:first-child small'), e=>e.textContent)"
            : "Array.from(document.querySelectorAll('.mt-grid .mt-style-link'), e=>e.getAttribute('aria-label').split(' ').at(-1))";
          return until(
            `${cells}.sort().join(',')===${JSON.stringify([...expected].sort().join(","))}`,
            (advice ? "shipping" : "materials") + " exactly " + expected.join(","),
          );
        };
        const create = async (name) => {
          await press("新建订单组");
          await until(`${find(".oge-top input")}?.value.startsWith('新订单组')`, "new group");
          await fill(".oge-top input", name);
        };
        await login("follow");
        await resize(1440);
        await visit("/materials");
        await chosen("全部订单");
        await has("筛选合计 · 4 行");
        assert.equal(await evaluate("document.querySelectorAll('.wg-ledger .wg-pages').length"), 0);
        await press("编辑订单组");
        await create("首批");
        await press("加入 " + a);
        await press("加入 " + b);
        await has("当前组共 2 单");
        await screen("groups-editor-1440");
        await create("补单");
        await press("批量粘贴");
        await fill(".oge-panel textarea", [b, b, c, "UNKNOWN"].join("\n"));
        await press("匹配候选");
        await has("未匹配 UNKNOWN");
        await press("加入 2 单");
        await press("保存");
        await chosen("补单");
        await press("首批");
        await has("筛选合计 · 3 行");
        await press("平铺列表");
        await rows([a, b, c]);
        await screen("groups-union-1440");
        await press("出运建议");
        await rows([a, b, c], true);
        await screen("groups-shipping-1440");
        await press("首批");
        await rows([b, c], true);
        await press("物料详情");
        await rows([b, c]);
        await press("首批");
        await rows([a, b, c]);
        const sums = "document.querySelector('.mt-total').innerText";
        assert.match(await evaluate(sums), /筛选合计 · 3 行/);
        assert.match(await evaluate(sums), /240/);

        // Exercise the real preview and copy handler without changing the OS clipboard.
        await evaluate(`window.copies = []; Object.defineProperty(navigator,'clipboard',{
        configurable:true,value:{writeText:async text=>window.copies.push(text)}}); true`);
        await press("跟进");
        await press("云杉织造", find(".mt-follow-group .mt-follow-title"));
        await until(
          "document.querySelectorAll('.mt-follow-row').length===3",
          "three supplier rows",
        );
        await press("预览催料清单");
        const preview = find('textarea[aria-label="催料清单"]');
        await until(`${preview}?.readOnly`, "preview");
        const content = await evaluate(`${preview}.value`);
        assert.deepEqual(content.match(/PO-\d+/g)?.sort(), ["PO-101", "PO-102", "PO-103"]);
        await screen("groups-preview-1440");
        await press("复制催料清单");
        await has("已复制催料清单");
        assert.deepEqual(await evaluate("window.copies"), [content]);
        await press("关闭物料跟进");

        const search = ".mt-search input.wg-input";
        await fill(search, d);
        await has("组外命中 1 单");
        await has("没有符合条件的记录");
        await screen("groups-outside-1440");
        await press("组外命中", find(".og-outside"));
        await rows([d]);
        assert.match(await evaluate(sums), /筛选合计 · 1 行/);
        await press("返回原组");
        await chosen("首批");
        await chosen("补单");
        await fill(search, "");
        await rows([a, b, c]);

        // Copying overlapping groups previews a set union. Discarding a draft
        // must leave the saved members, active filters and keyboard focus intact.
        await press("编辑订单组");
        await create("合计");
        await press("从已有组加入");
        await until(
          "document.querySelectorAll('.oge-options input').length===2",
          "source groups",
        );
        await evaluate("document.querySelectorAll('.oge-options input').forEach(e=>e.click())");
        await has("新增 3 单 · 重复 1 单");
        await press("加入当前组");
        await press("移出 " + a);
        await press("取消");
        await until(`document.activeElement===${button("编辑订单组")}`, "focus restored");
        await rows([a, b, c]);

        await visit("/materials");
        await chosen("首批");
        await chosen("补单");
        assert.equal(await evaluate(`!!${button("合计")}`), false);
        await press("未分组");
        await press("平铺列表");
        await rows([d]);
        await visit("/materials?order=" + app.primary);
        await press("平铺列表");
        await rows([a]);
        await press("查看全部");
        await chosen("未分组");
        await press("平铺列表");
        await rows([d]);

        await resize(390);
        await press("全部订单");
        await rows(app.contracts);
        await press("首批");
        await rows([a, b]);
        await screen("groups-union-390");
        await press("编辑订单组");
        await has("候选订单");
        await fill("input[aria-label=搜索候选订单]", d);
        await until(
          "document.querySelectorAll('section[aria-label=候选订单] .oge-record').length===1",
          "one candidate",
        );
        await press("全选筛选结果", find("input[aria-label=候选订单全选筛选结果]"));
        await has("加入 1 单");
        await screen("groups-editor-390");
        await create("待分配");
        await press("保存");
        await chosen("待分配");
        await has("没有符合条件的记录");
        await press("编辑订单组");
        await create("加急");
        await press("加入 " + b);
        await press("保存");
        await rows([b]);
        await press("更多组", find(".og-bar button[aria-pressed][aria-haspopup=dialog]"));
        await fill(".og-list input[type=search]", "补单");
        await press("补单", find(".og-list input[type=checkbox]"));
        await has("已选 2 组 · 2 单");
        await screen("groups-more-390");
        await press("应用");
        await rows([b, c]);
        await press("未分组");
        await rows([d]);
        await press("待分配");
        await has("没有符合条件的记录");
        await press("编辑订单组");
        await press("删除订单组");
        await has("仅删除分组，保留全部订单");
        await press("确认删除");
        await press("保存");
        await chosen("首批");
        await rows([a, b]);

        await login("buyer");
        await visit("/materials");
        await chosen("全部订单");
        await press("平铺列表");
        await rows(app.contracts);
        assert.equal(await evaluate(`!!${button("首批")}`), false);
        await press("编辑订单组");
        await has("暂无订单组");
        await login("follow");
        await visit("/materials");
        await chosen("首批");
        await press("平铺列表");
        await rows([a, b]);
        assert.deepEqual(errors, []);
      },
    );

    // A fresh browser profile sees server-side memberships but has no local
    // selection. A saved membership must not depend on the first profile.
    await withDeskBrowser(
      t,
      app,
      async ({ login, visit, evaluate, until, has, screen, errors }) => {
        await login("follow");
        await visit("/materials");
        await until(
          `${button("全部订单")}?.getAttribute('aria-pressed')==='true'`,
          "new device defaults to all",
        );
        await until(`!!${button("首批")} && !!${button("补单")}`, "same account groups");
        await evaluate(`${button("补单")}.click()`);
        const captions =
          "Array.from(document.querySelectorAll('.mt-grid caption .wg-track-group > button'), e=>e.textContent)";
        await until(
          `${captions}.sort().join(',')===${JSON.stringify([b, c].sort().join(","))}`,
          "same members on new device",
        );
        assert.match(await evaluate("document.querySelector('.mt-total').innerText"), /筛选合计 · 2 行/);
        assert.equal(await evaluate("document.querySelectorAll('.mt-subtotal').length"), 2);
        // Another session deletes the active group. Its stored ID must never
        // silently expand the next visit to all orders or expose stale rows.
        const endpoint = app.origin + "/api/v1/cargo/order-groups";
        const headers = {
          Cookie: await app.login("follow", app.origin),
          Origin: app.origin,
          "Content-Type": "application/json",
          "X-Zhixu-Request": "1",
        };
        const other = await fetch(endpoint, { headers });
        assert.equal(other.status, 200);
        const { ownerId, version, scopeHash, groups } = await other.json();
        const changed = await fetch(endpoint, {
          method: "PUT",
          headers,
          body: JSON.stringify({
            ownerId,
            version,
            scopeHash,
            groups: groups.filter((g) => g.name !== "补单"),
          }),
        });
        assert.equal(changed.status, 200);
        await visit("/materials");
        await has("所选订单组已失效");
        assert.equal(
          await evaluate(`${button("全部订单")}?.getAttribute('aria-pressed')`),
          "false",
        );
        assert.equal(await evaluate("document.querySelectorAll('.mt-grid tr').length"), 0);
        await screen("groups-expired");
        await evaluate(`${button("全部订单")}.click()`);
        await has("筛选合计 · 4 行");
        // The session cookie can change in a second tab while a private
        // group is being edited. Regaining focus must dismiss the old editor.
        await evaluate(`${button("编辑订单组")}.click()`);
        await until(`${find(".oge-top input")}?.value === '首批'`, "private draft");
        await login("buyer");
        await evaluate("window.dispatchEvent(new Event('focus'))");
        await has("登录已变更");
        await until(`!${find(".oge-top input")} && !${button("首批")}`, "no previous account groups");
        assert.deepEqual(errors, []);
      },
    );
  },
);
