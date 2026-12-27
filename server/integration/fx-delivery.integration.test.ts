import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { refreshAinuokeSalesOrderSource } from "../sales-orders/delivery-plan-source-refresh.js";
import { readDeliveryPlanSet } from "../sales-orders/delivery-plan-repository.js";
import { startCatalogFixture } from "./ainuoke-catalog-fixture.js";
import { reliableWorkerFixture, selectedConfig } from "./selected-source-fixture.js";
import { validateCatalogDiagnostic } from "../ainuoke-source/sync-diagnostics.js";
import { accountFingerprint } from "../ainuoke-source/collector.js";
import { publishNextCatalog } from "../ainuoke-source/catalog.js";
import { fxEvent } from "../quotes/fx.js";
import type { FxReview, FxQueueRow } from "../../features/quote-center/model/fx-ledger.js";

test(
  "detail transitions re-evaluate the adopted revision, including reversals, stale reviews and pauses",
  { timeout: 120000 },
  async (t) => {
    const f = await ledgerFixture(t),
      { pool, actor, order, r, q } = f;
    const { draft, preview, review, decide, publish, line, run } = ledgerOperations(f);
    const a = "2026-12-31",
      b = "2027-01-01";
    const id = await order(r, 40, 60, 0, a);
    const id2 = await order(r, 200, 200, 0, b);
    let seq = 0;
    const detail = async (i: number, day: string | null, black = 40, white = 60) => {
      const orderId = i === 1 ? id : id2;
      const before = (
        await pool.query("SELECT source_hash FROM ainuoke_sales_order_contract_mirrors WHERE sales_order_id=$1", [
          orderId,
        ])
      ).rows[0];
      return refreshAinuokeSalesOrderSource(pool, actor, orderId, {
        expectedSourceHash: before.source_hash,
        expectedPlanVersion: (await readDeliveryPlanSet(pool, orderId)).version,
        source: {
          sourceId: "PRICE-" + i,
          sourceRowIdentity: "ROW-" + i,
          salesContractNo: "SYN-PRICE-" + i,
          insideOrderNo: "IN-" + i,
          lifecycleStatusRaw: "生效",
          contractDate: "2026-10-01",
          contractDeliveryDate: day,
          styleNo: "Synthetic",
          companyNameSnapshot: "Synthetic",
          customerNameSnapshot: "Synthetic",
          brandNameSnapshot: "Synthetic",
          quantity: black + white,
          sourceHash: randomUUID(),
          fetchedAt: new Date(Date.UTC(2026, 10, 1, 0, 0, ++seq)).toISOString(),
        },
        colors: [
          { sourceLineIdentity: "black", colorName: "Black", quantity: black, deliveryDate: null, sourceHash: "black" },
          { sourceLineIdentity: "white", colorName: "White", quantity: white, deliveryDate: null, sourceHash: "white" },
        ],
      });
    };
    const state = async (k = id) => (await review(k)).proposal;
    const outstanding = async () =>
      (await run<FxQueueRow[]>("queue")).filter((x) => x.id === id && x.status === "价格复核").length;
    const transitions = async () =>
      (await pool.query("SELECT count(*)::int n FROM quote_fx_observations WHERE kind='mirror'")).rows[0].n;
    await publish(await draft("6.5", "2026-12-01", "28.55"), [id, id2]);
    await publish(await draft("6.30", b, "28.10"), [id2]);
    await detail(1, b);
    assert.equal(await outstanding(), 1);
    assert.equal((await state()).delta, "-45");
    const old = await review(id);
    assert.equal((await line(id))[0].salePrice, "28.55");
    await detail(1, b);
    assert.equal(await transitions(), 1);
    assert.equal(await outstanding(), 1);
    await detail(1, a);
    assert.equal(await outstanding(), 0);
    await detail(1, b);
    await assert.rejects(
      run("decide", {
        orderId: id,
        kind: "apply",
        quoteId: q.id,
        fingerprint: old.fingerprint,
        reason: "Outdated",
        requestId: randomUUID(),
      }),
      /重新核对/,
    );
    assert.equal(await outstanding(), 1);
    await decide(id, "apply");
    assert.equal(await outstanding(), 0);
    assert.equal((await line(id))[0].salePrice, "28.1");
    await detail(1, a);
    assert.equal((await state()).delta, "45");
    await detail(2, a, 200, 200);
    assert.equal((await state(id2)).delta, "180");
    await decide(id, "keep");
    await detail(1, "2026-12-30");
    assert.equal((await state()).kept, true);
    assert.equal(await outstanding(), 0);
    await detail(1, b);
    await detail(1, "2027-02-02");
    await publish(await draft("6.10", "2027-02-01", "27.65"), []);
    assert.equal((await state()).skipped, true);
    await detail(1, "2026-11-01");
    assert.equal(await outstanding(), 1);
    const d = await draft("6.00", "2027-03-01", "27.2");
    assert.match((await preview(d)).orders.find((x) => x.id === id)!.reason!, /待复核/);
    await pool.query("UPDATE sales_order_command_control SET mode='frozen',version=version+1,reason='drill'");
    await assert.rejects(decide(id, "lock"), { status: 503 });
    await pool.query("UPDATE sales_order_command_control SET mode='enabled',version=version+1,reason='resume'");
    await decide(id, "lock");
    assert.equal(await outstanding(), 0);
    await decide(id, "unlock");
    assert.equal(await outstanding(), 1);
    await detail(1, null);
    assert.match((await state()).date.warning!, /缺少/);
    await detail(1, b);
    assert.equal(await outstanding(), 0);
    await detail(1, a, 39, 60);
    assert.match((await state()).reason!, /件数|颜色/);
    assert.equal((await line(id))[0].salePrice, "28.1");
  },
);

