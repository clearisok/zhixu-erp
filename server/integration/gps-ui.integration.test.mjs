import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import test from "node:test";
import Excel from "exceljs";
import { columns } from "../../features/next-desk/model.ts";
import { syntheticEdition } from "./gps-fixture.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";

test(
  "built Next workspace: scoped GPS views, filtered export, manual work and access loss at 1440/390",
  { timeout: 150000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const origin = await f.serve("enabled", await syntheticEdition(f.pool));
    const before = await f.request("buyer", "cargo", undefined, 200, origin);
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        command,
        evaluate,
        until,
        login,
        has,
        visit,
        errors,
        screen,
        temp,
      }) => {
        const click = async (text, selector = "button") => {
          const query =
            "[...document.querySelectorAll(" +
            JSON.stringify(selector) +
            ")].find(b=>b.offsetWidth && b.textContent.includes(" +
            JSON.stringify(text) +
            "))";
          await until("!!" + query, "button " + text);
          await evaluate(query + ".click()");
        };
        const text = () => evaluate("document.body.innerText");
        const input = (css, value) =>
          evaluate(
            "(()=>{const el=document.querySelector(" +
              JSON.stringify(css) +
              ");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el," +
              JSON.stringify(value) +
              ");el.dispatchEvent(new Event('input',{bubbles:true}))})()",
          );
        const close = async () => {
          await evaluate(
            "document.querySelector('[role=dialog] header button').click()",
          );
          await until(
            "!document.querySelector('[role=dialog]')",
            "closed drawer",
          );
        };
        const select = async (selector, value) =>
          evaluate(
            "(()=>{const el=document.querySelector(" +
              JSON.stringify(selector) +
              ");el.value=" +
              JSON.stringify(value) +
              ";el.dispatchEvent(new Event('change',{bubbles:true}))})()",
          );
        const path = "/workbench?focus=" + f.primary;
        const table = ".wg-scroll tbody";
        for (const width of [1440, 390]) {
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: width === 390 ? 844 : 1000,
            deviceScaleFactor: 1,
            mobile: width === 390,
          });
          await login("buyer");
          await visit(path);
          await has("单位待核");
          assert.doesNotMatch(await text(), /排单备料|示范厂/);
          await screen("gps-contract-" + width);
          assert.ok(
            await evaluate(
              "[...document.querySelectorAll('.wg-stamp>span')].every(el=>el.getBoundingClientRect().right<=innerWidth)",
            ),
          );
          await click("拉链", table + " button");
          await has("出运分配");
          await has("INV-1");
          await screen("gps-item-" + width);
          await click("INV-1", "[role=dialog] button");
          await has("到厂记录");
          await until(
            "!!document.querySelector('table[aria-label=出运分配]')",
            "allocation",
          );
          assert.doesNotMatch(await text(), /INV-2/);
          await close();
          await click("出运", ".wf-tabs button");
          await has("在途");
          await click("手工台账", ".wg-source button");
          await until("!document.querySelector('.wg-panel')", "journal switch");
          await click("Cargo-GPS", ".wg-source button");
          await has("拉链");
          await visit(path + "&space=buy");
          await has("物料对账");
          await has("单位待核");
          const framesWithWrongRows = await evaluate(
            "(" +
              exerciseContractSwitches.toString() +
              ")(" +
              JSON.stringify(f.primary) +
              "," +
              JSON.stringify(f.secondary) +
              ")",
          );
          assert.equal(
            framesWithWrongRows,
            0,
            "new heading with previous rows",
          );
          assert.doesNotMatch(
            await evaluate("document.querySelector('.wg-panel').innerText"),
            /拉链|待复核/,
          );
          await visit("/materials");
          await has("共 3 行");
          await select("[aria-label=筛选来源物料]", "missing-unit");
          await has("共 1 行");
          await screen("gps-filter-" + width);
          await visit("/transit");
          await has("部分到厂");
          await screen("gps-shipments-" + width);
          await click("INV-1", table + " button");
          await has("历史已记，日期未录");
          await has("DEMO-222");
          await screen("gps-split-" + width);
          await close();
          if (width === 1440) {
            await select("[aria-label=筛选来源批次]", "部分到厂");
            await has("共 1 批");
            await command("Page.setDownloadBehavior", {
              behavior: "allow",
              downloadPath: temp,
            });
            await click("导出筛选结果");
            let filename;
            for (let i = 0; i < 80 && !filename; i++) {
              await pause(100);
              filename = (await readdir(temp)).find((n) => n.endsWith(".xlsx"));
            }
            assert.ok(filename, "export");
            const xlsx = new Excel.Workbook();
            await xlsx.xlsx.readFile(join(temp, filename));
            const ws = xlsx.worksheets[0];
            assert.equal(ws.rowCount, 2);
            assert.deepEqual(ws.getRow(1).values.slice(1), columns);
            assert.deepEqual(ws.getRow(2).values.slice(1), [
              "INV-1 / INV-2",
              "2026-06-03",
              "海运",
              2,
              0,
              1,
              "2026-06-09",
              "",
              "部分到厂",
              "1 行历史到厂未录日期",
            ]);
          }
          await login("planner");
          await visit("/workbench?space=make");
          await has("示范厂");
          await click("备料偏紧", table + " button");
          await has("预计晚于备料截止日");
          await screen("gps-plan-" + width);
          await close();
          if (width === 1440) {
            await visit("/workbench");
            await has("Cargo-GPS");
            await input("[aria-label=筛选当前列表]", "INV-2");
            await until(
              "document.querySelectorAll('.wf-list button').length===1 && document.querySelector('.wf-list')?.innerText.includes('DEMO-222')",
              "all material matches select the correct order",
            );
            await click("全局搜索");
            await until(
              "!!document.querySelector('[aria-label=搜索全部业务]')",
              "global search",
            );
            const search = (q) => input("[aria-label=搜索全部业务]", q);
            await search("DEMO-222");
            await until(
              "document.querySelector('#wf-results')?.innerText.includes('卡其布')",
              "contract",
            );
            await search("拉链");
            await until(
              "document.querySelector('#wf-results')?.innerText.includes('DEMO-670')",
              "material",
            );
            await search("INV-");
            await until(
              "document.querySelectorAll('#wf-results [role=option]').length===3",
              "distinct invoices",
            );
            await screen("search-documents");
            await search("INV-2");
            await until(
              "document.querySelector('#wf-hit-0 b')?.innerText==='发票 INV-2 · DEMO-222'",
              "single invoice",
            );
            await command("Input.dispatchKeyEvent", {
              type: "keyDown",
              key: "Enter",
              code: "Enter",
              windowsVirtualKeyCode: 13,
              text: "\r",
            });
            const target =
              "document.querySelector('.wg-allocation[aria-current=true] button')";
            await until(
              target +
                "?.innerText.includes('INV-2') && document.activeElement===" +
                target,
              "keyboard to allocation",
            );
            assert.doesNotMatch(await evaluate("location.search"), /INV/);
            assert.ok(
              await evaluate(`(() => {
                const box = document.querySelector('.wg-allocation[aria-current=true]');
                const previous = box.previousElementSibling.getBoundingClientRect();
                return box.getBoundingClientRect().top - previous.bottom >= 8;
              })()`),
              "allocation marker clears the history notice",
            );
            await screen("search-allocation");
            await click("INV-2", ".wg-allocation button");
            await click("返回上一级");
            await until(
              target + "?.innerText.includes('INV-2')",
              "back to matched allocation",
            );
            await close();
            await until(
              "!location.search.includes('gpsAllocation')",
              "clear allocation",
            );
            await click("全局搜索");
            await until(
              "!!document.querySelector('[aria-label=搜索全部业务]')",
              "reopen",
            );
            await search("INV-1");
            await click("拉链", "[role=option]");
            await has("出运分配");
            assert.match(
              await evaluate(
                "document.querySelector('[role=dialog]').innerText",
              ),
              /DEMO-670/,
            );
            await close();
            await until(
              "!new URLSearchParams(location.search).has('gpsItem')",
              "clear search highlight",
            );
          }
          await login("finance");
          await visit("/materials");
          await has("无权查看物料跟进");
          assert.doesNotMatch(await text(), /Cargo-GPS|示范厂|INV-1/);
          assert.ok(
            !(await evaluate(
              "performance.getEntriesByType('resource').some(r=>r.name.includes('/cargo/gps'))",
            )),
          );
        }
        await login("follow");
        await command("Network.setBlockedURLs", {
          urls: ["*/cargo/gps/materials*"],
        });
        await visit(path);
        await has("Cargo-GPS 读取失败");
        await command("Network.setBlockedURLs", { urls: [] });
        await click("重试", ".wg-pending button");
        await until(
          "document.querySelector('.wg-scroll tbody')?.innerText.includes('拉链')",
          "retry loaded rows",
        );
        await click("", "[aria-label=全局搜索]");
        await until(
          "!!document.querySelector('[aria-label=搜索全部业务]')",
          "mobile search",
        );
        await input("[aria-label=搜索全部业务]", "INV-2");
        await until(
          "document.querySelector('#wf-hit-0 b')?.innerText==='发票 INV-2 · DEMO-222'",
          "mobile invoice",
        );
        await screen("search-mobile");
        await f.pool.query(
          "DELETE FROM app_role_permissions WHERE role_id='drill-follow' AND permission_key='style_progress.read'",
        );
        await evaluate("window.dispatchEvent(new Event('focus'))");
        await has("登录或权限已变更");
        assert.equal(
          await evaluate(
            "document.querySelectorAll('#wf-results [role=option]').length",
          ),
          0,
        );
        await close();
        await click("拉链", table + " button");
        await has("登录或权限已变更");
        assert.ok(
          !(await evaluate("document.querySelector('.wg-panel')!==null")),
        );
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual(
      await f.request("buyer", "cargo", undefined, 200, origin),
      before,
    );
  },
);

