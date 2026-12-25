import assert from "node:assert/strict";
import test from "node:test";
import { syntheticEdition } from "./gps-fixture.mjs";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test(
  "switching transit ledgers loads the full order picker in two rounds without quotes",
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
