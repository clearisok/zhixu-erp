import {
  listSalesOrders,
  getSalesOrderById,
} from "../sales-orders/repository.js";
import { ownedContracts } from "../cargo/contract-scope.js";
import { readPlanOrderSummaries } from "../production-scheduling/read-model.js";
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
      reliableWorkerFixture(
        "catalog-discovery",
        "if report==6086103: mutate_rows(payload,lambda rows:rows[0].update(InsideOrderNo='SYN-REVISED'))",
        [],
        4,
      ),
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
    const original = process.env;
    const client = await pool.connect();
    try {
      const query = () =>
        listSalesOrders(pool, { search: "SYN-REVISED", limit: 50, offset: 0 });
      process.env = {
        ...original,
        WEAVEOPS_NEXT_DIRECT: "1",
        WEAVEOPS_NEXT_MATERIAL_SYNC: "0",
      };
      assert.equal((await query()).total, 0);
      process.env.WEAVEOPS_NEXT_MATERIAL_SYNC = "1";
      const result = await query();
      assert.equal(result.total, 1);
      const order = result.items[0];
      assert.equal(order.salesContractNo, "SYN-SALES-1");
      assert.equal(order.insideOrderNo, "SYN-REVISED");
      const detail = () => getSalesOrderById(pool, order.id);
      assert.equal((await detail())?.insideOrderNo, "SYN-REVISED");
      assert.equal(
        (await ownedContracts(client)).find((c) => c.id === order.id)
          ?.factoryStyle,
        "SYN-REVISED",
      );
      assert.equal(
        (await readPlanOrderSummaries(client, [order.id]))[order.id]
          .factoryStyleNo,
        "SYN-REVISED",
      );
      assert.deepEqual(
        (
          await pool.query(
            "select l.inside_order_no as link,m.inside_order_no as mirror from sales_order_source_links l join ainuoke_sales_order_contract_mirrors m using(sales_order_id) where l.sales_order_id=$1",
            [order.id],
          )
        ).rows,
        [{ link: "SYN-IN-1", mirror: "SYN-IN-1" }],
      );
      await client.query("BEGIN");
      try {
        await client.query(
          "INSERT INTO ainuoke_source_profiles(source_key,account_fingerprint) VALUES ('unexpected',repeat('0',64))",
        );
        assert.equal(
          (await getSalesOrderById(client, order.id))?.insideOrderNo,
          "SYN-IN-1",
        );
      } finally {
        await client.query("ROLLBACK");
      }
      for (const update of [
        "visible=false",
        "inside_order_no=''",
        "observed_run_id=(select id from ainuoke_catalog_runs where id<>ainuoke_catalog_entries.observed_run_id limit 1)",
      ]) {
        await client.query("BEGIN");
        try {
          await client.query(
            "UPDATE ainuoke_catalog_entries SET " +
              update +
              " WHERE source_id='1'",
          );
          assert.equal(
            (await getSalesOrderById(client, order.id))?.insideOrderNo,
            "SYN-IN-1",
          );
        } finally {
          await client.query("ROLLBACK");
        }
      }
    } finally {
      process.env = original;
      client.release();
    }
  } finally {
    await close();
  }
});
