import ExcelJS from "exceljs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { syntheticEdition, withShipmentLedger } from "./gps-fixture.mjs";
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
        "ExpContractNo id lx CnName QtyUnit TotalNum cgmxid cgnum rkmxid rknum ckmxid ckdh ckrq OutStoreNum cymxid cydh cyrq CYNum TransType CnColor".split(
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
        "藏青",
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
      if (i === 0)
        row[materials.fields.indexOf("CnName")] = "加厚双面斜纹染色布".repeat(
          6,
        );
      if (i === 1) row[materials.fields.indexOf("CnName")] = "纯棉罗纹";
      if (i === 2) row[materials.fields.indexOf("CnName")] = "";
      row[materials.fields.indexOf("ckdh")] = "ISSUE" + i;
      row[materials.fields.indexOf("cydh")] = "SHIP" + i;
      materials.rows.push(row);
    }
    for (const n of ["派送1", "派送2", "INVALID"])
      invoices.rows.push(["ISSUE2", "SHIP2", "面料", n]);
    // Repeated names and colors are separate allocations, including across units.
    for (let i = 0; i < 371; i++) {
      const extra = [...materials.rows[i % 2]];
      const [name, color, unit, quantity] = [
        ["全棉斜纹布", "藏青", "米", 12],
        ["树脂纽扣", "本白", "粒", 500],
        ["全棉斜纹布", "藏青", "千克", 3.5],
        ["金属拉链", "古铜", "条", 20],
        ["涤纶缝纫线", "墨绿", "轴", 16],
        ["棉织带", "浅灰", "米", 28],
      ][i % 6];
      extra[materials.fields.indexOf("CnName")] = name;
      extra[materials.fields.indexOf("CnColor")] = color;
      extra[materials.fields.indexOf("QtyUnit")] = unit;
      for (const field of [
        "TotalNum",
        "cgnum",
        "rknum",
        "OutStoreNum",
        "CYNum",
      ])
        extra[materials.fields.indexOf(field)] = quantity;
      for (const field of ["id", "cgmxid", "rkmxid", "ckmxid", "cymxid"])
        extra[materials.fields.indexOf(field)] = 200 + i;
      extra[materials.fields.indexOf("ckrq")] = day(-2 + (i % 2));
      extra[materials.fields.indexOf("ckdh")] = "NEW" + i;
      materials.rows.push(extra);
      invoices.rows.push(["NEW" + i, "SHIP" + (i % 2), "面料", "NEW-CX"]);
    }
    declarations.rows.push(["D5", "NEW-CX"]);
    edition.gps = projectFreight(
      {
        at: new Date().toISOString(),
        contracts,
        ...withShipmentLedger(materials),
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
        const table =
          "document.querySelector('[role=dialog] table[aria-label=本批物料明细]')";
        const confirm = "document.querySelector('[role=dialog] .solid')";
        const preview = `[...document.querySelectorAll('td[data-label="关联物料"] button')].find(b=>b.closest('tr').innerText.includes('NEW-CX'))`;
        const detailRequests =
          "performance.getEntriesByType('resource').filter(r=>r.name.includes('/gps/shipment?')).length";
        const closePreview = async () => {
          await evaluate(
            "document.querySelector('[aria-label=关闭关联物料]').click()",
          );
          await until(
            "!document.querySelector('[role=dialog]')",
            "close linked materials",
          );
        };
        const mergeButton =
          "[...document.querySelectorAll('button')].find(b=>b.textContent==='归并发票')";
        const invoiceInput = "#wg-merge-invoice";
        const inputInvoice = (name) =>
          evaluate(`(() => {
            const e=document.querySelector('${invoiceInput}');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(name)});
            e.dispatchEvent(new Event('input',{bubbles:true}));
          })()`);
        async function allBatches(){
          const select="document.querySelector('select[aria-label=筛选来源批次]')";
          await until("!!"+select+"?.querySelector('option[value=全部批次]')","all batches");
          await evaluate("(()=>{const e="+select+";e.value='全部批次';e.dispatchEvent(new Event('change',{bubbles:true}))})()");
          await until(select+".value==='全部批次'","all selected");
        }
        async function openMerge() {
          await until("!!"+mergeButton,"invoice action");
          await evaluate(mergeButton + ".closest('details').querySelector('summary').click()");
          await evaluate(mergeButton + ".click()");
          await until(
            "!!document.querySelector('#wg-merge-invoice')",
            "merge form",
          );
          assert.equal(await evaluate(confirm + ".disabled"), true);
          await inputInvoice("NEW-CX");
          await evaluate(
            "document.querySelector('.wg-merge-input button').click()",
          );
          await until(table + "?.tBodies[0].rows.length===1", "source preview");
          await has("确认归入 NEW-CX");
          assert.equal(await evaluate(confirm + ".disabled"), false);
          assert.equal(
            await evaluate(`(() => {
            const e=document.querySelector(".wg-merge-modal");
            return e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().width<=innerWidth;
          })()`),
            true,
          );
        }
        const openArrival = () =>
          evaluate(
            preview+".closest('tr').querySelector('.wg-freight-cell > button').click()",
          );
        async function verifyBatch() {
          await has("2 份合同 · 371 行分配");
          await until("document.querySelectorAll('.wg-freight-line').length===371","full scope across contracts");
          assert.equal(await evaluate(confirm + ".disabled"), true);
          await evaluate("document.querySelector('.wg-freight-lead input').click()");
          await has("确认整批到厂");
          assert.equal(await evaluate(confirm + ".disabled"), false);
          assert.equal(await evaluate("document.querySelectorAll('.wg-freight-line input:checked').length"),371);
          await has("可收 3.5 千克");
          await has("可收 12 米");
          await has("可收 500 粒");
        }
        async function verifyPreview() {
          await until(
            table + "?.tBodies[0].rows.length === 371",
            "complete invoice",
          );
          assert.deepEqual(
            await evaluate(
              `Array.from(${table}.tHead.rows[0].cells,c=>c.innerText)`,
            ),
            ["款号", "品名", "颜色", "数量"],
          );
          const rows = await evaluate(
            `Array.from(${table}.tBodies[0].rows,r=>Array.from(r.cells,c=>c.textContent))`,
          );
          assert.equal(new Set(rows.map((r) => r[0])).size, 2);
          for (const line of [
            "全棉斜纹布/藏青/12 米",
            "全棉斜纹布/藏青/3.5 千克",
            "树脂纽扣/本白/500 粒",
          ])
            assert.ok(
              rows.some((r) => r.slice(1).join("/") === line),
              line,
            );
          assert.equal(
            await evaluate(
              `${table}.parentElement.scrollWidth<=${table}.parentElement.clientWidth+1`,
            ),
            true,
          );
        }
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 1000,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await visit("/transit");
          await allBatches();
          await has("DEMO-CX");
          await has("艾诺科同步");
          assert.equal(await evaluate("document.querySelectorAll('[aria-label=记录来源]').length"), 0);
          await has("按预计日补录");
          await has("共 5 批");
          await has("快递2026-12-07");
          await has("按出库日归批");
          await has("未报关快递");
          await has("暂未报关");
          await has("品名待核");
          assert.equal(await evaluate(detailRequests), 0);
          assert.equal(
            await evaluate(preview + ".textContent"),
            "全棉斜纹布、树脂纽扣等 5 种",
          );
          assert.ok(
            await evaluate(
              `[...document.querySelectorAll('td[data-label="关联物料"] button')].every(b=>b.offsetHeight<=2*parseFloat(getComputedStyle(b).lineHeight)+1)`,
            ),
          );
          assert.doesNotMatch(
            await evaluate("document.body.innerText"),
            /Cargo-GPS|手工台账|新建出运批次|NB-260/,
          );
          await screen("invoice-" + width);
          const visible = await evaluate("[...document.querySelectorAll('td:first-child button')].map(b=>b.textContent)");
          assert.ok(visible.indexOf("NEW-CX")<visible.indexOf("DEMO-CX"));
          assert.ok(visible.includes("暂未报关")&&visible.includes("未报关快递"));
          await openMerge();
          await has("尚未到厂，归并后随整票确认");
          await screen("merge-preview-" + width);
          await evaluate(
            "document.querySelector('.wg-merge-scope button').click()",
          );
          await until(
            table + "?.tBodies[0].rows.length===372",
            "whole projected invoice",
          );
          await inputInvoice("NEW-CX-bad");
          assert.equal(await evaluate(confirm + ".disabled"), true);
          await evaluate(
            "document.querySelector('.wg-merge-input button').click()",
          );
          await has("未匹配到唯一可用发票");
          await evaluate(
            "document.querySelector('[role=dialog] footer button').click()",
          );
          await until(
            "!document.querySelector('[role=dialog]')",
            "cancel merge",
          );
          assert.equal(
            (await f.pool.query("SELECT * FROM cargo_shipment_merges"))
              .rowCount,
            0,
          );
          await evaluate(preview + ".click()");
          await until(
            table + "?.tBodies[0].rows.length === 371",
            "all materials",
          );
          assert.equal(await evaluate(detailRequests), 1);
          assert.ok(
            await evaluate(
              "!document.querySelector('[role=dialog] input, [role=dialog] .solid')",
            ),
          );
          await screen("linked-items-" + width);
          await verifyPreview();
          await closePreview();
          await openArrival();
          await verifyBatch();
          assert.equal(
            await evaluate("document.querySelector('[role=dialog] ul')===null"),
            true,
          );
          assert.equal(
            await evaluate(
              "document.querySelector('[role=dialog] input').value",
            ),
            day(),
          );
          await screen("arrival-" + width);
          assert.ok(
            await evaluate(`(() => {
            const el=document.querySelector('.wg-freight-lines');
            el.scrollTop=el.scrollHeight;
            return el.scrollTop>0 && el.scrollWidth<=el.clientWidth+1 && el.lastElementChild.getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom+1;
          })()`),
          );
          await has("DEMO-222");
          await has("DEMO-670");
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
        assert.equal(
          await evaluate(preview + ".textContent"),
          "全棉斜纹布、涤纶缝纫线",
        );
        await evaluate(preview + ".click()");
        await until(
          table + "?.tBodies[0].rows.length === 186",
          "current contract only",
        );
        assert.doesNotMatch(
          await evaluate(table + ".innerText"),
          /树脂纽扣|金属拉链|棉织带/,
        );
        await closePreview();
        await evaluate(`(() => {
          const request = window.fetch.bind(window);
          let calls = 0;
          window.fetch = async (...args) => {
            if (!String(args[0]).includes("/gps/shipment?")) return request(...args);
            if (++calls === 1) return new Response("{}", {status:503});
            const response = await request(...args);
            if (calls !== 2) return response;
            const detail = await response.json();
            return Response.json({...detail, capturedAt:"2020-01-01T00:00:00Z"});
          };
        })()`);
        await openArrival();
        await until(
          "document.querySelector('[role=dialog] [role=alert]')?.innerText.includes('重试')",
          "detail retry",
        );
        assert.equal(await evaluate(confirm + ".disabled"), true);
        await evaluate(
          "document.querySelector('[role=dialog] [role=alert] button').click()",
        );
        await has("批次已变化");
        assert.equal(await evaluate(confirm + ".disabled"), true);
        await evaluate(
          "document.querySelector('[role=dialog] footer button').click()",
        );
        await until(
          "!document.querySelector('[role=dialog]')",
          "close stale batch",
        );
        await openArrival();
        await verifyBatch();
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
        await has("已登记到厂");
        await visit("/transit");
        await allBatches();
        await has("人工登记");
        await has("371 / 371 行");
        await evaluate(
          "[...document.querySelectorAll('button')].find(b=>b.textContent.includes('NEW-CX')).click()",
        );
        await until(
          "document.querySelector('[role=dialog]')?.innerText.includes('人工登记')",
          "arrival provenance",
        );
        await screen("arrival-detail");
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 940,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await visit("/transit?order=" + f.primary);
        await allBatches();
        await openMerge();
        await has("2 份合同 · 372 行");
        await has("计入到厂");
        await screen("merge-recorded");
        await evaluate(confirm + ".click()");
        await has("已归入 NEW-CX");
        await has("含人工归并");
        // The merge receipt on main sits above the table. It must reserve
        // space inside the viewport even when the user narrows the window.
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1366,
          height: 768,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await until(`(() => {
          const ledger = document.querySelector(".wg-ledger");
          const notice = ledger?.querySelector(":scope > [role=status]");
          const grid = ledger?.querySelector(":scope > .wg-scroll");
          if (!notice || !grid || !notice.textContent.includes("已归入 NEW-CX")) return false;
          const box = grid.getBoundingClientRect();
          return notice.getBoundingClientRect().bottom <= box.top + 1 &&
            box.height >= 170 && box.bottom <= innerHeight + 1 &&
            grid.querySelector("tbody")?.innerText.includes("含人工归并");
        })()`, "visible merge receipt and shipment table");
        await screen("w28-merge-receipt");
        await visit("/transit");
        await allBatches();
        await has("372 / 372 行");
        await screen("merge-result");
        assert.equal(await evaluate(mergeButton + "===undefined"), true);
        await login("follow");
        await visit("/transit");
        await allBatches();
        await has("NEW-CX");
        await evaluate(preview + ".click()");
        await until(
          table + "?.tBodies[0].rows.length === 372",
          "read-only materials",
        );
        assert.ok(
          await evaluate(
            "!document.querySelector('[role=dialog] input, [role=dialog] .solid')",
          ),
        );
        await closePreview();
        const search = (value) =>
          evaluate(`(() => {
          const e=document.querySelector('input[placeholder^="发票、合同"]');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
          e.dispatchEvent(new Event('input',{bubbles:true}));
        })()`);
        const numbers =
          "[...document.querySelectorAll('td:first-child button')].map(b=>b.textContent)";
        await search("ISSUE1");
        await until(numbers + ".length===1", "merged document search");
        assert.deepEqual(await evaluate(numbers), ["NEW-CX"]);

        // Second snapshot, deliberately reverse document numbers across the page boundary.
        for (let i = 29; i > 0; i--) {
          const row = [...materials.rows[0]];
          for (const name of ["id", "cymxid", "ckmxid", "rkmxid", "cgmxid"])
            row[materials.fields.indexOf(name)] = 1000 + i;
          row[materials.fields.indexOf("ckdh")] = "ORDER" + i;
          row[materials.fields.indexOf("ckrq")] = day(
            i === 1 ? -10 : i === 2 ? -8 : -2,
          );
          materials.rows.push(row);
          invoices.rows.push(["ORDER" + i, "SHIP0", "面料", "INV-" + i]);
          declarations.rows.push(["TEST" + i, "INV-" + i]);
        }
        edition.gps = projectFreight(
          {
            at: new Date().toISOString(),
            contracts,
            ...withShipmentLedger(materials),
            invoices,
            declarations,
          },
          edition.gps,
        );
        await visit("/transit");
        await has("INV-1");
        assert.equal(await evaluate(mergeButton + "===undefined"), true);
        await screen("priority");
        await search("INV-");
        await has("1–25 / 29");
        const expected = Array.from({ length: 29 }, (_, i) => "INV-" + (i + 1));
        assert.deepEqual(await evaluate(numbers), expected.slice(0, 25));
        await evaluate(
          "document.querySelector('.wg-pages button:last-child').click()",
        );
        await has("26–29 / 29");
        assert.deepEqual(await evaluate(numbers), expected.slice(25));
        // Consume the application's real XLSX blob without a system download.
        async function exported() {
          await evaluate(`(() => {
          delete window.sheetBytes;
          const click = HTMLAnchorElement.prototype.click;
          HTMLAnchorElement.prototype.click = async function() {
            HTMLAnchorElement.prototype.click=click;
            const data=await (await fetch(this.href)).arrayBuffer();
            window.sheetBytes=Array.from(new Uint8Array(data));
          };
          [...document.querySelectorAll('button')].find(b=>b.textContent.includes('导出筛选结果')).click();
        })()`);
          await until("!!window.sheetBytes", "shipment workbook");
          const book = new ExcelJS.Workbook();
          await book.xlsx.load(Buffer.from(await evaluate("window.sheetBytes")));
          return book.worksheets[0].getColumn(1).values.slice(2);
        }
        assert.deepEqual(await exported(),expected);
        await evaluate("document.querySelector('.wg-arrival-toggle').click()");
        await until(numbers+".length===1","today after search");
        assert.deepEqual(await evaluate(numbers),["INV-2"]);
        await evaluate("document.querySelector('.wg-arrival-tabs button:nth-child(3)').click()");
        await has("1–25 / 27");
        assert.deepEqual(await evaluate(numbers),expected.slice(2,27));
        await evaluate("document.querySelector('.wg-pages button:last-child').click()");
        await has("26–27 / 27");
        assert.deepEqual(await exported(),expected.slice(2));
        await evaluate("document.querySelector('.wg-arrival-toggle').click()");
        await has("26–29 / 29");
        assert.deepEqual(await evaluate(numbers),expected.slice(25));
        assert.deepEqual(errors, []);
      },
    );
  },
);
