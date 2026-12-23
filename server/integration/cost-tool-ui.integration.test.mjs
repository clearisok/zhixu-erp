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
