import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";
import { projectFreight } from "../cargo/direct-freight.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { day } from "./next-fulfillment-fixture.mjs";
import { startGroupFixture } from "./personal-groups-fixture.mjs";

// Use the real direct projection. Four styles with twelve colours exercise
// continuous scrolling in both ledgers and the independent shipment pager.
function populate({ edition, feed }, count = 12) {
  const colors = count === 12 ? ["藏青", "银灰", "雾蓝", "米白", "黑色", "朱红", "浅棕", "墨绿", "天蓝", "驼色", "烟灰", "灰紫"]
    : Array.from({ length: count }, (_, i) => "颜色" + i);
  const rows = feed.materials.rows.flatMap((row, i) => {
    const seed = Object.fromEntries(feed.materials.fields.map((key, j) => [key, row[j]]));
    return colors.map((color, j) => {
      const id = 101 + i * colors.length + j;
      const n = 80 + ((i + 3 * j) % 25);
      return {
        ...seed,
        ...(i === 3 && j === 0 ? {TotalNum: 80, cgnum: 85} : {}),
        id, CnColor: (711 + j) + " " + color,
        // IDs 101–133 let one search match 33 of the 48 rows across three styles.
        cgmxid: id, cgdh: (id <= 133 ? "PO-BATCH-" : "PO-") + id,
        rkmxid: id, rkdh: "IN-" + id, rknum: n,
        ckmxid: id, ckdh: "OUT-" + id, ckrq: day(-1), OutStoreNum: 60, ckhdyc: 60,
        cymxid: id, cydh: "SHIP-" + id, cyrq: day(-1), CYNum: 60,
        TransType: ["Sea", "Land", "Express"][j % 3],
      };
    });
  });
  function dataset(report, records) {
    const fields = Object.keys(records[0]);
    return { report, fields, rows: records.map((r) => fields.map((key) => r[key])) };
  }
  // One demand, two POs. Keep 85 ordered, 83 net and 84 physical while
  // exercising a surplus of 8 and a deficit of 10 on different orders.
  const receipts = rows.flatMap(r => count !== 12 || r.id !== 137 ? [r] : [
    { ...r, cgnum: 60, rknum: 68 },
    { ...r, cgmxid: 501, cgdh: "PO-501", cgnum: 25, rkmxid: 501, rkdh: "IN-501", rknum: 15,
      ckmxid: null, ckdh: null, ckrq: null, OutStoreNum: null, ckhdyc: null,
      cymxid: null, cydh: null, cyrq: null, CYNum: null, TransType: null },
  ]);
  feed.materials = dataset("6087051", receipts);
  feed.ledgers[6086257] = dataset("6086257", rows);
  feed.ledgers[6086875] = dataset("6086875", receipts.map((r) => ({
    id: r.rkmxid, InsideOrderNo: r.insideorderno, FInStoreNo: r.rkdh, PurContractNo: r.cgdh,
    Num: r.rknum, TotalNum: r.rknum + (r.rkmxid === 501 ? 0 : 1), QtyUnit: r.QtyUnit,
  })));
  feed.ledgers[6086930] = dataset("6086930", rows.map((r) => ({
    id: r.id, ExpContractNo: r.ExpContractNo, lx: r.lx, BillNo: r.cydh,
    Num: r.CYNum, qtyunit: r.QtyUnit, status: "生效",
  })));
  feed.invoices = dataset("6087119", rows.map((r) => ({
    ckbillno: r.ckdh, cybillno: r.cydh, lx: r.lx, invoiceno: "DEMO-" + r.id + "-CX-A",
  })));
  feed.declarations = dataset("6086020", rows.map((r) => ({
    BillNo: "D-" + r.id, InvoiceNo: "DEMO-" + r.id + "-CX-A",
  })));
  edition.gps = projectFreight(feed, edition.gps);
}

