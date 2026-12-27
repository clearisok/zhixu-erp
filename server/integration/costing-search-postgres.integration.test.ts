import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { publishNextCatalog } from "../ainuoke-source/catalog.js";
import { accountFingerprint } from "../ainuoke-source/collector.js";
import { validateCatalogDiagnostic } from "../ainuoke-source/sync-diagnostics.js";
import { publishedCostDirectory, searchCosts } from "../cost/search.js";
import { startCatalogFixture } from "./ainuoke-catalog-fixture.js";
import { reliableWorkerFixture, selectedConfig } from "./selected-source-fixture.js";

test("costing • Next search follows only visible rows in the active source's published catalog", async t => {
  const { pool, sourceKey, close } = await startCatalogFixture();
  t.after(close);
  const account = accountFingerprint(selectedConfig);
  const directory = publishedCostDirectory(pool, sourceKey, account);
  const find = async (q: string) => searchCosts(q, await directory(), []);
  // The legacy fixture refreshes individual contracts, so first publish
  // the complete Next catalog through the actual production code.
  const { capture } = await validateCatalogDiagnostic(
    reliableWorkerFixture(
      "catalog-discovery",
      "if report==6086103: mutate_rows(payload,lambda rows:rows[0].update(InsideOrderNo='SYN-REVISED',Num=110))",
      [],
      4,
    ),
    selectedConfig,
    { mode: "catalog-discovery", contracts: [] },
    Date.now(),
  );
  assert.equal(capture.mode, "catalog-discovery");
  await publishNextCatalog(pool, sourceKey, account, randomUUID(), capture.bundle);
  assert.deepEqual(await publishedCostDirectory(pool, "another-source")(), []);
  assert.deepEqual(await publishedCostDirectory(pool, sourceKey, "0".repeat(64))(), []);
  assert.deepEqual(await find("syn-in-1"), []);
  assert.deepEqual(await find("revised"), [
    { style: "SYN-STYLE-1", factory: "SYN-REVISED", factories: 1, quantity: 110 },
  ]);
  assert.equal((await publishedCostDirectory(pool, sourceKey)()).length, 4);
  await pool.query(`UPDATE ainuoke_catalog_entries e SET observed_run_id=(
    SELECT r.id FROM ainuoke_catalog_runs r WHERE r.source_key=e.source_key
      AND r.id<>e.observed_run_id LIMIT 1)
    WHERE e.source_key=$1 AND e.source_id='1'`, [sourceKey]);
  assert.deepEqual(await find("revised"), []);
  await pool.query("UPDATE ainuoke_catalog_entries SET visible=false WHERE source_key=$1 AND source_id='2'", [sourceKey]);
  assert.equal((await directory()).length, 2);
  await pool.query("INSERT INTO ainuoke_source_profiles(source_key,account_fingerprint) VALUES ('other',repeat('0',64))");
  assert.deepEqual(await directory(), []);
  await pool.query("UPDATE ainuoke_source_profiles SET enabled=false WHERE source_key='other'");
  assert.equal((await directory()).length, 2);
  await pool.query("UPDATE ainuoke_source_profiles SET enabled=false WHERE source_key=$1", [sourceKey]);
  assert.deepEqual(await directory(), []);
});
