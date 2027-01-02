import type { OrderBatch } from "../ainuoke-source/next-order-batch.js";
import type { AdditionBundle } from "../ainuoke-source/additions.js";
import { readClosingMonthStateInTransaction } from "../closing/month-plan-service.js";
import { boundOrders } from "../ainuoke-source/service.js";
import { readDeliveryPlanSet } from "../sales-orders/delivery-plan-repository.js";
import { updateDeliveryPlans } from "../sales-orders/delivery-plan-service.js";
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
import { captureCatalogOnce } from "../ainuoke-source/catalog-capture.js";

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

test("Next cancels only the missing order once, advances peers and never reopens it on return", async () => {
  const { pool, sourceKey, actor, close } = await startCatalogFixture();
  try {
    const missing = `if report == 6086103:
        mutate_rows(payload, lambda rows: rows.pop(0))
        mutate_rows(payload, lambda rows: rows[0].update(Num=121))
        payload['dataCount']=3`;
    const discover = (mutation: string) =>
      reliableWorkerFixture("catalog-discovery", mutation, [], 4);
    const publish = async (mutation = "") => {
      const { capture } = await validateCatalogDiagnostic(
        discover(mutation),
        selectedConfig,
        { mode: "catalog-discovery", contracts: [] },
        Date.now(),
      );
      assert.equal(capture.mode, "catalog-discovery");
      return publishNextCatalog(
        pool,
        sourceKey,
        accountFingerprint(selectedConfig),
        randomUUID(),
        capture.bundle,
      );
    };
    const first = async () =>
      (
        await pool.query(
          `SELECT e.visible,e.observed_run_id,e.source_lifecycle_state,
                  e.source_deleted_at,e.lifecycle_version,e.brand_name,l.sales_order_id
           FROM ainuoke_catalog_entries e JOIN sales_order_source_links l
             ON l.external_id=e.source_id AND l.sales_contract_no=e.sales_contract_no
           WHERE e.source_key=$1 AND e.source_id='1'`,
          [sourceKey],
        )
      ).rows[0];
    const events = async () =>
      (
        await pool.query(
          "SELECT event_type FROM ainuoke_contract_lifecycle_events ORDER BY version",
        )
      ).rows.map((r) => r.event_type);
    let original = await first();
    assert.equal(original.visible, true);
    const cancelled = async () => (await pool.query(
      `SELECT o.lifecycle_state, o.version,
       (SELECT count(*)::int FROM operation_logs WHERE entity_id=o.id::text AND entity_type='SalesOrder'
        AND metadata->>'code'='next_sales_contract_cancelled') AS receipts
       FROM sales_orders o WHERE o.id=$1`,[original.sales_order_id])).rows[0];
    const before = await cancelled();
    // A single planned assignment with a matching immutable version. Exercise
    // PostgreSQL's deferred production constraints, not a mock repository.
    const schedule = await pool.query(`WITH factory AS (
      INSERT INTO production_outsource_factories(name,short_name,enabled,remark,contact_person,phone,created_by,updated_by)
      VALUES ('synthetic factory','synthetic',true,'','','',$2,$2) RETURNING id
    ), resource AS (
      INSERT INTO production_schedule_resource_snapshots(hash,facts) VALUES (repeat('a',64),'{}') RETURNING hash
    ), added AS (
      INSERT INTO production_schedule_assignments (sales_order_id,execution_type,outsource_factory_id,planned_quantity,
       duration_mode,daily_output_snapshot,required_workdays,date_mode,planned_start_date,planned_end_date,resource_snapshot_hash,created_by,updated_by)
      SELECT $1,'outsource',factory.id,10,'workdays',10,1,'manual_fixed',current_date,current_date,resource.hash,$2,$2
      FROM factory,resource RETURNING *
    ) INSERT INTO production_schedule_plan_versions(assignment_id,sales_order_id,version,snapshot,actor_id,request_id,operation_id,reason)
      SELECT id,sales_order_id,version,production_plan_row_snapshot(added),created_by,gen_random_uuid(),'synthetic','' FROM added
      RETURNING assignment_id`, [original.sales_order_id, actor.internalUserId]);
    // Do not infer a cancellation from an abnormal loss, even across retries.
    const bulk = `if report == 6086103:
        mutate_rows(payload, lambda rows: rows.__delitem__(slice(0,2)))
        payload['dataCount']=2`;
    await publish(bulk);
    await publish(bulk);
    assert.deepEqual(await cancelled(), before);
    await publish();
    assert.deepEqual(await cancelled(), before);
    original = await first();
    const expected = { lifecycle_state: 'cancelled', version: before.version+1, receipts: 1 };
    // A new contract can mask a missing one in the total. The existing order
    // and its last observation survive even when the same gap repeats.
    for (let round = 0; round < 2; round++) {
      const result = await publish(missing);
      assert.equal(result.contracts, 3);
      assert.deepEqual(await first(), { ...original, visible: false });
      assert.deepEqual(await cancelled(), expected);
      const order = await getSalesOrderById(pool, original.sales_order_id);
      assert.equal(order?.cancellation?.cause, "missing");
      assert(Number.isFinite(Date.parse(order.cancellation.at)));
      assert.deepEqual(order.alerts, []);
      const plans = await readDeliveryPlanSet(pool, order.id);
      await assert.rejects(updateDeliveryPlans(pool, actor, order.id, {
        expectedVersion: plans.version,
        upserts: [{id:null, deliveryDate:"2027-03-01", quantity:"1"}],
        voidIds: [],
      }), { code: "sales_order_cancelled" });
      assert.deepEqual(await readDeliveryPlanSet(pool, order.id), plans);
      assert(!(await boundOrders(pool)).some(o => o.id === order.id));
      const c = await pool.connect();
      try {
        const state = await readClosingMonthStateInTransaction(c, actor, order.id);
        assert.equal(state.plan, null);
        assert.deepEqual(state.executorCandidates, []);
      } finally { c.release(); }
      assert.deepEqual((await pool.query(`SELECT status,version,
        (SELECT count(*)::int FROM production_schedule_plan_versions WHERE assignment_id=a.id) revisions
        FROM production_schedule_assignments a WHERE id=$1`, [schedule.rows[0].assignment_id])).rows,
        [{status:"cancelled",version:2,revisions:2}]);
      assert.equal(Number((await pool.query("SELECT count(*) FROM sales_orders WHERE lifecycle_state='cancelled'")).rows[0].count),1);
      assert.deepEqual(await events(), []);
      assert.deepEqual(
        (
          await pool.query(
            `SELECT source_id,quantity::int FROM ainuoke_catalog_entries
             WHERE observed_run_id=$1 AND visible ORDER BY source_id`,
            [result.runId],
          )
        ).rows,
        [
          { source_id: "2", quantity: 121 },
          { source_id: "3", quantity: 100 },
          { source_id: "4", quantity: 100 },
        ],
      );
    }
    await assert.rejects(
      publish(
        "if report == 6086103: mutate_rows(payload, lambda rows: rows[0].update(id='5'))",
      ),
      /catalog_identity_changed/,
    );
    const back = await publish(
      "if report == 6086103: mutate_rows(payload, lambda rows: rows[0].update(id='１', Brand='SYN-NEW'))",
    );
    assert.deepEqual(await first(), {
      ...original,
      observed_run_id: back.runId,
      brand_name: "SYN-NEW",
    });
    assert.deepEqual(await events(), []);
    assert.deepEqual(await cancelled(), expected);
    const bySource = async (source: string) => (await pool.query(`SELECT o.id, o.lifecycle_state FROM sales_orders o
      JOIN sales_order_source_links l ON o.id=l.sales_order_id WHERE l.external_id=$1`, [source])).rows[0];
    await publish("if report==6086103: mutate_rows(payload,lambda rows:rows[1].update(Status='未生效'))");
    assert.notEqual((await bySource("2")).lifecycle_state, "cancelled");
    await publish("if report==6086103: mutate_rows(payload,lambda rows:rows[1].update(Status='已取消'))");
    const explicit = await bySource("2");
    assert.equal(explicit.lifecycle_state, "cancelled");
    assert.equal((await getSalesOrderById(pool, explicit.id))?.cancellation?.cause, "cancelled");
    // Only the original authenticated lifecycle path can confirm deletion.
    // A subsequent verified Next observation must still restore that order.
    await captureCatalogOnce(
      pool,
      actor,
      selectedConfig,
      randomUUID(),
      async () => discover(missing),
    );
    assert.deepEqual(await events(), ["source_deleted"]);
    assert.equal((await first()).source_lifecycle_state, "source_deleted");
    const restored = await publish();
    assert.deepEqual(await events(), ["source_deleted", "source_restored"]);
    assert.deepEqual(await first(), {
      ...original,
      observed_run_id: restored.runId,
      lifecycle_version: original.lifecycle_version + 2,
    });
    assert.equal(
      (await pool.query("SELECT count(*)::int n FROM sales_orders")).rows[0].n,
      4,
    );
  } finally {
    await close();
  }
});

