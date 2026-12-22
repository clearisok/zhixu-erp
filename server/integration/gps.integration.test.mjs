import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";

test(
  "session-only Cargo-GPS projections separate contracts, manual work, and schedule grants",
  { timeout: 120000 },
  async (t) => {
    const f = await startFulfillment(t);
    const edition = await syntheticEdition(f.pool);
    const base = await f.serve("enabled", edition);
    const path = "cargo/gps";
    const r = (job, url, status = 200, body) =>
      f.request(job, path + url, body, status, base);
    await f.request("follow", path, undefined, 404);
    assert.equal((await fetch(base + "/api/v1/" + path)).status, 401);
    await r("finance", "", 403);
    await r("planner", "", 405, {});
    const data = await r("buyer", "");
    assert.equal(data.orders.length, 2);
    assert.equal(data.shipments.length, 2);
    assert.equal(data.orders.find((o) => o.id === f.primary).tracks, 2);
    assert.ok(
      !/sourceId|示范厂|plans|exceptions|password/.test(JSON.stringify(data)),
    );
    const group = data.shipments.find((g) => g.lines === 2);
    assert.equal(group.phase, "部分到厂");
    const url = "/shipment?group=" + group.id;
    const joint = await r("buyer", url);
    assert.equal(joint.lines.length, 2);
    const only = await r("buyer", url + "&orderId=" + f.secondary);
    assert.equal(only.shipment.phase, "全部到厂");
    assert.equal(only.shipment.undated, 1);
    assert.deepEqual(only.shipment.invoices, ["INV-2"]);
    assert.ok(!JSON.stringify(only).includes("DEMO-670"));
    await r("buyer", url + "&orderId=" + randomUUID(), 404);
    const details = "/order?orderId=" + f.primary;
    const buyer = await r("buyer", details);
    assert.equal(buyer.schedule, null);
    assert.equal(buyer.items.length, 2);
    await r("buyer", "/schedule", 403);
    const planner = await r("planner", details);
    assert.equal(planner.schedule.plans[0].items[0].risk, "备料偏紧");
    assert.equal((await r("planner", "/schedule")).plans[0].factory, "示范厂");
    const m = await r(
      "follow",
      "/materials?filter=missing-unit&limit=1&offset=0",
    );
    assert.equal(m.total, 1);
    assert.equal(m.rows[0].orderId, f.primary);
    assert.equal(
      (await r("follow", "/materials?orderId=" + f.secondary + "&q=inv-1"))
        .total,
      0,
    );
    const found = await r("buyer", "/materials?q=INV-2");
    assert.equal(found.total, 1);
    assert.equal(found.rows[0].contract, "DEMO-222");
    assert.deepEqual(found.rows[0].matches, [
      {
        kind: "invoice",
        value: "INV-2",
        allocationId: only.lines[0].batch.id,
      },
    ]);
    assert.ok(!("batches" in found.rows[0]));
    assert.ok(!("matches" in m.rows[0]));
    await r("finance", "/materials?q=INV-2", 403);
    for (const p of [
      "/materials?limit=0",
      "/materials?offset=01",
      "/materials?limit=201",
      "/materials?filter=xx",
      "/materials?q=x&q=x",
      "/shipment?group=abc",
      "/order",
      "/order?orderId=1",
      "/schedule?date=0",
      "?q=unsafe",
    ])
      await r("follow", p, 400);
    await r("follow", "/order?orderId=" + randomUUID(), 404);
    // A session is not a cached grant. The original cookie is deliberately reused.
    await f.pool.query(
      "DELETE FROM app_role_permissions WHERE role_id='drill-planner' AND permission_key='schedule.view'",
    );
    assert.equal((await r("planner", details)).schedule, null);
    await r("planner", "/schedule", 403);
    await f.pool.query(
      "DELETE FROM app_role_permissions WHERE role_id='drill-follow' AND permission_key='order.view'",
    );
    await r("follow", details, 403);
    // No GPS receipt, issue, or demand was inserted into the local journal.
    const manual = await f.request("buyer", "cargo", undefined, 200, base);
    assert.equal(manual.edition.gpsAt, edition.gps.capturedAt);
    assert.equal(
      (await f.request("finance", "cargo", undefined, 200, base)).edition.gpsAt,
      undefined,
    );
    assert.equal((await f.request("buyer", "cargo")).edition, undefined);
    assert.ok(!JSON.stringify(manual).includes("INV-1"));
    assert.ok(!JSON.stringify(manual).includes("示范厂"));
  },
);

test("Next requests only order index fields, preserving the full API and list permissions", async (t) => {
  const f = await startFulfillment(t);
  const path = "sales-orders?limit=2&offset=1";
  const normal = await f.request("follow", path);
  const headers = {
    Cookie: await f.login("follow"),
    "X-WeaveOps-View": "workbench",
  };
  const read = () => fetch(f.origin + "/api/v1/" + path, { headers });
  const compact = await (await read()).json();
  assert.deepEqual(compact.page, normal.page);
  assert.equal(compact.salesOrders.length, 2);
  for (const [i, row] of compact.salesOrders.entries()) {
    const original = normal.salesOrders[i];
    assert.equal("alerts" in row, false);
    assert.equal("customerName" in row, false);
    assert.ok("customerName" in original);
    const { attribution, sourceLifecycle, ...rest } = row;
    for (const [key, value] of Object.entries(rest))
      assert.deepEqual(value, original[key]);
    assert.deepEqual(attribution, {
      historicalDuplicate: original.attribution.historicalDuplicate,
    });
    assert.equal(sourceLifecycle?.state, original.sourceLifecycle?.state);
  }
  await f.pool.query(
    "DELETE FROM app_role_permissions WHERE role_id='drill-follow' AND permission_key='order.view'",
  );
  assert.equal((await read()).status, 403);
});