// Runs in the isolated test browser. Gate a real response without a timer,
// then let it finish after navigation in the opposite direction.
async function exerciseContractSwitches(primary, secondary) {
  const field = () => document.querySelector('[aria-label="工作区订单范围"]');
  const heading = () =>
    document.querySelector(".v5-context")?.textContent || "";
  const rows = () =>
    [...document.querySelectorAll(".wg-panel tbody tr")].map(
      (tr) => tr.textContent,
    );
  const expected = (id) => (id === primary ? "DEMO-670" : "DEMO-222");
  const matches = (id, lines) =>
    id === primary
      ? lines.length === 2 &&
        lines.some((l) => l.includes("拉链")) &&
        lines.some((l) => l.includes("单位待核"))
      : lines.length === 1 &&
        lines[0].includes("卡其布") &&
        !/拉链|待复核|单位待核/.test(lines[0]);
  const frame = () =>
    new Promise((resolve) =>
      requestAnimationFrame(() => {
        const id = heading().includes(expected(primary))
          ? primary
          : heading().includes(expected(secondary))
            ? secondary
            : null;
        const lines = rows();
        if (lines.length && (!id || !matches(id, lines))) mixed++;
        resolve();
      }),
    );
  let mixed = 0;
  const waitFor = async (predicate, label) => {
    const start = performance.now();
    do {
      await frame();
      if (performance.now() - start > 8000) throw Error("Timeout: " + label);
    } while (!predicate());
  };
  const ready = (id) =>
    field()?.value === id &&
    new URLSearchParams(location.search).get("focus") === id &&
    heading().includes(expected(id)) &&
    matches(id, rows());
  const select = (id) => {
    const input = field();
    input.value = id;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  await waitFor(() => ready(primary), "initial contract");
  // Positive control for the guard: old rows must fail under the other heading.
  if (matches(secondary, rows())) throw Error("stale control accepted");
  const original = window.fetch;
  let held = false,
    release,
    delivered = false,
    wrongContract = false;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  window.fetch = async (...args) => {
    if (wrongContract) {
      const next = new URL(args[0], location.origin);
      if (
        next.pathname.endsWith("/cargo/gps/materials") &&
        next.searchParams.get("orderId") === secondary
      ) {
        wrongContract = false;
        next.searchParams.set("orderId", primary);
        return original(next, args[1]);
      }
    }
    const response = await original(...args);
    const url = new URL(response.url);
    if (
      !held &&
      url.pathname.endsWith("/cargo/gps/materials") &&
      url.searchParams.get("orderId") === secondary
    ) {
      held = true;
      await gate;
      delivered = true;
    }
    return response;
  };
  try {
    select(secondary);
    await waitFor(
      () =>
        held &&
        heading().includes("DEMO-222") &&
        document.querySelector(".wg-panel [role=status]"),
      "pending second contract",
    );
    select(primary);
    await waitFor(() => ready(primary), "return while old response pending");
    release();
    await waitFor(() => delivered && ready(primary), "late response ignored");
    // Even a completed response for the wrong contract must be rejected.
    wrongContract = true;
    select(secondary);
    await waitFor(
      () =>
        document
          .querySelector(".wg-panel [role=alert]")
          ?.textContent.includes("返回物料与当前合同不一致") &&
        rows().length === 0,
      "stale payload rejected",
    );
    document.querySelector(".wg-panel [role=alert] button").click();
    await waitFor(() => ready(secondary), "retry current contract");
    select(primary);
    await waitFor(() => ready(primary), "start repeated switches");
    for (let round = 0; round < 20; round++) {
      for (const target of [secondary, primary]) {
        select(target);
        await waitFor(() => ready(target), expected(target));
      }
    }
    select(secondary);
    await waitFor(() => ready(secondary), "final target");
    return mixed;
  } finally {
    release();
    window.fetch = original;
  }
}