test("Next order detail intake protects previous sizes, user plans and legacy jobs, and pins its receipt", async (t) => {
  const key = "WEAVEOPS_NEXT_ORDER_DETAILS",
    prior = process.env[key];
  t.after(() => {
    if (prior === undefined) delete process.env[key];
    else process.env[key] = prior;
  });
  const { pool, actor, sourceKey, orderIds, close } =
    await startCatalogFixture();
  try {
    const first = orderIds[0],
      plans = await readDeliveryPlanSet(pool, first);
    await updateDeliveryPlans(pool, actor, first, {
      expectedVersion: plans.version,
      upserts: [
        { id: plans.plans[0].id, deliveryDate: "2027-03-01", quantity: "90" },
      ],
      voidIds: [],
    });
    const protectedRows = async () =>
      (
        await pool.query(
          `SELECT
   (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM sales_order_delivery_plans p WHERE sales_order_id=$1) AS manual,
   (SELECT jsonb_agg(to_jsonb(j) ORDER BY id) FROM ainuoke_sync_jobs j) AS jobs,
   (SELECT jsonb_agg(to_jsonb(s) ORDER BY source_id) FROM ainuoke_contract_sync_state s) AS state,
   (SELECT to_jsonb(m) FROM ainuoke_sales_order_contract_mirrors m WHERE sales_order_id=$2) AS mirror,
   (SELECT jsonb_agg(to_jsonb(x) ORDER BY source_line_identity) FROM ainuoke_sales_order_color_mirrors x WHERE sales_order_id=$2) AS colors`,
          [first, orderIds[1]],
        )
      ).rows;
    const before = await protectedRows();
    const { capture } = await validateCatalogDiagnostic(
      reliableWorkerFixture(
        "catalog-discovery",
        `if report==6086103:
        mutate_rows(payload,lambda rows:rows[0].update(Num=120,DeliveryDate='2027-01-01'))`,
        [],
        6,
      ),
      selectedConfig,
      { mode: "catalog-discovery", contracts: [] },
      Date.now(),
    );
    assert.equal(capture.mode, "catalog-discovery");
    const contracts = Array.from({ length: 6 }, (_, i) => `SYN-SALES-${i + 1}`);
    type Pages = AdditionBundle["colors"][string];
    const raw = reliableWorkerFixture(
      "catalog-contracts",
      `if report==6087105:
        def alter(rows):
            row=rows[0]
            n=int(row['BillNo'].split('-')[-1])
            if n==1: row.update(SizeNum=120,Size1=60)
            if n in (2,3): row.update(SizeRule=None,Size1=None,Size2=None)
            if n==4: row.update(SizeNum=90,Size1=30)
            if n==5: row.update(SizeRule=None,CnColor=None,SizeNum=None,Size1=None,Size2=None)
            if n==6: row.update(DeliveryDate='2026-02-30')
        mutate_rows(payload,alter)`,
      contracts,
      6,
    ) as {
      capture: {
        reads: {
          reportId: string;
          contract: string;
          phase: string;
          pages: Pages;
        }[];
      };
    };
    const batch: OrderBatch = {
      version: 1,
      phase: "priority",
      reads: contracts.map((contract) => {
        const pages = (phase: string) =>
          raw.capture.reads.find(
            (r) =>
              r.contract === contract &&
              r.reportId === "6087105" &&
              r.phase === phase,
          )!.pages;
        return {
          contract,
          pages: pages("primary"),
          verification: pages("verification"),
        };
      }),
    };
    const requestId = randomUUID();
    const publish = (b: OrderBatch) =>
      publishNextCatalog(
        pool,
        sourceKey,
        accountFingerprint(selectedConfig),
        requestId,
        capture.bundle,
        b,
      );
    delete process.env[key];
    await assert.rejects(publish(batch), /edge_orders_disabled/);
    process.env[key] = "1";
    await publish(batch);
    assert.deepEqual(await protectedRows(), before);
    assert.equal(
      (await readDeliveryPlanSet(pool, first)).sourceQuantity,
      "120",
    );
    const order = await getSalesOrderById(pool, first);
    assert.equal(order?.colors[0].quantity, 120);
    assert.equal(order?.colors[0].sizeEvidence?.status, "available");
    assert.equal((await publish(batch)).replayed, true);
    await assert.rejects(
      publish({ ...batch, phase: "verify" }),
      /catalog_request_conflict/,
    );
    const receipts = await pool.query(
      `SELECT metadata->'results' results FROM operation_logs WHERE entity_type='AinuokeCatalogRun' AND metadata->>'code'='next_order_details_v1' AND metadata->>'requestId'=$1`,
      [requestId],
    );
    assert.equal(receipts.rowCount, 1);
    const r = receipts.rows[0].results;
    assert.deepEqual(
      r.map((x: { status: string }) => x.status),
      ["applied", "retained", "applied", "retained", "retained", "retained"],
    );
    assert.ok(
      r[0].fetchedAt &&
        !r[1].fetchedAt &&
        r[1].missingSize &&
        r[2].missingSize &&
        r[3].quantityMismatch &&
        r[4].missingDetail,
    );
    assert.equal(r[5].problem, "invalid_source_refresh");
  } finally {
    await close();
  }
});

