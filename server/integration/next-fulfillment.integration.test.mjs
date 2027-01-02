import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.ts";
import { cancelBoundOrder } from "../ainuoke-source/next-cancellation.ts";
import { syntheticEdition } from "./gps-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { exposure } from "../../features/next-desk/reconciliation.ts";
import { day, startFulfillment } from "./next-fulfillment-fixture.mjs";
import { dispatch } from "./next-fulfillment-scenario.mjs";

test(
  "one contract across four sessions: money, split PO, stock, cut-off and recovery",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t);
    const { request: r, primary: a, secondary: b } = f;
    const deal = (job, id = a) =>
      r(job, "sales-orders/" + id + "/commercial-versions");
    const planPath = "production-scheduling/orders/" + a;
    const ledgerPath = "cargo/orders/" + a + "/reconciliation";
    const { salesOrders } = await r("follow", "sales-orders?limit=50&offset=0");
    const order = salesOrders.find((item) => item.id === a);
    assert.equal(order.salesContractNo, "DEMO-670");
    const year = "closing/year?year=" + order.contractDeliveryDate.slice(0, 4);
    const baseline = await deal("finance");
    const sales = baseline.current;
    assert.equal(sales.salesOrderId, a);
    assert.equal(sales.quoteId, "FX-670");
    assert.deepEqual(
      sales.lines
        .map((l) => [
          l.colorName,
          Number(l.quantity),
          l.sale.value.price,
          l.sale.value.currency,
        ])
        .sort(),
      [
        ["墨黑", 40, "29", "CNY"],
        ["松绿", 60, "29", "CNY"],
      ].sort(),
    );
    assert.equal(
      sales.lines.reduce(
        (n, l) => n + Number(l.quantity) * Number(l.sale.value.price),
        0,
      ),
      2900,
    );
    assert.equal((await deal("finance", b)).current, null);
    const annual = (await r("finance", year)).totals;
    assert.equal(annual.garmentSalesCny.currency, "CNY");
    assert.equal(annual.garmentSalesCny.state, "incomplete");
    assert.ok(annual.garmentSalesCny.blockedPortions > 0);
    assert.equal(annual.processingUsd.currency, "USD");
    for (const job of ["follow", "buyer", "planner"]) {
      const { current } = await deal(job);
      for (const row of [current, ...current.lines]) {
        for (const key of ["sale", "labor"])
          assert.deepEqual(row[key], { visibility: "restricted" });
      }
      assert.equal("reason" in current, false);
      await r(job, year, undefined, 403);
      await r(job, "quotes/FX-670", undefined, 403);
    }
    await r("buyer", planPath, undefined, 403);
    await r("finance", ledgerPath, undefined, 403);
    const financeBook = await r("finance", "cargo");
    for (const key of ["lines", "shipments", "documents", "history"])
      assert.deepEqual(financeBook[key], []);
    const original = await r("planner", planPath);
    const { id, finish } = await dispatch(f);
    const plan = await r("follow", planPath);
    assert.deepEqual(plan.assignments, original.assignments);
    const risk = async (plan) => {
      const ledger = await r("follow", ledgerPath);
      assert.equal(ledger.contract, "DEMO-670");
      assert.equal(ledger.deal, null);
      assert.equal(ledger.canEstimate, false);
      return exposure(ledger, plan).rows.find((row) => row.line.id === id);
    };
    const partial = await risk(plan);
    assert.equal(partial.pending, "40");
    assert.equal(partial.risk.received, "60");
    assert.match(partial.risk.reason, /预计晚于上线/);
    assert.equal(
      (await r("planner", ledgerPath)).lines.find((l) => l.id === id).arrived,
      partial.line.arrived,
    );
    const row = plan.assignments[0];
    const edit = {
      action: "update",
      orderId: a,
      assignmentId: row.id,
      expectedPlanVersion: plan.order.planVersion,
      expectedVersion: row.version,
      reason: "核对延期用料",
      data: {
        executionType: "internal",
        executorId: row.productionGroupId,
        colorId: null,
        plannedQuantity: "100",
        duration: { mode: "workdays", workdays: 5 },
        dates: { mode: "auto_queue", startDate: day(14) },
        remark: "复查备料日期",
      },
    };
    const preview = "production-scheduling/preview",
      commands = "production-scheduling/commands";
    await r("follow", preview, edit, 403);
    const p = await r("planner", preview, edit);
    const command = {
      requestId: randomUUID(),
      intent: p.intent,
      previewHash: p.previewHash,
    };
    assert.deepEqual(
      (await r("planner", planPath)).assignments,
      original.assignments,
    );
    const applied = await r("planner", commands, command);
    assert.equal(applied.status, "applied");
    const replay = await r("planner", commands, command);
    assert.equal(replay.operationId, applied.operationId);
    await r("planner", commands, { ...command, requestId: randomUUID() }, 409);
    const changed = await r("follow", planPath);
    assert.equal(changed.assignments[0].version, row.version + 1);
    const revised = await risk(changed);
    assert.equal(revised.pending, "40");
    assert.equal(revised.risk.reason, "预计可按时备齐");
    assert.deepEqual(revised.line, partial.line);
    await finish();
    const final = await risk(changed);
    assert.equal(final.pending, "0");
    assert.equal(final.risk.received, "100");
    assert.match(final.risk.reason, /到厂记录已覆盖/);
    assert.deepEqual(
      (await r("planner", planPath)).assignments,
      changed.assignments,
    );
    assert.deepEqual(await deal("finance"), baseline);
    assert.deepEqual((await r("finance", year)).totals, annual);
    assert.equal((await r("follow", "cargo")).history.length, 0);
    const { history } = await r("buyer", "cargo");
    assert.deepEqual(history.map((h) => h.command.action).reverse(), [
      "line",
      "line",
      "purchaseGroup",
      "receive",
      "issue",
      "ship",
      "ship",
      "arrive",
      "arrive",
    ]);
    assert.ok(history.every((h) => h.display_name === "drill-buyer"));
    // The buyer's open session must lose edit authority before another command.
    const revoked = await f.pool.query(
      "DELETE FROM app_role_permissions WHERE role_id='drill-buyer' AND permission_key='style_progress.edit'",
    );
    assert.equal(revoked.rowCount, 1);
    await r(
      "buyer",
      "cargo",
      {
        action: "demand",
        id,
        version: final.line.version,
        requestId: randomUUID(),
        demand: "101",
        note: "演练撤权",
      },
      403,
    );
    assert.deepEqual((await risk(changed)).line, final.line);
    assert.deepEqual((await r("buyer", "cargo")).history, history);
    const closed = await f.pool.query(
      "SELECT 1 FROM server_closing_commands UNION ALL SELECT 1 FROM server_closing_month_commands",
    );
    assert.equal(closed.rowCount, 0);
  },
);

