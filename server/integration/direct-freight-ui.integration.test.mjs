import { test } from "node:test";
import assert from "node:assert/strict";
import { syntheticEdition } from "./gps-fixture.mjs";
import { day, startFulfillment } from "./next-fulfillment-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { projectFreight } from "../cargo/direct-freight.ts";

test(
  "Next: one invoice across two contracts, trace numbers and receipt provenance on desktop and mobile",
  { timeout: 110000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const edition = await syntheticEdition(f.pool);
    const contracts = [
      ...new Map(
        edition.gps.orders.map((o) => [
          o.sourceId,
          [o.sourceId, o.contract, o.style],
        ]),
      ).values(),
    ];
    const materials = {
      report: "6087051",
      fields:
        "ExpContractNo id lx CnName QtyUnit TotalNum cgmxid cgnum rkmxid rknum ckmxid ckdh ckrq OutStoreNum cymxid cydh cyrq CYNum TransType".split(
          " ",
        ),
      rows: contracts.map(([, c], i) => [
        c,
        i + 1,
        "面料",
        "染色布",
        "米",
        12,
        i + 1,
        12,
        i + 1,
        12,
        i + 1,
        "OUT" + i,
        "2026-12-0" + (7 + i),
        12,
        i + 1,
        "SHIP" + i,
        "2026-12-08",
        12,
        "Land quickly",
      ]),
    };
    const invoices = {
      report: "6087119",
      fields: ["ckbillno", "cybillno", "lx", "invoiceno"],
      rows: contracts.map((_, i) => [
        "OUT" + i,
        "SHIP" + i,
        "面料",
        "DEMO-CX-" + (i ? "B" : "A"),
      ]),
    };
    const declarations = {
      report: "6086020",
      fields: ["BillNo", "InvoiceNo"],
      rows: [
        ["D1", "DEMO-CX-A"],
        ["D2", "DEMO-CX-B"],
        ["D3", "派送1"],
        ["D4", "派送2"],
      ],
    };
    for (const [i, mode] of ["Express", "Sea", "Express"].entries()) {
      const row = [...materials.rows[0]];
      for (const field of ["id", "cgmxid", "rkmxid", "ckmxid", "cymxid"])
        row[materials.fields.indexOf(field)] = 100 + i;
      row[materials.fields.indexOf("TransType")] = mode;
      row[materials.fields.indexOf("ckdh")] = "ISSUE" + i;
      row[materials.fields.indexOf("cydh")] = "SHIP" + i;
      materials.rows.push(row);
    }
    for (const n of ["派送1", "派送2", "INVALID"])
      invoices.rows.push(["ISSUE2", "SHIP2", "面料", n]);
    for (const [i, row] of materials.rows.slice(0, 2).entries()) {
      const extra = [...row];
      for (const field of ["id", "cgmxid", "rkmxid", "ckmxid", "cymxid"])
        extra[materials.fields.indexOf(field)] = 200 + i;
      extra[materials.fields.indexOf("ckrq")] = day(-2 + i);
      extra[materials.fields.indexOf("ckdh")] = "NEW" + i;
      materials.rows.push(extra);
      invoices.rows.push(["NEW" + i, "SHIP" + i, "面料", "NEW-CX"]);
    }
    declarations.rows.push(["D5", "NEW-CX"]);
    edition.gps = projectFreight(
      {
        at: new Date().toISOString(),
        contracts,
        materials,
        invoices,
        declarations,
      },
      edition.gps,
    );
    const origin = await f.serve("enabled", edition);
    await withDeskBrowser(
      t,
      { ...f, origin },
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
        await login("buyer");
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 1000,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await visit("/transit");
          await has("DEMO-CX");
          await has("按预计日补录");
          await has("共 3 批");
          await has("快递2026-12-07");
          await has("按出库日归批");
          await has("未报关快递");
          await has("暂未报关");
          assert.doesNotMatch(
            await evaluate("document.body.innerText"),
            /部分到厂|Cargo-GPS/,
          );
          await screen("invoice-" + width);
          await evaluate(
            "[...document.querySelectorAll('button')].find(b=>b.textContent==='确认到厂').click()",
          );
          await has("确认整批到厂");
          await has("2 份合同 · 2 行分配");
          assert.equal(
            await evaluate(
              "document.querySelector('[role=dialog] input').value",
            ),
            day(),
          );
          await screen("arrival-" + width);
          await evaluate(
            "[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='取消').click()",
          );
          await until("!document.querySelector('[role=dialog]')", "cancel");

          await evaluate(
            "[...document.querySelectorAll('button')].find(b=>b.textContent.includes('DEMO-CX')).click()",
          );
          await has("DEMO-CX-A / DEMO-CX-B");
          await has("2026-12-16");
          await screen("invoice-detail-" + width);
          await visit("/materials");
          await has("染色布");
          await screen("materials-" + width);
        }
        await visit("/transit?order=" + f.primary);
        await has("确认到厂");
        await evaluate(
          "[...document.querySelectorAll('button')].find(b=>b.textContent==='确认到厂').click()",
        );
        await has("2 份合同 · 2 行分配");
        await has("DEMO-222");
        const setDate = (date) =>
          evaluate(`(() => {
          const e=document.querySelector('[role=dialog] input');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'${date}');
          e.dispatchEvent(new Event('input',{bubbles:true}));
        })()`);
        await setDate(day(-2));
        await has("请选择最晚出库日");
        await setDate(day(-1));
        await evaluate(
          "document.querySelector('[role=dialog] .solid').click()",
        );
        await has("人工登记");
        await visit("/transit");
        await has("人工登记");
        await has("2 / 2 行");
        await evaluate(
          "[...document.querySelectorAll('button')].find(b=>b.textContent.includes('NEW-CX')).click()",
        );
        await until(
          "document.querySelector('[role=dialog]')?.innerText.includes('人工登记')",
          "arrival provenance",
        );
        await screen("arrival-detail");
        assert.deepEqual(errors, []);
      },
    );
  },
);
