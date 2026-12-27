import { dualFixture } from "../../tests/fixtures/cost-dual.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { bundle } from "../../tools/cost/start.ts";
import { Ledger } from "../../tools/cost/ledger.ts";
import { localServer } from "../../tools/cost/local.ts";

test(
  "cost • factory lookup, contract detail, short closure, historical read-only and responsive tables",
  { timeout: 60000 },
  async (t) => {
    const db = new Ledger(":memory:");
    const reader = async (style) => {
      assert.equal(style, "TEST-A");
      return {
        schema: 1,
        purchases: [],
        contracts: [
          {
            order: {
              id: "7",
              BillNo: "DEMO",
              InsideOrderNo: "TEST-A（子款）",
              GoodsDesc: "TEST",
              Num: "100",
              QtyUnit: "件",
              Status: "生效",
            },
            colors: [{ BillNo: "DEMO", SizeNum: "100" }],
            materials: [],
            shipments: [
              {
                id: "11",
                ExpContractNo: "DEMO",
                GoodsNo: "TEST",
                insideorderno: "TEST-A(子款)",
                billno: "Y1",
                Num: "96",
                QtyUnit: "件",
              },
            ],
          },
        ],
      };
    };
    const app = localServer(db, reader, await bundle());
    app.listen(0, "127.0.0.1");
    await once(app, "listening");
    t.after(() => {
      app.closeAllConnections();
      app.close();
      db.close();
    });
    const origin = "http://127.0.0.1:" + app.address().port;
    await withDeskBrowser(
      t,
      { origin },
      async ({ evaluate, command, until, has, screen, visit, errors }) => {
        const click = (selector) =>
          evaluate(
            "document.querySelector(" + JSON.stringify(selector) + ").click()",
          );
        const input = async (selector, text) => {
          await evaluate(
            "document.querySelector(" + JSON.stringify(selector) + ").focus()",
          );
          await command("Input.insertText", { text });
        };
        const close = () => click(".qc-drawer > header button");
        await visit("/");
        await has("输入业务款号");
        await input("input", "TEST-A");
        await click(".cost-tools button");
        await has("暂无已知金额");
        await click(".cost-tabs button:nth-child(4)");
        await has("确认短装完结后");
        await screen("cost-detail");
        await input(".cost-review textarea", "演示核实");
        await click(".cost-review button");
        await has("撤回后按订单核算");
        assert.equal(
          await evaluate(
            "document.querySelector('.cost-master td:nth-child(4)').textContent",
          ),
          "96",
        );
        await close();
        await click(".cost-master button");
        await until("!document.querySelector('.cost-basis')", "collapsed");
        await click(".cost-master button");
        await click(".cost-switch button:nth-child(2)");
        // Force a long comparison in the test DOM without writing a second version.
        await evaluate(`(() => {
          const row = document.querySelector('.cost-compare tbody:last-child tr');
          for(let i=0;i<20;i++) row.parentElement.append(row.cloneNode(true));
          document.querySelector('.cost-scroll-main').scrollTop=240;
        })()`);
        for (const width of [1920, 1536, 1440, 1280, 900, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: 900,
            deviceScaleFactor: width === 1536 ? 1.25 : 1,
            mobile: width === 390,
          });
          await screen("cost-" + width);
          assert.equal(
            await evaluate(`(() => {
            const r=document.querySelector('.cost-master th').getBoundingClientRect();
            return !!document.elementFromPoint(r.x+12, r.y+18)?.closest('.cost-master');
          })()`),
            true,
            "sticky aggregate at " + width,
          );
        }
        await evaluate(
          "document.querySelectorAll('.cost-compare tbody:last-child tr:not(:first-child)').forEach(r=>r.remove())",
        );
        await click(".cost-bar nav button");
        await has("核算历史");
        await click(".cost-record:last-child");
        await has("历史版本");
        await click(".cost-basis");
        await has("历史版本只读");
        assert.equal(
          await evaluate(
            "document.querySelector('.cost-review button')===null",
          ),
          true,
        );
        await screen("cost-history-mobile");
        await close();
        await visit("/");
        await has("短装完结");
        assert.equal(await evaluate("localStorage.length"), 0);
        assert.deepEqual(errors, []);
      },
    );
  },
);