test(
  "published Next directory evidence is scoped by account, contract and attribution and never edits the mirror",
  { timeout: 180000 },
  async (t) => {
    process.env.WEAVEOPS_FX_LEDGER = "1";
    t.after(() => {
      delete process.env.WEAVEOPS_FX_LEDGER;
      delete process.env.WEAVEOPS_FX_CATALOG_PRICING;
    });
    const f = await startCatalogFixture(),
      {
        pool,
        sourceKey,
        actor,
        orderIds: [orderId],
      } = f;
    t.after(f.close);
    const review = () => fxEvent(pool, actor, { action: "v5.review", orderId }) as Promise<FxReview>;
    const choose = async (kind: string) =>
      fxEvent(pool, actor, {
        action: "v5.decide",
        orderId,
        kind,
        reason: "Synthetic evidence",
        fingerprint: (await review()).fingerprint,
        requestId: randomUUID(),
      });
    const publish = async (day: string) => {
      const mutation = day
        ? `if report==6086103: mutate_rows(payload,lambda rows:rows[0].update(DeliveryDate='${day}'))`
        : `if report==6086103:
        mutate_rows(payload, lambda rows: rows.pop(0))
        payload['dataCount']=2`;
      const { capture } = await validateCatalogDiagnostic(
        reliableWorkerFixture("catalog-discovery", mutation, [], 3),
        selectedConfig,
        { mode: "catalog-discovery", contracts: [] },
        Date.now(),
      );
      assert.equal(capture.mode, "catalog-discovery");
      const id = randomUUID();
      const send = () => publishNextCatalog(pool, sourceKey, accountFingerprint(selectedConfig), id, capture.bundle);
      await send();
      assert.equal((await send()).replayed, true);
    };
    const initial = await readDeliveryPlanSet(pool, orderId);
    const view = async () => (await review()).proposal.date;
    const change = "2027-01-01";
    await publish(change);
    assert.equal((await view()).pending, true);
    assert.equal((await view()).day, "2026-11-01");
    await assert.rejects(choose("date"), /业务核验/);
    process.env.WEAVEOPS_FX_CATALOG_PRICING = "1";
    await choose("date");
    assert.equal((await view()).day, change);
    assert.deepEqual(await readDeliveryPlanSet(pool, orderId), initial);
    await publish(change);
    assert.equal((await view()).pending, false);
    assert.equal((await view()).day, change);
    assert.equal(
      (await pool.query("select count(*)::int n from quote_fx_observations where source_id='1'")).rows[0].n,
      1,
    );
    // Simulate delivery out of order in this disposable ledger. The actual
    // guarded detail refresh and its rollback are exercised above.
    const mirror = async (day: string, interval: string) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SET LOCAL weaveops.fx_capture='on'");
        await c.query(
          `UPDATE ainuoke_sales_order_contract_mirrors SET contract_delivery_date=$2,
     fetched_at=(SELECT r.captured_at FROM ainuoke_source_profiles p JOIN ainuoke_catalog_runs r ON r.id=p.catalog_run_id)+$3::interval WHERE sales_order_id=$1`,
          [orderId, day, interval],
        );
        await c.query("COMMIT");
      } finally {
        c.release();
      }
    };
    await mirror("2026-12-01", "-1 day");
    assert.equal((await view()).day, change);
    await mirror(change, "-1 minute");
    assert.equal((await view()).pending, false);
    await mirror("2026-12-10", "1 hour");
    assert.equal((await view()).day, "2026-12-10");
    await mirror("2026-12-11", "1 hour");
    assert.match((await view()).warning!, /矛盾/);
    await mirror("2026-12-10", "0 seconds");
    assert.match((await view()).warning!, /矛盾/);
    await publish("2027-01-02");
    assert.equal((await view()).pending, true);
    await choose("keep_date");
    assert.equal((await view()).day, "2026-12-10");
    await publish("2027-01-02");
    assert.equal((await view()).pending, false);
    await publish("");
    assert.match((await view()).warning!, /缺席/);
    await publish("2027-01-02");
    assert.equal((await view()).pending, true);
    await pool.query("UPDATE ainuoke_source_profiles SET enabled=false");
    assert.match((await view()).warning!, /来源/);
    assert.equal((await pool.query("SELECT count(*)::int n FROM sales_order_commercial_versions")).rows[0].n, 0);
  },
);
