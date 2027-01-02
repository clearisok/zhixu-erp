import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startGroupFixture } from "./personal-groups-fixture.mjs";

test(
  "Next personal field editor keeps shortcuts, filters and drill-down across reloads and device sizes",
  { timeout: 100000 },
  async (t) => {
    const app = await startGroupFixture(t, true);
    await withDeskBrowser(
      t,
      app,
      async ({
        command,
        evaluate,
        login,
        visit,
        has,
        until,
        screen,
        errors,
      }) => {
        const resize = (width) =>
          command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 945,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
        const find = (sel) =>
          "document.querySelector(" + JSON.stringify(sel) + ")";
        const byName = (name) =>
          `[...document.querySelectorAll('button,input[type=checkbox]')].find(b=>!b.disabled && (b.getAttribute('aria-label')||b.textContent.trim())===${JSON.stringify(name)})`;
        async function click(name, control = byName(name)) {
          await until(`!!(${control})`, name);
          await evaluate(`(${control}).click()`);
        }
        async function input(selector, value) {
          const control = find(selector);
          await until(`!!${control}`, selector);
          await evaluate(`(()=>{
       const e=${control};
       Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,${JSON.stringify(value)});
       e.dispatchEvent(new Event("input",{bubbles:true}));
     })()`);
        }
        const header = () =>
          evaluate(
            "[...document.querySelectorAll('.mt-grid table:first-child thead th')].map(e=>e.textContent.trim())",
          );
        const active = () =>
          evaluate(
            "document.querySelector('.mt-columns button[aria-pressed=true]')?.textContent",
          );
        const views = () =>
          evaluate(
            "Array.from(document.querySelector('.mt-columns').children, e => e.ariaLabel || e.textContent.trim())",
          );
        const edit = async () => {
          await click("字段配置");
          await has("新建字段组");
        };
        const name = ".oge-top input";
        const left = "input[aria-label=搜索可选字段]";
        const selected = ".oge-pane[aria-label=已选字段]";
        const settleDrawer = () => evaluate(`Promise.all(document.getAnimations()
          .filter(a => a.effect?.target?.matches(".oge-drawer, .oge-drawer *") &&
            Number.isFinite(a.effect.getComputedTiming().endTime))
          .map(a => a.finished.catch(()=>{}))).then(()=>new Promise(r=>requestAnimationFrame(()=>r(true))))`);
        async function drag(from, to, after = false) {
          await settleDrawer();
          const grip = (label) => `document.querySelector('${selected} [aria-label="勾选 ${label}"]').closest(".oge-record").querySelector(".oge-grip")`;
          const start = await evaluate(grip(from) + ".getBoundingClientRect().toJSON()");
          const end = await evaluate(grip(to) + ".getBoundingClientRect().toJSON()");
          const point = { x: end.x + end.width / 2, y: end.y + end.height * (after ? 0.8 : 0.2) };
          await command("Input.dispatchMouseEvent", {
            type: "mousePressed", button: "left", buttons: 1, clickCount: 1,
            x: start.x + start.width / 2, y: start.y + start.height / 2,
          });
          await until("!!document.querySelector('.oge-record[data-dragging]')", "grip of " + from);
          await command("Input.dispatchMouseEvent", { type: "mouseMoved", buttons: 1, ...point });
          await until("!!document.querySelector('.oge-record[data-drop]')", "drag insertion mark");
          await command("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", ...point });
          await until("!document.querySelector('.oge-record[data-dragging]')", "release grip");
        }
        const saved = async (label) => {
          await click("保存");
          await until(
            "!document.querySelector('[role=dialog]')",
            "save and close",
          );
          await has(label);
        };
        await login("follow");
        await resize(1440);
        await visit("/materials");
        await has("斜纹布");
        assert.deepEqual(await views(), ["全部列"]);
        assert.equal(await active(), "全部列");
        assert.equal((await header()).length, 26);
        assert.doesNotMatch(await evaluate("document.body.innerText"), /回到常用列/);
        await screen("field-all-only");
        await input(".mt-search input[type=search]", "DEMO-670");
        await until("document.querySelectorAll('.mt-grid .mt-style-link').length===1 && document.querySelector('.mt-grid .mt-style-link').ariaLabel.endsWith('DEMO-670')", "filtered contract");
        await click("物料设置");
        await has("口径设置");
        assert.equal(await evaluate("document.querySelector('[aria-label=设置分类]').innerText.includes('字段配置')"), false);
        await click("返回物料");
        await has("字段配置");
        await screen("field-settings");
        await click("字段配置");
        await click("新建字段组");
        await input(name, "到厂核对");
        await input(left, "到");
        await click(
          "select results",
          find(".oge-pane:first-child .oge-all input"),
        );
        await click("加入 2 列");
        await input(left, "");
        await click("勾选 供应商");
        await click("勾选 入库数");
        await click("加入 2 列");
        await click("勾选 入库数");
        await click("移出 1 列");
        await click("上移供应商");
        for (const field of ["大身颜色", "对应色订单数", "单耗（含损耗）"])
          await click("勾选 " + field);
        await click("加入 3 列");
        await drag("大身颜色", "已到厂数量");
        await drag("对应色订单数", "已到厂数量");
        await drag("单耗（含损耗）", "已到厂数量");
        await drag("已到厂数量", "预计到柬日期", true);
        await input("input[aria-label=搜索已选字段]", "订单数");
        assert.equal(await evaluate(find(selected + " .oge-grip") + ".dataset.disabled"), "true");
        await input("input[aria-label=搜索已选字段]", "");
        await click("勾选 需求");
        await screen("field-editor");
        await evaluate("window.dispatchEvent(new Event('focus'))");
        await saved("到厂核对");
        await has("斜纹布");
        const columns = [
          "工厂款号",
          "品名",
          "颜色",
          "大身颜色",
          "对应色订单数",
          "单耗（含损耗）",
          "供应商",
          "预计到柬日期",
          "已到厂数量",
        ];
        assert.deepEqual(await views(), ["到厂核对", "全部列"]);
        assert.equal(await active(), "到厂核对");
        assert.deepEqual(await header(), columns);
        assert.deepEqual(await evaluate("[...document.querySelectorAll('.mt-custom tbody tr:first-child .mt-garment')].map(e=>e.textContent)"),
          ["墨黑\n松绿", "40 件\n60 件", "0.525 米/件\n0.525 米/件"]);
        assert.equal(
          await evaluate(find(".mt-search input[type=search]") + ".value"),
          "DEMO-670",
        );
        await screen("field-view");
        await click("斜纹布");
        await has("全部事件");
        await visit("/materials");
        await has("到厂核对");
        await has("斜纹布");
        assert.deepEqual(await header(), columns);
        await click("全部列");
        assert.equal(await active(), "全部列");
        assert.equal((await header()).length, 26);
        await visit("/materials");
        await has("到厂核对");
        await has("斜纹布");
        assert.equal(await active(), "全部列");
        await click("到厂核对");
        await edit();
        await drag("品名", "对应色订单数", true);
        await input(name, "放弃修改");
        await click("取消");
        await until("!document.querySelector('.oge-top') && !document.querySelector('.mt-choices')", "direct return to list");
        assert.equal(await active(), "到厂核对");
        assert.deepEqual(await header(), columns);
        await resize(390);
        await edit();
        await input(name, "到厂进度");
        await settleDrawer();
        await evaluate(find(selected + " .oge-list") + ".scrollIntoView({block:'center'})");
        const grips = await evaluate(`Array.from(document.querySelectorAll('${selected} .oge-grip'), e => {
          const b = e.getBoundingClientRect();
          return { x: b.left + b.width/2, y: b.top + b.height/2 };
        })`);
        const touch = (type, point) => command("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
        await touch("touchStart", grips[1]);
        await touch("touchMove", { ...grips[3], y: grips[3].y + 9 });
        await until("!!document.querySelector('.oge-record[data-drop]')", "touch insertion mark");
        await touch("touchCancel");
        await until("!document.querySelector('.oge-record[data-dragging]')", "touch cancellation");
        assert.equal(await evaluate(find(selected + " .oge-record:nth-child(2) input") + ".ariaLabel"), "勾选 颜色");
        await screen("field-editor-mobile");
        const pane = find(selected + " .oge-list");
        const bottom = await evaluate(pane + ".getBoundingClientRect().bottom");
        await touch("touchStart", grips[1]);
        await touch("touchMove", { ...grips[1], y: bottom - 4 });
        await until(pane + ".scrollTop > 60", "scroll selected fields while dragging");
        await until("!!document.querySelector('.oge-record[data-drop=after]')", "drop after last field");
        await touch("touchEnd");
        await until(find(selected + " .oge-record:last-child input") + ".ariaLabel==='勾选 颜色'", "last field moved by touch");
        await click("取消");
        await until("!document.querySelector('.oge-top') && !document.querySelector('.mt-choices')", "direct return to list");
        await edit();
        await input(name, "到厂进度");
        await saved("到厂进度");
        await screen("field-view-mobile");
        await login("buyer");
        await visit("/materials");
        await has("斜纹布");
        await edit();
        await has("暂无字段组");
        assert.doesNotMatch(
          await evaluate("document.body.innerText"),
          /到厂进度|到厂核对/,
        );
        await login("follow");
        await visit("/materials");
        await has("到厂进度");
        assert.equal(await active(), "到厂进度");
        await edit();
        await click("删除字段组");
        await click("确认删除");
        await saved("全部列");
        await has("斜纹布");
        assert.deepEqual(await views(), ["全部列"]);
        assert.equal(await active(), "全部列");
        assert.equal((await header()).length, 26);
        await visit("/materials");
        await has("斜纹布");
        assert.doesNotMatch(
          await evaluate("document.body.innerText"),
          /到厂进度/,
        );
        await edit();
        await click("新建字段组");
        await input(name, "过期草稿");
        const endpoint = app.origin + "/api/v1/cargo/field-groups";
        const headers = {
          Cookie: await app.login("follow", app.origin),
          Origin: app.origin,
          "Content-Type": "application/json",
          "X-Zhixu-Request": "1",
        };
        const snapshot = await (await fetch(endpoint, { headers })).json();
        const groups = ["出运", "跟进", "入库"].map((prefix) => ({
          name: prefix + "明细".repeat(18),
          id: randomUUID(),
          ids: [
            "name",
            "color",
            "purchase",
            "supplier",
            "need",
            "inbound",
            "arrived",
            "eta",
            "style",
            "unit",
            "outbound",
          ],
        }));
        const update = async (version, groups) => {
          const res = await fetch(endpoint, {
            method: "PUT",
            headers,
            body: JSON.stringify({ ownerId: snapshot.ownerId, version, groups }),
          });
          assert.equal(res.status, 200);
          return res.json();
        };
        const updated = await update(snapshot.version, groups);
        await click("保存");
        await has("字段配置已在其他窗口或设备更新");
        assert.equal(await evaluate(find(name) + ".value"), "过期草稿");
        await click("取消");
        await until("!document.querySelector('.oge-top') && !document.querySelector('.mt-choices')", "direct return to list");
        await has(groups[0].name);
        await click(groups[0].name);
        for (const width of [390, 900, 1200, 1440]) {
          await resize(width);
          assert.deepEqual(await views(), [
            groups[0].name, groups[1].name, "更多字段组", "全部列",
          ]);
          await screen("field-long-" + width);
          assert.ok(
            await evaluate(
              "Array.from(document.querySelectorAll('.mt-controls > *, .wg-track-actions button')).every(e=>e.getBoundingClientRect().right<=innerWidth+1)",
            ),
          );
        }
        await evaluate(`(() => {
          const e=document.querySelector('.mt-columns select');
          e.value='${groups[2].id}';
          e.dispatchEvent(new Event('change',{bubbles:true}));
        })()`);
        await visit("/materials");
        await has(groups[0].name);
        assert.equal(
          await evaluate(find(".mt-columns select") + ".value"),
          groups[2].id,
        );
        assert.equal(await active(), undefined);
        // A different device removed the locally selected group.
        await update(updated.version, groups.slice(0, 2));
        await visit("/materials");
        await has(groups[0].name);
        await has("斜纹布");
        assert.deepEqual(await views(), [groups[0].name, groups[1].name, "全部列"]);
        assert.equal(await active(), "全部列");
        assert.equal((await header()).length, 26);
        assert.deepEqual(errors, []);
      },
    );
  },
);