test("cost • open, closed and unlinked fabric rows stay distinct on the same report", async (t) => {
  const e = dualFixture();
  e.purchases = e.purchases.filter((p) => p.category !== "面料");
  e.issues = e.issues.filter((p) => p.category !== "面料");
  for (const [i, c] of e.contracts.entries()) {
    const m = c.materials[0];
    c.materials[0] = {
      ...c.materials.at(-1),
      lx: "面料",
      id: m.id,
      CnName: "针织布",
      fabricPurStatus: ["未采购", "未采购", "已结束", "已结束"][i],
      ...(i === 3 ? { unlinkedPO: "PO-TEST" } : {}),
    };
  }
  const db = new Ledger(":memory:");
  db.sync(e, "D", "6.5");
  const app = localServer(
    db,
    async () => assert.fail("history must not sync"),
    await bundle(),
  );
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.closeAllConnections();
    app.close();
    db.close();
  });
  const origin = "http://127.0.0.1:" + app.address().port;
  await withDeskBrowser(
    t,
    { origin },
    async ({ visit, has, evaluate, screen, errors }) => {
      await visit("/zhixu");
      await has("自购面料缺项，综合成本暂计");
      const buttons =
        "[...document.querySelectorAll('.cost-factory button[aria-label*=\" 面料成本 \"]')]";
      assert.deepEqual(
        await evaluate(
          buttons +
            ".map(b=>[b.ariaLabel.split(' ')[0],b.innerText.split('\\n')[0]]).sort()",
        ),
        [
          ["D-3", "已结束未采购"],
          ["D-4", "采购关联异常"],
          ["D-A", "待采购"],
        ],
      );
      assert.equal(
        await evaluate(
          "document.querySelector('.cost-master').innerText.includes('已结束未采购')",
        ),
        false,
      );
      await evaluate(
        buttons + ".find(b=>b.ariaLabel.startsWith('D-4 ')).click()",
      );
      await has("PO-TEST");
      await screen("cost-fabric-link");
      assert.deepEqual(errors, []);
    },
  );
});

test(
  "cost • Next page and standalone entry share data, controls, export and history",
  { timeout: 60000 },
  async (t) => {
    const db = new Ledger(":memory:");
    let reads = 0;
    const app = localServer(
      db,
      async (style) => {
        assert.equal(style, "D");
        reads++;
        return dualFixture();
      },
      await bundle(),
    );
    app.listen(0, "127.0.0.1");
    await once(app, "listening");
    t.after(() => {
      app.closeAllConnections();
      app.close();
      db.close();
    });
    const origin = "http://127.0.0.1:" + app.address().port;
    await withDeskBrowser(
      t,
      { origin },
      async ({ evaluate, command, until, has, screen, visit, errors }) => {
        const click = (q) =>
          evaluate("document.querySelector(" + JSON.stringify(q) + ").click()");
        const input = async (q, text) => {
          await evaluate(
            "document.querySelector(" + JSON.stringify(q) + ").select()",
          );
          await command("Input.insertText", { text });
        };
        const size = (width) =>
          command("Emulation.setDeviceMetricsOverride", {
            width,
            height: 850,
            deviceScaleFactor: 1,
            mobile: width < 600,
          });
        const rows = () =>
          evaluate(
            "[...document.querySelectorAll('.cost-factory')].map(r=>r.textContent)",
          );
        const main = () =>
          evaluate("document.querySelector('.cost-master').textContent");
        await size(1440);
        await visit("/zhixu");
        await has("输入业务款号");
        await click(".wf-find");
        assert.equal(await evaluate("document.activeElement.id"), "cost-query");
        await input("#cost-query", "D");
        await input(".cost-fx input", "7");
        await click(".cost-tools .solid");
        await has("10.1823");
        assert.equal(reads, 1);
        const all = await rows(),
          summary = await main();
        assert.equal(all.length, 3);
        await click(".cost-scopes button:nth-child(2)");
        await has("仅筛选明细");
        assert.equal((await rows()).length, 1);
        assert.equal(await main(), summary);
        await click(".cost-scopes button:last-child");
        assert.equal((await rows()).length, 2);
        assert.equal(await main(), summary);
        await click(".cost-master button");
        assert.equal((await rows()).length, 0);
        await click(".cost-scopes button:first-child");
        assert.deepEqual(await rows(), all);
        await click(".ops-page-views button:last-child");
        await has("305.47");
        await click(".ops-page-views button:first-child");
        await has("10.1823");
        await click(".ops-sidebar-toggle");
        await until(
          'document.querySelector(".cost-next").dataset.sidebarState==="collapsed"',
          "collapse sidebar",
        );
        await click(".ops-sidebar-toggle");
        await click(".cost-factory .cost-focus button");
        await has("综合成本暂计");
        await click(".cost-drawer header button");
        for (const width of [1440, 1280, 1100, 900, 390, 320]) {
          await size(width);
          await screen("cost-next-" + width);
          assert.ok(
            await evaluate(
              "document.querySelector('.ops-workspace').scrollWidth<=document.querySelector('.ops-workspace').clientWidth+1",
            ),
          );
        }
        await click(".ops-mobile-menu-trigger");
        await has("织序 · 本机版");
        await click(".ops-touch-navigation .active");
        await until(
          "!document.querySelector('.ops-navigation-drawer')",
          "close mobile menu",
        );
        await input(".cost-fx input", "8");
        await has("11.1490");
        assert.equal(
          await evaluate(
            "document.querySelector('.ops-page-actions button:last-child').disabled",
          ),
          true,
        );
        await click(".cost-fx button");
        await until(
          "!document.querySelector('.ops-page-actions button:last-child').disabled",
          "saved exchange rate",
        );
        assert.equal(db.list().length, 2);
        await click(".ops-page-actions button:first-child");
        await has("核算历史");
        await click(".cost-record:last-child");
        await has("10.1823");
        assert.deepEqual(await rows(), all);
        assert.equal(
          await evaluate("document.querySelector('.cost-fx input').disabled"),
          true,
        );
        await visit("/");
        await has("11.1490");
        assert.equal(
          await evaluate("!!document.querySelector('.cost-next')"),
          false,
        );
        assert.equal(await evaluate("localStorage.length"), 0);
        assert.equal(reads, 1);
        assert.deepEqual(errors, []);
      },
    );
  },
);

