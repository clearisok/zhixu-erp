import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import { createApp } from "../app.js";
import { synchronizePermissionCatalog } from "../auth/permissions.js";
import { bootstrapAdmin } from "../auth/bootstrap.js";
import type { TrustedIdentity } from "../auth/session.js";
import { loadExistingBootstrapActor } from "../sales-orders/bootstrap-runner.js";
import { createAinuokeSalesOrder } from "../sales-orders/service.js";
import { runMigrations } from "../db/migration-runner.js";
import { startDisposablePostgres } from "./postgres-container.js";

test("contract reconciliation isolates shared documents and shipments without journal writes", async (t) => {
  const pgTest = await startDisposablePostgres();
  const pool = new pg.Pool({
    connectionString: await pgTest.createDatabase("cargo_reconciliation"),
  });
  t.after(async () => {
    await pool.end();
    await pgTest.stop();
  });
  await runMigrations(pool, resolve("database/migrations"));
  await pool.query(await readFile("scripts/next-local/cargo.sql", "utf8"));
  await synchronizePermissionCatalog(pool);
  await bootstrapAdmin(pool, {
    username: "synthetic.admin",
    displayName: "Synthetic",
    password: "synthetic-secret-only",
  });
  const admin = await loadExistingBootstrapActor(pool, "synthetic.admin");
  let actor: TrustedIdentity | null = admin;
  const serve = async (localCargo: boolean) => {
    const server = createServer(
      createApp({
        pool,
        localCargo,
        identityAuthority: {
          mode: "session",
          verify: async () => {},
          resolve: async () => actor,
        },
      }),
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    t.after(() => new Promise<void>((done) => server.close(() => done())));
    return (
      "http://127.0.0.1:" +
      (server.address() as { port: number }).port +
      "/api/v1/cargo"
    );
  };
  const base = await serve(true);
  const order = async (key: string) =>
    (
      await createAinuokeSalesOrder(pool, admin, {
        source: {
          sourceId: key,
          sourceRowIdentity: key,
          salesContractNo: key,
          insideOrderNo: key,
          lifecycleStatusRaw: "生效",
          contractDate: "2026-10-01",
          contractDeliveryDate: "2026-11-01",
          styleNo: "SAME",
          companyNameSnapshot: "Synthetic",
          customerNameSnapshot: "Synthetic",
          brandNameSnapshot: "Synthetic",
          quantity: 100,
          sourceHash: key,
          fetchedAt: "2026-10-10T04:00:00Z",
        },
        colors: [],
      })
    ).salesOrder.id;
  const ids = [await order("CONTRACT-A"), await order("CONTRACT-B")];
  const shipment = randomUUID();
  await pool.query(
    "insert into wo_cargo_shipments(id,invoice,mode,departed,eta,note) values ($1,'S1','陆运','2026-10-05','2026-10-07','PRIVATE')",
    [shipment],
  );
  for (const [i, id] of ids.entries()) {
    const line = randomUUID(),
      amount = i ? "60" : "40";
    await pool.query(
      "insert into wo_cargo_lines(id,order_id,name,variant,supplier,unit,supply,demand,inbound) values ($1,$2,'拉链','蓝','A','条','自购',100,100)",
      [line, id],
    );
    await pool.query(
      "insert into wo_cargo_allocations(shipment,line,amount) values ($1,$2,$3)",
      [shipment, line, amount],
    );
    await pool.query(
      "insert into wo_cargo_documents(id,line,kind,reference,happened,amount,note) values ($1,$2,'purchase','PO1','2026-10-02',$3,'PRIVATE')",
      [randomUUID(), line, amount],
    );
    await pool.query(
      "insert into wo_cargo_documents(id,line,kind,reference,happened,amount,note,voided_at) values ($1,$2,'purchase','VOID','2026-10-02',20,'',now())",
      [randomUUID(), line],
    );
  }
  const path = (id: string) => "/orders/" + id + "/reconciliation";
  const url = base + path(ids[0]);
  await t.test(
    "local edition only, GET only, no caller-provided contract or permissions",
    async () => {
      assert.equal(
        (await fetch((await serve(false)) + path(ids[0]))).status,
        404,
      );
      assert.equal((await fetch(url, { method: "POST" })).status, 405);
      assert.equal((await fetch(url + "?contract=CONTRACT-B")).status, 400);
      assert.equal((await fetch(base + path("SAME"))).status, 400);
      assert.equal((await fetch(base + path(randomUUID()))).status, 404);
      actor = null;
      assert.equal((await fetch(url)).status, 401);
      for (const key of ["style_progress.read", "order.view"]) {
        actor = {
          ...admin,
          permissions: admin.permissions.filter((k) => k !== key),
        };
        assert.equal((await fetch(url)).status, 403);
      }
      actor = admin;
    },
  );
  await t.test(
    "one PO allocated across two orders, repeated reads preserve exact totals and no cross-order details",
    async () => {
      const before = await (await fetch(base)).json();
      assert.equal(before.shipments[0].items.length, 2);
      assert.equal(before.documents.length, 4);
      actor = { ...admin, permissions: ["order.view", "style_progress.read"] };
      for (const [i, id] of ids.entries()) {
        const response = await fetch(base + path(id));
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        const ledger = await response.json();
        assert.equal(ledger.orderId, id);
        assert.equal(ledger.canEstimate, false);
        assert.equal(ledger.deal, null);
        assert.equal(ledger.lines.length, 1);
        assert.equal(ledger.lines[0].order_id, id);
        assert.equal(ledger.documents.length, 1);
        assert.equal(ledger.shipments[0].items.length, 1);
        assert.equal(ledger.shipments[0].items[0].line, ledger.lines[0].id);
        for (const qty of [
          ledger.lines[0].purchased,
          ledger.documents[0].amount,
          ledger.shipments[0].items[0].amount,
        ])
          assert.equal(Number(qty), i ? 60 : 40);
        assert.doesNotMatch(
          JSON.stringify(ledger),
          /PRIVATE|VOID|salePrice|laborPrice/,
        );
        const again = await (await fetch(base + path(id))).json();
        assert.deepEqual(again.lines, ledger.lines);
      }
      actor = admin;
      assert.deepEqual(await (await fetch(base)).json(), before);
    },
  );
  await t.test(
    "completed order retains read-only evidence and rejects direct changes through the report",
    async () => {
      await pool.query(
        "UPDATE sales_orders SET lifecycle_state='completed',version=version+1 WHERE id=$1",
        [ids[0]],
      );
      const response = await fetch(url);
      assert.equal(response.status, 200);
      const snapshot = await response.json();
      assert.equal(snapshot.restricted, true);
      assert.equal(snapshot.lines.length, 1);
      assert.equal(
        (await fetch(url, { method: "PATCH", body: "{}" })).status,
        405,
      );
      assert.deepEqual((await (await fetch(url)).json()).lines, snapshot.lines);
    },
  );
  await t.test(
    "stale session cannot retain revoked material visibility",
    async () => {
      actor = admin;
      await pool.query("update app_users set active=false where id=$1", [
        admin.internalUserId,
      ]);
      assert.equal((await fetch(url)).status, 401);
    },
  );
});
