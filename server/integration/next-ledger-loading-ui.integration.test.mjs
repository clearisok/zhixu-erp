import assert from "node:assert/strict";
import test from "node:test";
import { syntheticEdition } from "./gps-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test(
  "non-direct transit still switches ledgers and loads the full order picker in two rounds without quotes",
  { timeout: 60000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    // Exercise the real compact order API without changing the GPS fixture's
    // source contracts. Additional manual orders use the normal SO sequence.
    const { rows } = await f.pool.query(`
      INSERT INTO sales_orders(creation_source)
      SELECT 'manual' FROM generate_series(1, 716 - (SELECT count(*) FROM sales_orders))
      RETURNING id, order_no`);
    const last = rows
      .sort((a, b) => a.order_no.localeCompare(b.order_no))
      .at(-1);
    await f.pool.query(
      "INSERT INTO app_role_permissions VALUES ('drill-buyer', 'quote.view')",
    );
    const origin = await f.serve("enabled", await syntheticEdition(f.pool));
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({
        login,
        visit,
        has,
        evaluate,
        until,
        screen,
        errors,
        command,
      }) => {
        await command("Emulation.setDeviceMetricsOverride", {
          width: 1140,
          height: 945,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await login("buyer");
        await visit("/transit");
        await has("INV-1");
        const listReads = () =>
          evaluate(`performance.getEntriesByType("resource")
      .map(r => new URL(r.name)).filter(u => /^\\/api\\/v1\\/(sales-orders|quotes)$/.test(u.pathname))
      .map(u => u.pathname.split("/").pop() + "?" + u.searchParams)`);
        const source = await listReads();
        const latency = process.env.WEAVEOPS_DRILL_TIMING === "1" ? 750 : 0;
        if (latency)
          await command("Network.emulateNetworkConditions", {
            offline: false,
            latency,
            downloadThroughput: -1,
            uploadThroughput: -1,
          });
        await evaluate(`performance.clearResourceTimings();
      [...document.querySelectorAll(".wg-source button")].find(b => b.textContent === "手工台账").click()`);
        const start = performance.now();
        await has("NB-260");
        const elapsed = Math.round(performance.now() - start);
        const manual = await listReads();
        t.diagnostic(JSON.stringify({ latency, elapsed, source, manual }));
        await screen("transit-manual");
        await evaluate(
          `[...document.querySelectorAll("button")].find(b => b.textContent.includes("新建出运批次")).click()`,
        );
        await until(
          `[...document.querySelectorAll('[role=dialog] select option')].some(o=>o.value===${JSON.stringify(last.id)})`,
          "last order",
        );
        assert.deepEqual(errors, []);
        const expected = [0, 200, 400, 600].map(
          (offset) => "sales-orders?limit=200&offset=" + offset,
        );
        assert.deepEqual(source.sort(), expected);
        assert.deepEqual(manual.sort(), expected);
      },
    );
  },
);

