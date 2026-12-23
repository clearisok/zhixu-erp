import { test } from "node:test";
import assert from "node:assert/strict";
import { syntheticEdition } from "./gps-fixture.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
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
    edition.gps = projectFreight(
      {
        at: "2026-12-23T06:00:00Z",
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
      async ({ command, evaluate, login, visit, has, screen, errors }) => {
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
          await has("共 2 批");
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
            "[...document.querySelectorAll('button')].find(b=>b.textContent.includes('DEMO-CX')).click()",
          );
          await has("DEMO-CX-A / DEMO-CX-B");
          await has("2026-12-16");
          await screen("invoice-detail-" + width);
          await visit("/materials");
          await has("染色布");
          await screen("materials-" + width);
        }
        assert.deepEqual(errors, []);
      },
    );
  },
);