test(
  "cost • comparable factory costs, bill navigation, exchange-rate preview and persisted history",
  { timeout: 60000 },
  async (t) => {
    const db = new Ledger(":memory:");
    let reads = 0;
    const app = localServer(
      db,
      async () => {
        reads++;
        return dualFixture();
      },
      await bundle(),
    );
    app.listen(0, "127.0.0.1");
    await once(app, "listening");
    t.after(() => {
      app.closeAllConnections();
      app.close();
      db.close();
    });
    const origin = "http://127.0.0.1:" + app.address().port;
    await withDeskBrowser(
      t,
      { origin },
      async ({ evaluate, command, until, has, screen, visit, errors }) => {
        const click = (q) =>
          evaluate("document.querySelector(" + JSON.stringify(q) + ").click()");
        const input = async (q, text) => {
          await evaluate(
            "document.querySelector(" + JSON.stringify(q) + ").select()",
          );
          await command("Input.insertText", { text });
        };
        const count = () =>
          evaluate("document.querySelectorAll('.cost-factory').length");
        await visit("/");
        await has("输入业务款号");
        await input("input[type=search]", "D");
        await input(".cost-fx input", "7");
        await click(".cost-tools form button");
        await has("双口径核算");
        assert.equal(await count(), 3);
        await has("10.1823");
        await has("9.1851");
        await has("全部生效");
        await click(".cost-master button");
        await until("!document.querySelector('.cost-factory')", "collapse");
        await click(".cost-master button");
        await has("D-A");
        await click(".cost-switch button:nth-child(2)");
        await has("305.47");
        await click(".cost-switch button:first-child");
        for (const width of [1440, 1280, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: 900,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await screen("cost-dual-" + width);
        }
        await click('.cost-factory th button[aria-label="查看 D-3"]');
        await has("无实出");
        await click(".qc-drawer > header button");
        await click('.cost-factory th button[aria-label="查看 D-A"]');
        await has("综合成本暂计");
        for (const [tab, word] of [
          ["单耗", "海外采购提醒"],
          ["工价", "外协加工明细表"],
          ["运费", "出运明细费用分配"],
          ["自购面料", "含多余仓数量"],
          ["客供辅料", "出库单号"],
          ["成衣出运", "成衣出运登记明细表"],
        ]) {
          await evaluate(
            "[...document.querySelectorAll('.cost-tabs button')].find(b=>b.innerText.startsWith(" +
              JSON.stringify(tab) +
              ")).click()",
          );
          await has(word);
        }
        assert.equal(
          await evaluate("!!document.querySelector('.cost-review')"),
          false,
        );
        await click(".qc-drawer > header button");
        await input(".cost-fx input", "0");
        await has("请填写大于");
        await has("待填汇率");
        assert.ok(
          await evaluate("document.querySelector('.cost-fx button').disabled"),
        );
        await input(".cost-fx input", "8");
        await has("11.1490");
        assert.ok(
          await evaluate(
            "document.querySelector('.cost-bar nav button:last-child').disabled",
          ),
        );
        await click(".cost-fx button");
        await until(
          "!document.querySelector('.cost-bar nav button:last-child').disabled",
          "save FX",
        );
        assert.equal(reads, 1);
        assert.equal(db.list().length, 2);
        await visit("/");
        await has("11.1490");
        await click(".cost-bar nav button");
        await has("核算历史");
        await click(".cost-record:last-child");
        await has("10.1823");
        assert.ok(
          await evaluate("document.querySelector('.cost-fx input').disabled"),
        );
        assert.deepEqual(errors, []);
      },
    );
  },
);
