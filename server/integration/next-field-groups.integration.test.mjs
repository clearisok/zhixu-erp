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
        const edit = async () => {
          await click("物料设置");
          await click("字段配置");
          await has("新建字段组");
        };
        const name = ".oge-top input";
        const left = "input[aria-label=搜索可选字段]";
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
        await input(".mt-search input[type=search]", "DEMO-670");
        await has("DEMO-670");
        await click("物料设置");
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
        await click("勾选 需求");
        await screen("field-editor");
        await evaluate("window.dispatchEvent(new Event('focus'))");
        await saved("到厂核对");
        await has("斜纹布");
        const columns = [
          "品名",
          "颜色",
          "已到厂数量",
          "供应商",
          "预计到柬日期",
        ];
        assert.equal(await active(), "到厂核对");
        assert.deepEqual(await header(), columns);
        assert.equal(
          await evaluate(find(".mt-search input[type=search]") + ".value"),
          "DEMO-670",
        );
        await screen("field-view");
        await click("平铺列表");
        await has("斜纹布");
        assert.deepEqual(await header(), ["工厂款号", ...columns]);
        await click("斜纹布");
        await has("全部事件");
        await visit("/materials");
        await has("到厂核对");
        await has("斜纹布");
        assert.deepEqual(await header(), columns);
        await click("全部 23 列");
        assert.equal((await header()).length, 23);
        await click("到厂核对");
        await edit();
        await input(name, "放弃修改");
        await click("取消");
        await click("返回物料");
        assert.equal(await active(), "到厂核对");
        await resize(390);
        await edit();
        await input(name, "到厂进度");
        await screen("field-editor-mobile");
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
        await saved("常用列");
        assert.equal(await active(), "常用列");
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
        assert.equal(
          (
            await fetch(endpoint, {
              method: "PUT",
              headers,
              body: JSON.stringify({ ...snapshot, groups }),
            })
          ).status,
          200,
        );
        await click("保存");
        await has("字段配置已在其他窗口或设备更新");
        assert.equal(await evaluate(find(name) + ".value"), "过期草稿");
        await click("取消");
        await click("返回物料");
        await has(groups[0].name);
        await click(groups[0].name);
        for (const width of [390, 900, 1200, 1440]) {
          await resize(width);
          await screen("field-long-" + width);
          assert.ok(
            await evaluate(
              "Array.from(document.querySelectorAll('.mt-tools > *')).every(e=>e.getBoundingClientRect().right<=innerWidth+1)",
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
        assert.deepEqual(errors, []);
      },
    );
  },
);
