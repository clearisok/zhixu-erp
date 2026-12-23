import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { startCatalogFixture } from "./ainuoke-catalog-fixture.js";
import {
  reliableWorkerFixture,
  selectedConfig,
} from "./selected-source-fixture.js";
import { validateCatalogDiagnostic } from "../ainuoke-source/sync-diagnostics.js";
import { accountFingerprint } from "../ainuoke-source/collector.js";
import { publishNextCatalog } from "../ainuoke-source/catalog.js";

test("Next directory adopts new contracts exactly once and leaves the legacy queue alone", async () => {
  const { pool, sourceKey, close } = await startCatalogFixture();
  try {
    const counts = async () =>
      (
        await pool.query(
          "select (select count(*) from sales_orders)::int as orders,(select count(*) from ainuoke_sync_jobs)::int as jobs",
        )
      ).rows[0];
    const before = await counts();
    const { capture } = await validateCatalogDiagnostic(
      reliableWorkerFixture("catalog-discovery", "", [], 4),
      selectedConfig,
      { mode: "catalog-discovery", contracts: [] },
      Date.now(),
    );
    assert.equal(capture.mode, "catalog-discovery");
    const fingerprint = accountFingerprint(selectedConfig);
    const requestId = randomUUID();
    const publish = (id: string, account = fingerprint) =>
      publishNextCatalog(pool, sourceKey, account, id, capture.bundle);
    await assert.rejects(publish(requestId, "0".repeat(64)));
    assert.deepEqual(await counts(), before);
    const first = await publish(requestId);
    assert.equal(first.contracts, 4);
    assert.equal(first.createdOrders, 4 - before.orders);
    assert.equal((await publish(requestId)).replayed, true);
    await assert.rejects(publish(randomUUID()), /next_catalog_stale/);
    assert.deepEqual(await counts(), { orders: 4, jobs: before.jobs });
  } finally {
    await close();
  }
});