async function exercise(t, nativeZoom) {
  const app = await startGroupFixture(t, true);
  populate(app);
  const endpoint = app.origin + "/api/v1/cargo/field-groups";
  const headers = {
    Cookie: await app.login("buyer", app.origin), Origin: app.origin,
    "Content-Type": "application/json", "X-Zhixu-Request": "1",
  };
  const snapshot = await (await fetch(endpoint, { headers })).json();
  const groups = [{ name: "常规跟料", id: randomUUID(), ids: ["name", "color", "need", "inbound"] }];
  const put = await fetch(endpoint, {
    method: "PUT", headers, body: JSON.stringify({ ...snapshot, groups }),
  });
  assert.equal(put.status, 200);
  await withDeskBrowser(t, { ...app, nativeZoom }, async ({ command, evaluate, login, visit, until, has, screen, errors, temp }) => {
    const resize = (width, height) => command("Emulation.setDeviceMetricsOverride", {
      width, height, deviceScaleFactor: 1, mobile: width === 390,
    });
    const click = async (name) => {
      const button = `[...document.querySelectorAll("button")].find(b => !b.disabled && b.textContent.trim() === ${JSON.stringify(name)})`;
      await until("!!" + button, name);
      await evaluate(button + ".click()");
    };
    const grid = "document.querySelector('.wg-ledger .wg-scroll')";
    const initial = async (selector, count = 25) => {
      await until(`document.querySelectorAll('${selector} tbody tr').length === ${count}`, selector + " initial rows");
      assert.equal(await evaluate(`!!document.querySelector(".wg-ledger .wg-pages, .mt-wide-switch")`), false);
      assert.doesNotMatch(await evaluate("document.querySelector('.wg-ledger').innerText"),
        /上一页|下一页|物料资料|需求与入库|出运与到厂|1–25 \/|1–2 \//);
    };
    const finish = async (count) => {
      await evaluate(`${grid}.scrollTop = ${grid}.scrollHeight`);
      await until(`${grid}.querySelectorAll('tbody tr').length === ${count} &&
        !${grid}.querySelector('.mt-next-batch,.wg-pending')`, "reach every row without paging");
      assert.ok(await evaluate(grid + ".scrollTop > 0"), "more rows keep the scroll position");
      await evaluate(`${grid}.scrollTop = ${grid}.scrollHeight`);
    };
    const check = async (name, wide = false) => {
      await until(`!!${grid}?.querySelector('tbody')`, name);
      await screen(name);
      const state = await evaluate(`(() => {
        const panel = document.querySelector(".ops-workspace");
        const table = ${grid};
        const pager = document.querySelector(".wg-pages, .mt-total")?.getBoundingClientRect();
        const box = table.getBoundingClientRect();
        return {
          width: innerWidth, height: innerHeight, ratio: devicePixelRatio, pinch: visualViewport.scale,
          layout: getComputedStyle(table.querySelector("tbody tr")).display,
          pageOverflow: panel.scrollHeight - panel.clientHeight,
          rowOverflow: table.scrollHeight - table.clientHeight,
          colOverflow: table.scrollWidth - table.clientWidth,
          bottom: box.bottom, pager: pager?.top ?? innerHeight, space: innerHeight - (pager?.bottom ?? box.bottom),
          top: table.scrollTop,
        };
      })()`);
      t.diagnostic(name + " " + JSON.stringify(state));
      if (nativeZoom) {
        assert.equal(state.ratio, nativeZoom);
        assert.equal(state.pinch, 1);
      }
      assert.ok(state.pageOverflow <= 1 && state.space >= -1, name);
      assert.ok(state.rowOverflow > 100 && state.bottom <= state.pager + 1, name);
      if (wide && state.layout === "table-row") assert.ok(state.colOverflow > 100, name);
      if (state.layout === "grid") assert.ok(state.colOverflow <= 1, name);
      assert.equal(state.top, 0, name);
    };

    await login("buyer");
    if (nativeZoom) {
      const { windowId } = await command("Browser.getWindowForTarget");
      for (const [width, height] of [[1366, 768], [1440, 900]]) {
        await command("Browser.setWindowBounds", { windowId, bounds: { width, height } });
        for (const path of ["materials", "transit"]) {
          const name = "w28-" + path + "-125-" + width;
          await visit("/" + path);
          await until(`outerWidth === ${width} && outerHeight === ${height} &&
            Math.abs(innerWidth * devicePixelRatio - outerWidth) < 2`, "native window size");
          if (path === "materials") {
            await has("常规跟料");
            await click("全部列");
            await until("!!document.querySelector('.mt-wide table')", "wide material ledger");
          }
          await check(name, path === "materials");
          await screen(name);
          if (path === "materials") {
            await initial(".mt-wide");
            await finish(48);
          }
          await evaluate(`(() => {
            const table = ${grid};
            table.scrollTo(table.scrollWidth, table.scrollHeight);
          })()`);
          await until(`(() => {
            const table = ${grid};
            const row = [...table.querySelectorAll("tbody tr")].at(-1);
            const last = row.getBoundingClientRect();
            const box = table.getBoundingClientRect();
            const header = row.closest("table").querySelector("thead th").getBoundingClientRect();
            const headerPinned = getComputedStyle(row).display === "grid" ||
              (header.height > 0 && Math.abs(header.top - box.top) <= 2);
            const next = document.querySelector(".wg-pages button:last-child, .mt-total").getBoundingClientRect();
            return headerPinned && table.scrollTop > 0 && table.scrollLeft + table.clientWidth >= table.scrollWidth - 2 &&
              last.bottom <= box.bottom + 1 && last.bottom > box.top && next.bottom <= innerHeight + 1;
          })()`, name + " sticky header, last row, right edge and pager");
          if (path === "transit") {
            await click("下一页");
            await has("26–48 / 48");
          } else {
            await evaluate(grid + ".scrollTo(0, 0)");
          }
          await check(name + " return or next", path === "materials");
          // At 1440px / 125% the expanded sidebar leaves the material
          // container in card mode. Collapsing it restores the wide table.
          if (path === "materials" && width === 1440) {
            const toggle = "document.querySelector('.ops-sidebar-toggle').click()";
            await evaluate(toggle);
            await until(`${grid}.scrollWidth > ${grid}.clientWidth + 100`, "wide ledger after collapse");
            await check(name + " collapsed", true);
            await screen(name + "-collapsed");
            await evaluate(`${grid}.scrollLeft = ${grid}.scrollWidth`);
            assert.ok(await evaluate(`${grid}.scrollLeft > 100`));
            await evaluate(toggle);
            await until("document.querySelector('.ops-shell').dataset.sidebarState === 'expanded'", "restore sidebar");
          }
        }
      }
      assert.deepEqual(errors, []);
      return;
    }
    await resize(1366, 768);
    await visit("/materials");
    await has("常规跟料");
    await has("斜纹布");
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.mt-columns button'), b => b.textContent)"),
      ["常规跟料", "全部列"]);
    await check("initial flat list", true);
    await initial(".mt-flat");
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.wg-track-actions button'), b => b.innerText.trim() || b.ariaLabel)"),
      ["编辑订单组", "字段配置", "设置", "导出数据", "刷新记录"]);
    assert.doesNotMatch(await evaluate("document.body.innerText"), /按款分组|平铺列表|仅看待确认|原核对/);
    assert.equal(await evaluate("document.querySelectorAll('.mt-subtotal').length"), 0);
    await screen("materials-compact");
    const strip = 'document.querySelector(".mt-total")';
    const total = await evaluate(strip + ".innerText");
    assert.match(total, /筛选合计 · 48 行/);
    assert.match(total.replaceAll(",", ""), /4780/);
    const netTotal = `[...document.querySelectorAll('.mt-total-detail dt')].find(dt => dt.textContent === '采购入库差').nextElementSibling.textContent`;
    await check("w23-stock", true);
    assert.match(await evaluate(strip + ".textContent"), /采购入库差 -456/);
    await evaluate(strip + ".querySelector('button').click()");
    await has("米 · 48 行");
    assert.equal(await evaluate(netTotal), "-456");
    await screen("w23-sums");
    await click("返回物料");
    const gapCell = "document.querySelector('[data-field=采购入库差]')";
    await until("!!" + gapCell, "PO gap");
    assert.equal(await evaluate(gapCell + ".textContent"), "-2");
    assert.equal(await evaluate("document.querySelector('[data-field=需求入库差]').textContent"), "3");
    assert.equal(await evaluate("document.querySelector('[data-field^=实物入库]').textContent"), "84");
    assert.equal(await evaluate("document.querySelector('.mt-sums').scrollWidth === document.querySelector('.mt-sums').clientWidth"), true);
    await evaluate(gapCell + ".click()");
    await has("实物与采购之差");
    await has("PO-501");
    assert.equal(await evaluate("document.querySelector('.ops-page-actions').innerText.includes('导出数据')"), false);
    await has("实物与需求之差");
    await screen("w24-po");
    await click("返回物料详情");
    await until("!!" + gapCell, "return to receipt list");
    await initial(".mt-flat");
    await check("w24-wide");
    await evaluate("document.querySelector('[aria-label=按采购入库差排序]').click()");
    await until("document.querySelector('[data-field=采购入库差]')?.textContent === '4'", "sort by per-PO balance");
    await screen("w25-stock");
    await click("全部列");
    await until("document.querySelectorAll('.mt-wide table').length === 1", "one flat table");
    await check("wide", true);
    await evaluate(grid + ".scrollTo(320, 190)");
    await evaluate(grid + ".querySelectorAll('.mt-item button')[5].click()");
    await has("全部事件");
    await click("返回物料详情");
    await until(`${grid}?.scrollLeft === 320 && ${grid}.scrollTop === 190`, "both scroll positions");
    await finish(48);
    assert.equal(await evaluate("document.querySelectorAll('.mt-wide table').length"), 1);
    assert.equal(await evaluate("document.querySelectorAll('.mt-subtotal').length"), 0);
    assert.equal(await evaluate(grid + ".scrollLeft"), 320);
    const deepTop = await evaluate(grid + ".scrollTop");
    await evaluate(grid + ".querySelectorAll('.mt-item button')[47].click()");
    await has("全部事件");
    await click("返回物料详情");
    await until(`${grid}?.scrollLeft === 320 && ${grid}.scrollTop === ${deepTop}`, "return to later batch");
    await resize(1200, 720);
    await evaluate(grid + ".scrollTo(0, 0)");
    await check("flat", true);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('.mt-controls > *, .wg-track-actions button')).every(e=>e.getBoundingClientRect().right<=innerWidth+1)"));
    await screen("w28-materials-flat");
    await finish(48);
    await screen("materials-flat-end");
    assert.match(await evaluate(strip + ".innerText"), /筛选合计 · 48 行/);
    assert.ok(await evaluate(strip + ".getBoundingClientRect().bottom < innerHeight"));
    await resize(390, 844);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('.mt-controls > *, .wg-track-actions button')).every(e=>e.getBoundingClientRect().left>=0 && e.getBoundingClientRect().right<=innerWidth+1)"));
    await screen("w28-materials-mobile");
    await evaluate(strip + ".querySelector('button').click()");
    await has("米 · 48 行");
    await screen("w23-mobile");
    await click("返回物料");
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.mt-grid tbody tr')).display"), "grid");

    await resize(1366, 768);
    const action = name => `[...document.querySelectorAll('.ops-page-actions button')].find(b => b.textContent.trim() === '${name}')`;
    const button = action("导出数据");
    const download = async (name = "物料详情") => {
      const downloadPath = await mkdtemp(join(temp, "materials-"));
      await command("Browser.setDownloadBehavior", { behavior: "allow", downloadPath });
      await until(`${button}?.disabled === false`, "export ready");
      const { x, y, width, height } = await evaluate(`${button}.getBoundingClientRect().toJSON()`);
      for (const type of ["mousePressed", "mouseReleased"]) {
        await command("Input.dispatchMouseEvent", {
          type, x: x + width / 2, y: y + height / 2, button: "left", clickCount: 1,
        });
      }
      const file = join(downloadPath, name + ".xlsx");
      const bytes = await t.waitFor(() => readFile(file), { timeout: 10000 });
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(bytes);
      assert.equal(book.worksheets.length, 1);
      return book.worksheets[0];
    };
    const search = (text) => evaluate(`(() => {
      const input = document.querySelector('.wg-track-tools input[type=search]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(text)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    const loadedRows = () => evaluate(`[...document.querySelectorAll('.mt-custom tbody tr')].map(tr => {
      const cells = Array.from(tr.cells, td => td.textContent.trim());
      return [...cells.slice(0, 3), parseFloat(cells[3]), Number(cells[4])];
    })`);
    const checkExport = async (firstBatch) => {
      const allRows = await loadedRows();
      assert.equal(allRows.length, 33);
      assert.deepEqual(allRows.slice(0, 25), firstBatch);
      const sheet = await download();
      assert.deepEqual(sheet.getSheetValues().slice(1).map(row => row.slice(1)), [
        ["工厂款号", "品名", "颜色", "需求", "入库数"], ...allRows,
      ]);
      assert.deepEqual(await loadedRows(), allRows, "export keeps every loaded row");
      return sheet.getSheetValues();
    };
    await click("全部列");
    const complete = await download();
    const netColumn = complete.getRow(1).values.indexOf("采购入库差");
    assert.ok(netColumn > 0);
    const balances = complete.getRows(2, 48).map(row => row.getCell(netColumn).value);
    assert.ok(balances.every(Number.isFinite));
    assert.equal(balances.reduce((a, b) => a + b, 0), -456);
    assert.deepEqual(complete.getRow(1).values.slice(7, 10), ["大身颜色", "对应色订单数", "单耗（含损耗）"]);
    const multi = complete.getRows(2, 48).find(row => row.getCell(2).value === "IN-0");
    assert.deepEqual(multi.values.slice(7, 10), ["墨黑\n松绿", "40 件\n60 件", "0.525 米/件\n0.525 米/件"]);
    assert.equal(multi.getCell(9).alignment.wrapText, true);
    const single = complete.getRows(2, 48).find(row => row.getCell(2).value === "IN-2");
    assert.equal(single.getCell(9).value, 0.5);
    assert.match(single.getCell(9).numFmt, /米\/件/);
    await click("常规跟料");
    await until("!!document.querySelector('.mt-custom tbody')", "personal columns");
    await evaluate("document.querySelector('[aria-label=按入库数排序]').click()");
    await initial(".mt-flat");
    assert.equal((await download()).rowCount, 49);
    await search("PO-BATCH");
    await initial(".mt-custom");
    await has("筛选合计 · 33 行");
    const flatFirst = await loadedRows();
    assert.equal(flatFirst.length, 25);
    const firstDownload = await download();
    await finish(33);
    await screen("material-export-sorted-end");
    assert.ok(await evaluate(`(() => {
      const a = ${button}.getBoundingClientRect(), b = document.querySelector('[aria-label=刷新记录]').getBoundingClientRect();
      return a.width > 0 && Math.abs(a.top - b.top) < 2 && a.right <= b.left && b.left - a.right < 24;
    })()`), "export is immediately left of refresh");
    assert.deepEqual(await checkExport(flatFirst), firstDownload.getSheetValues(),
      "export order is independent of scroll depth");
    await click("全部列");
    await search("藏青");
    await has("筛选合计 · 4 行");
    const filtered = await download();
    assert.equal(filtered.rowCount, 5);
    assert.equal(filtered.columnCount, 26);
    assert.deepEqual(filtered.getRow(1).values, complete.getRow(1).values);
    for (let i = 2; i <= 5; i++) {
      assert.match(filtered.getCell("F" + i).value, /藏青/);
      assert.equal(filtered.getCell("J" + i).value, "米");
      assert.equal(typeof filtered.getCell("K" + i).value, "number");
    }
    await search("NO_MATCH");
    await has("没有符合条件的记录");
    assert.equal(await evaluate(`${button}?.disabled`), true);
    await click("出运建议");
    await until("!!document.querySelector('.mt-advice')", "shipping advice");
    assert.equal(await evaluate(`${button}?.disabled`), true);
    await search("PO-BATCH");
    await initial(".mt-advice");
    const adviceRows = () => evaluate(`[...document.querySelectorAll('.mt-advice tbody tr')].map(tr => {
      const cells = Array.from(tr.cells, td => td.textContent.trim());
      const style = tr.cells[0].querySelector("div");
      cells[0] = Array.from(style.childNodes, n => n.textContent.trim()).filter(Boolean).join("\\n");
      return [cells[0], cells[1], Number(cells[2]), Number(cells[3]), parseFloat(cells[4]), ...cells.slice(5)];
    })`);
    const adviceFirst = await adviceRows();
    assert.equal(adviceFirst.length, 25);
    const firstAdvice = await download("出运建议");
    await finish(33);
    await screen("advice-export-end");
    const adviceSecond = await adviceRows();
    assert.equal(adviceSecond.length, 33);
    assert.deepEqual(adviceSecond.slice(0, 25), adviceFirst);
    const secondAdvice = await download("出运建议");
    assert.deepEqual(firstAdvice.getSheetValues(), secondAdvice.getSheetValues());
    assert.deepEqual(secondAdvice.getSheetValues().slice(1).map(row => row.slice(1)), [
      ["款号 / 合同", "品名 / 颜色", "入库数", "已出运", "待办数量", "开工日", "需到厂日", "出运建议", "最迟出运 / 已提日", "预计到柬日期"],
      ...adviceSecond,
    ]);
    for (let i = 2; i <= 34; i++) assert.match(secondAdvice.getCell("E" + i).numFmt, /米/);
    assert.deepEqual(await adviceRows(), adviceSecond, "export keeps the loaded advice rows");

    await visit("/transit");
    await has("1–25 / 48");
    await check("shipments");
    await screen("w28-transit");
    await evaluate(grid + ".scrollTop = 210");
    await click("下一页");
    await has("26–48 / 48");
    await check("shipment page two");
    await resize(390, 844);
    await screen("w28-transit-mobile");
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.wg-scroll tbody tr')).display"), "grid");
    assert.deepEqual(errors, []);
  });
}

test("Next direct ledgers keep scrolling, paging and wrapped controls in the viewport",
  { timeout: 110000 }, (t) => exercise(t));
test("Next direct ledgers keep both scroll axes and the pager reachable at native Chrome 125%",
  { timeout: 110000 }, (t) => exercise(t, 1.25));

test("Long material ledgers load on demand, recover a failed continuation and recycle both wide rows and mobile cards",
  { timeout: 110000 }, async t => {
    const app = await startGroupFixture(t, true);
    populate(app, 200);
    await withDeskBrowser(t, app, async ({ command, evaluate, login, visit, until, has, screen, errors }) => {
      const grid = "document.querySelector('.wg-ledger .wg-scroll')";
      const frames = () => evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
      const resize = (width, height) => command("Emulation.setDeviceMetricsOverride", {
        width, height, deviceScaleFactor: 1, mobile: width === 390,
      });
      const click = async text => {
        const b = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)})`;
        await until("!!" + b, text);
        await evaluate(b + ".click()");
      };
      await login("buyer");
      await resize(1366, 768);
      await visit("/materials");
      await has("筛选合计 · 800 行");
      await until("!!document.querySelector('.mt-flat .mt-next-batch')", "flat list continuation");
      await frames();
      assert.equal(await evaluate(grid + ".querySelectorAll('.mt-item').length"), 25);
      assert.equal(await evaluate("performance.getEntriesByType('resource').filter(r => r.name.includes('/gps/materials?')).length"), 1);
      await screen("large-first");
      // Intercept just one synthetic continuation; repeated bottom events must
      // not launch duplicate requests or blank the first rows during recovery.
      await evaluate(`(() => {
        const original = window.fetch;
        window.batches = [];
        window.fetch = async (url, opts) => {
          if (String(url).includes('/gps/materials?')) {
            const page = Number(new URL(url, location.href).searchParams.get('page'));
            window.batches.push(page);
            if (window.batches.length === 1) return new Response('{}', {status: 503});
          }
          return original(url, opts);
        };
      })()`);
      const down = () => evaluate(`${grid}.scrollTo(${grid}.scrollWidth, ${grid}.scrollHeight)`);
      await down();
      await has("重试");
      assert.equal(await evaluate(grid + ".querySelectorAll('.mt-item').length"), 25);
      await click("重试");
      await until(grid + ".querySelectorAll('.mt-item').length === 50", "preserve and append");
      for (let page = 2; page < 32; page++) {
        await down();
        await until(`window.batches.at(-1) === ${page} && !${grid}.querySelector('.wg-pending')`, "batch " + page);
        await frames();
        assert.ok(await evaluate(grid + ".scrollLeft > 1000"), "stay at the right edge of the wide flat table");
      }
      await down();
      await until(`!${grid}.querySelector('.mt-next-batch') && ${grid}.innerText.includes('颜色199')`, "final material");
      assert.deepEqual(await evaluate("window.batches"), [1, ...Array.from({length:31}, (_, i) => i + 1)]);
      assert.ok(await evaluate(grid + ".querySelectorAll('.mt-item').length <= 75"), "bound offscreen DOM");
      await evaluate(grid + ".scrollLeft = 160");
      await frames();
      const top = await evaluate(grid + ".scrollTop");
      await evaluate(`[...${grid}.querySelectorAll('.mt-item button')].at(-1).click()`);
      await has("全部事件");
      await click("返回物料详情");
      await until(`${grid}?.scrollTop === ${top} && ${grid}.scrollLeft === 160 && ${grid}.innerText.includes('颜色199')`, "restore last window");
      await evaluate(grid + ".scrollTo(0,0)");
      await until(`${grid}.innerText.includes("711 颜色0")`, "restore first window");
      await click("出运建议");
      await until("document.querySelectorAll('.mt-advice tbody tr').length === 25", "advice first rows");
      await click("物料详情");
      await until("document.querySelectorAll('.mt-flat .mt-item').length === 25", "flat first rows");
      // An intervening publication must not splice rows from different snapshots.
      app.edition.gps = { ...app.edition.gps, capturedAt: new Date().toISOString() };
      await down();
      await has("物料或订单组已变化");
      await click("重试");
      await until(`${grid}?.scrollTop === 0 && !${grid}.querySelector('.wg-pending')`, "restart on fresh snapshot");
      await resize(390, 844);
      await click("出运建议");
      await until("document.querySelectorAll('.mt-advice tbody tr').length === 25", "mobile first rows");
      for (let i = 1; i < 4; i++) {
        await evaluate(`${grid}.querySelector('.mt-next-batch').scrollIntoView({block:'end'})`);
        await until(`window.batches.at(-1) === ${i} && !!${grid}.querySelector('.mt-next-batch')`, "mobile batch " + i);
        await frames();
      }
      assert.equal(await evaluate("!!document.querySelector('.wg-ledger .wg-pages, .mt-wide-switch, .mt-layout')"), false);
      await screen("advice-mobile-continuous");
      assert.ok(await evaluate(grid + ".querySelectorAll('tbody tr:not([aria-hidden])').length < 100"));
      assert.deepEqual(errors, []);
    });
  });
