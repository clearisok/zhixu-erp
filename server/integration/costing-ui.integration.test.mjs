import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../app.ts";
import { createCosting } from "../cost/routes.ts";
import { dualFixture } from "../../tests/fixtures/cost-dual.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";

// Run against a Next session build. Synthetic identities and evidence only.
test(
  "Next costing • gated navigation, factory drilldown and session revocation",
  { timeout: 60000 },
  async (t) => {
    const home = await mkdtemp(join(tmpdir(), "cost-ui-"));
    const allowedOrigins = [];
    const actor = {
      userId: "test",
      username: "test",
      userName: "成本验收",
      permissions: [
        "order.view",
        "style_progress.read",
        "commercial.labor.view",
        "schedule.view",
        "closing.view",
        "quote.view",
      ],
    };
    let reads = 0;
    const release = Promise.withResolvers();
    const server = createServer(
      createApp({
        pool: {},
        allowedOrigins,
        identityAuthority: { mode: "session", resolve: async () => actor },
        staticDirectory: resolve("dist/client"),
        costing: createCosting(home, async (style, notify) => {
          assert.equal(style, reads === 0 ? "D-A" : "D");
          reads++;
          notify({ done: 1, total: 4 });
          await release.promise;
          return dualFixture();
        }, true, async () => dualFixture().contracts.map(({ order }) => ({
          style: order.GoodsDesc,
          factory: order.InsideOrderNo,
          quantity: order.Num,
        }))),
      }),
    );
    t.after(async () => {
      release.resolve();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await rm(home, { recursive: true, force: true });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    allowedOrigins.push(origin);
    await withDeskBrowser(
      t,
      { origin },
      async ({ visit, evaluate, command, has, until, screen, errors }) => {
        const size = (width) =>
          command("Emulation.setDeviceMetricsOverride", {
            width,
            height: 850,
            deviceScaleFactor: 1,
            mobile: width < 600,
          });
        const click = (selector) =>
          evaluate(
            "document.querySelector(" + JSON.stringify(selector) + ").click()",
          );
        const input = async (selector, text) => {
          await evaluate(
            "document.querySelector(" + JSON.stringify(selector) + ").select()",
          );
          await command("Input.insertText", { text });
        };
        const menu = () =>
          evaluate(
            "[...document.querySelectorAll('.ops-sidebar nav[aria-label=主导航] > button b')].map(b=>b.textContent)",
          );
        await size(1440);
        await visit("/costing");
        await has("当前账号没有整款成本核算权限");
        assert.equal((await menu()).includes("成本核算"), false);
        actor.permissions.push("costing.calculate");
        await visit("/costing");
        await has("输入业务款号");
        const labels = await menu();
        assert.match(labels.join("/"), /出运批次\/成本核算\/关账中心/);
        assert.equal(
          await evaluate(
            "document.querySelector('.ops-sidebar nav button[aria-current=page] b').textContent",
          ),
          "成本核算",
        );
        await input("#cost-query", "D-A");
        await input(".cost-fx input", "7");
        await click(".cost-tools .solid");
        await has("正在核对合同 1 / 4");
        await visit("/costing");
        await has("正在核对合同 1 / 4");
        assert.equal(await evaluate("document.querySelector('#cost-query').value"), "D-A");
        release.resolve();
        await has("成本构成");
        await click(".cost-drawer header button");
        await until("!document.querySelector('.cost-drawer')", "factory drawer closed");
        await has("10.1823");
        assert.equal(reads, 1);
        assert.equal(
          await evaluate("document.querySelectorAll('.cost-factory').length"),
          3,
        );
        await click(".ops-page-views button:last-child");
        await has("305.47");
        await click(".cost-factory .cost-focus button");
        await has("成本构成");
        await click(".cost-drawer header button");
        await until("!document.querySelector('.cost-drawer')", "detail dismissed");
        const key = (key) => command("Input.dispatchKeyEvent", { type: "keyDown", key });
        await input("#cost-query", "da");
        await click(".cost-tools .solid");
        await has("所属业务款 D · 30 件");
        assert.equal(reads, 1, "entering a fragment must not start another read");
        await key("ArrowDown");
        await key("Enter");
        await until("document.querySelector('#cost-query').value === 'D-A'", "keyboard selection");
        assert.equal(reads, 1, "suggestions never contact the source");
        await click(".cost-tools .solid");
        await until("document.querySelector('#cost-query').disabled", "start selected sync");
        await until("!document.querySelector('#cost-query').disabled && document.querySelector('.cost-factory[data-selected=true] th')?.innerText.includes('D-A')", "selected whole style with factory highlighted");
        assert.equal(reads, 2);
        assert.equal(await evaluate("document.querySelectorAll('.cost-factory').length"), 3);
        await has("已知成本");
        await has("面料均价");
        await has("出库 − 采购");
        assert.deepEqual(
          await evaluate("[...document.querySelectorAll('.cost-master .cost-warnings,.cost-subtotal .cost-warnings')].map(x=>Number(x.innerText))"),
          [1, 2, 3],
        );
        await click(".cost-master .cost-warnings");
        await until("document.querySelectorAll('.cost-alert-list button').length===1", "only warnings in comparison");
        await click(".cost-master .cost-warnings");
        await input("#cost-query", "d3");
        await has("所属业务款 D · 6 件");
        await click(".cost-style-results [role=option]");
        await until("document.querySelector('.cost-factory[data-selected=true] th')?.innerText.includes('D-3')", "focus selected factory");
        assert.equal(reads, 2);
        await size(390);
        await until(
          "!!document.querySelector('.ops-mobile-menu-trigger')",
          "mobile navigation",
        );
        await screen("mobile-cost");
        await click(".ops-mobile-menu-trigger");
        await until(
          "!!document.querySelector('.ops-touch-navigation .active')",
          "menu",
        );
        assert.match(
          await evaluate(
            "[...document.querySelectorAll('.ops-touch-navigation section:first-child > button b')].map(b=>b.textContent).join('')",
          ),
          /出运批次成本核算关账中心/,
        );
        await click(".ops-touch-navigation .active");
        await until(
          "!document.querySelector('.ops-touch-navigation')",
          "close",
        );
        actor.permissions.pop();
        await click(".ops-page-actions button[aria-label=历史记录]");
        await has("登录或核算权限已变更");
        assert.equal(
          await evaluate("!!document.querySelector('.cost-master')"),
          false,
        );
        assert.deepEqual(errors, []);
      },
    );
  },
);