test("Next refreshes allocated sizes beside a stable D-117 zero without blanking a confirmed color", async (t) => {
  const key = "WEAVEOPS_NEXT_ORDER_DETAILS",
    prior = process.env[key];
  t.after(() => {
    if (prior === undefined) delete process.env[key];
    else process.env[key] = prior;
  });
  process.env[key] = "1";
  const { pool, sourceKey, close } = await startCatalogFixture();
  try {
    const contract = "SYN-SALES-3";
    const run = async (first: number, swap = false) => {
      const { capture } = await validateCatalogDiagnostic(
        reliableWorkerFixture("catalog-discovery", "", []),
        selectedConfig,
        { mode: "catalog-discovery", contracts: [] },
        Date.now(),
      );
      assert.equal(capture.mode, "catalog-discovery");
      const {
        capture: { reads },
      } = reliableWorkerFixture(
        "catalog-contracts",
        `if report==6087105:
        def alter(rows):
            allocated=rows[0]
            blank=dict(allocated,id='3-1',CnColor='合成红')
            if ${swap ? "True" : "False"}:
                allocated,blank=blank,allocated
            allocated.update(Size1=${first},Size2=100-${first})
            blank.update(SizeNum=None,Size1=None,Size2=None)
            rows[:]=[allocated,blank]
        mutate_rows(payload,alter)
        payload["dataCount"]=2`,
        [contract],
      ) as {
        capture: {
          reads: {
            reportId: string;
            phase: string;
            pages: AdditionBundle["colors"][string];
          }[];
        };
      };
      const pages = (phase: string) =>
        reads.find((r) => r.reportId === "6087105" && r.phase === phase)!.pages;
      const requestId = randomUUID();
      await publishNextCatalog(
        pool,
        sourceKey,
        accountFingerprint(selectedConfig),
        requestId,
        capture.bundle,
        {
          version: 1,
          phase: "automatic",
          reads: [
            {
              contract,
              pages: pages("primary"),
              verification: pages("verification"),
            },
          ],
        },
      );
      return (
        await pool.query(
          `SELECT metadata->'results'->0 AS r FROM operation_logs WHERE entity_type='AinuokeCatalogRun' AND metadata->>'code'='next_order_details_v1' AND metadata->>'requestId'=$1`,
          [requestId],
        )
      ).rows[0].r;
    };
    const read = async () =>
      (
        await pool.query(
          `SELECT quantity::int AS qty,source_metadata->'sourceQuantity' AS original,
        source_metadata->'quantityPendingConfirmation' AS pending,
        source_metadata#>'{sizeAllocations,0,quantity}' AS first
      FROM ainuoke_sales_order_color_mirrors WHERE source_metadata->>'salesContractNo'=$1 ORDER BY quantity`,
          [contract],
        )
      ).rows;
    const initial = await run(40);
    assert.equal(initial.status, "applied");
    assert.equal(initial.pendingColors, 1);
    assert.equal(initial.quantityMismatch, false);
    assert.equal((await run(45)).status, "applied");
    const after = await read();
    assert.deepEqual(after, [
      { qty: 0, original: null, pending: true, first: null },
      { qty: 100, original: 100, pending: false, first: 45 },
    ]);
    assert.equal((await run(45)).status, "unchanged");
    const rejected = await run(50, true);
    assert.equal(rejected.status, "retained");
    assert.equal(rejected.problem, "order_pending_color_changed");
    assert.deepEqual(await read(), after);
  } finally {
    await close();
  }
});