test("withdrawal isolates one share of a shipment and preserves physical receipts and shared purchase data", async t => {
  const f = await startFulfillment(t);
  const {finish} = await dispatch(f);
  const base = await f.serve("enabled", await syntheticEdition(f.pool));
  const read = path => f.request("buyer",path,undefined,200,base);
  const before = await read("cargo/gps");
  const shared = before.shipments.find(g=>g.lines===2);
  const expected = await read("cargo/gps/shipment?group="+shared.id+"&orderId="+f.secondary);
  const receipts = async () => (await f.pool.query(
    "SELECT shipment,line,amount,arrived FROM wo_cargo_allocations ORDER BY shipment,line")).rows;
  const snapshot = await receipts();
  const actor = await loadExistingBootstrapActor(f.pool,"demo");
  const c = await f.pool.connect();
  try {
    const link=(await c.query("SELECT * FROM sales_order_source_links WHERE sales_order_id=$1",[f.primary])).rows[0];
    await c.query("BEGIN");
    assert(await cancelBoundOrder(c,actor,{sourceId:link.external_id,contract:link.sales_contract_no,
      sourceKey:"synthetic",cause:"missing",runId:randomUUID(),previousRunId:randomUUID(),
      requestId:randomUUID(),capturedAt:new Date().toISOString()}));
    await c.query("COMMIT");
  } catch (e) {await c.query("ROLLBACK");throw e;} finally {c.release();}
  const data=await read("cargo/gps");
  assert.deepEqual(data.orders.map(o=>o.id),[f.secondary]);
  assert.equal(data.shipments.length,1);
  assert.deepEqual(data.shipments[0],expected.shipment);
  const active=await read("cargo");
  assert(!active.lines.some(l=>l.order_id===f.primary));
  const peer=active.lines.find(l=>l.order_id===f.secondary && l.name==="缝线");
  assert(active.documents.some(d=>d.line===peer.id && d.reference==="PO-5"));
  assert(!JSON.stringify(active).includes(f.primary));
  assert(!(await f.request("finance","cargo")).links.some(l=>l.orderId===f.primary));
  await assert.rejects(finish(),/409|已经结束/);
  assert.deepEqual(await receipts(),snapshot);
});