test(
  "direct transit keeps manual bookmarks in logistics, scoped navigation in Ainuoke and material journals intact",
  { timeout: 90000 },
  async (t) => {
    const f = await startFulfillment(t, { withUi: true });
    const edition = await syntheticEdition(f.pool);
    edition.gps.direct = true;
    const origin = await f.serve("enabled", edition);
    const journal = () => f.request("buyer", "cargo", undefined, 200, origin);
    const before = await journal();
    await withDeskBrowser(
      t,
      { ...f, origin },
      async ({ login, visit, command, evaluate, has, until, screen, errors }) => {
        const route = () => evaluate("location.pathname + location.search");
        const ship = "/workbench?space=ship&focus=" + f.primary + "&source=manual";
        const scoped = "/transit?order=" + f.primary;
        const manualTab = "document.querySelector('[aria-label=记录来源] [aria-pressed=true]')?.textContent";
        const checkTransit = async () => {
          await has("艾诺科同步");
          assert.match(
            await evaluate("document.querySelector('[aria-label=刷新记录]').parentElement.innerText"),
            /艾诺科同步 · \d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
          );
          assert.equal(await evaluate("document.querySelector('.wn > .wn-heading, .wn > .wg-source')"), null);
          assert.equal(await evaluate(manualTab), undefined);
          assert.doesNotMatch(
            await evaluate("document.body.innerText"),
            /Junto 副本|快照日判断|手工台账|新建出运批次|核对 Cargo-GPS|NB-260/,
          );
        };
        const click = async (selector, label) => {
          const target = `[...document.querySelectorAll('${selector}')].find(b=>b.getClientRects().length && b.textContent.includes('${label}'))`;
          await until("!!" + target, label);
          await evaluate(target + ".click()");
        };
        await login("buyer");
        for (const width of [1440, 390]) {
          const mobile = width === 390;
          await command("Emulation.setDeviceMetricsOverride", {
            width,
            height: mobile ? 844 : 1000,
            deviceScaleFactor: 1,
            mobile,
          });
          await visit(scoped + "&source=manual&batch=old&line=old&q=old&filter=late");
          await has("发运与到厂");
          await has("NB-26080");
          assert.equal(await route(), ship);
          assert.equal(await evaluate(manualTab), "手工台账");
          await has("新建出运");
          assert.doesNotMatch(await evaluate("document.body.innerText"), /批次明细与核对|NB-26081/);
          await screen("legacy-logistics-" + width);
          if (mobile) await evaluate("document.querySelector('[aria-label=打开主导航]').click()");
          await click(mobile ? ".ops-touch-navigation button" : ".ops-sidebar button", "出运批次");
          await has("INV-1");
          await has("同步延迟，显示上次结果");
          await checkTransit();
          assert.equal(await route(), scoped);
          assert.doesNotMatch(await evaluate("document.querySelector('.wg-panel').innerText"), /INV-2/);
          await screen("direct-scoped-" + width);
        }

        await visit("/transit?batch=old");
        await has("发运与到厂");
        assert.equal(await route(), "/workbench?space=ship&source=manual");
        await visit(scoped + "&filter=late&q=old");
        await has("发运与到厂");
        assert.equal(await route(), ship);
        await visit("/transit?line=old&order=00000000-0000-4000-8000-000000000000");
        await has("该订单不存在或不可见");
        assert.doesNotMatch(await evaluate("document.body.innerText"), /发运与到厂|NB-260/);
        await visit("/workbench?focus=" + f.primary + "&source=manual&batch=old");
        await click(".wf-footer button", "出运台账");
        await has("发运与到厂");
        assert.equal(await route(), ship);

        await visit("/materials?source=manual&order=" + f.primary);
        await has("手工台账");
        assert.equal(await evaluate(manualTab), "手工台账");
        await evaluate("document.querySelector('[aria-label=打开主导航]').click()");
        await click(".ops-touch-navigation button", "出运批次");
        await has("INV-1");
        await checkTransit();
        assert.equal(await route(), scoped);
        // Fail the next overview only. Retrying must stay on the same contract.
        await command("Network.setBlockedURLs", { urls: ["*/api/v1/cargo/gps"] });
        await evaluate("document.querySelector('[aria-label=刷新记录]').click()");
        await has("艾诺科读取失败");
        await checkTransit();
        await command("Network.setBlockedURLs", { urls: [] });
        await click(".wg-pending button", "重试");
        await has("INV-1");
        assert.equal(await route(), scoped);
        await login("follow");
        await visit(scoped + "&source=manual");
        await has("发运与到厂");
        assert.equal(await route(), ship);
        assert.doesNotMatch(await evaluate("document.body.innerText"), /新建出运/);
        await visit("/transit?source=gps&batch=old&q=old");
        await has("INV-1");
        await checkTransit();
        await visit("/transit?order=00000000-0000-4000-8000-000000000000");
        await has("该合同未匹配到来源记录");
        await checkTransit();
        assert.doesNotMatch(await evaluate("document.body.innerText"), /INV-1/);
        const snapshot = edition.gps;
        edition.gps = { ...snapshot, orders: [] };
        await visit("/transit");
        await has("共 0 批");
        await checkTransit();
        edition.gps = snapshot;
        await login("finance");
        await visit(scoped + "&source=manual");
        await has("无权查看物料跟进");
        assert.doesNotMatch(await evaluate("document.body.innerText"), /发运与到厂|NB-260|INV-1/);
        assert.deepEqual(errors, []);
      },
    );
    assert.deepEqual(await journal(), before);
  },
);
