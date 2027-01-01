import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { FxSearch, FxSave, FxDraft } from "../../features/quote-center/model/fx-ledger.js";
import { quoteSnapshotFromBrowser } from "../quotes/model.js";
import { queue } from "../quotes/fx-ledger/reviews.js";
import { previewBatch } from "../quotes/fx-ledger/events.js";
import { ledgerFixture, ledgerOperations } from "./fx-ledger-fixture.js";
import { previewOrderBusinessSource, adoptOrderBusinessSource } from "../sales-orders/business-source-service.js";

async function measured<T>(client: PoolClient, read: (c: PoolClient) => Promise<T>) {
  let queries = 0;
  const c = new Proxy(client, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (key !== "query") return value;
      return (...args: unknown[]) => {
        queries++;
        return Reflect.apply(value, target, args);
      };
    },
  });
  const start = performance.now();
  const value = await read(c);
  return { value, queries, ms: Math.round((performance.now() - start) * 10) / 10 };
}

test(
  "25 quotes with two plans and two colors each use bounded reads, survive contention and replay exactly once",
  { timeout: 120000 },
  async (t) => {
    const f = await ledgerFixture(t);
    const { run, preview, line } = ledgerOperations(f);
    const ids: string[] = [],
      orders: string[] = [];
    for (let i = 1; i <= 25; i++) {
      const q = structuredClone(f.q);
      q.id = "capacity-" + i;
      q.quoteCode = "FX-QT-" + String(i).padStart(2, "0");
      q.activeEstimateCost = null;
      q.estimateCostHistory = [];
      await f.repo.create(quoteSnapshotFromBrowser(q));
      ids.push(q.id);
      orders.push(await f.order(q.revisions[1], 40, 60, "split", "2027-01-01", true, q.id));
    }
    const { items } = await run<FxSearch>("search", { quoteIds: ids });
    const draft: FxDraft = {
      id: randomUUID(),
      version: 0,
      shortReason: "汇率调整",
      reason: "customer evidence 25",
      rate: "6.5",
      startsOn: "2027-01-01",
      lines: items
        .filter((x) => x.revisionId === f.r.revisionId)
        .map((o) => ({
          quoteId: o.quoteId,
          revisionId: o.revisionId,
          priceVersionId: o.priceVersionId,
          version: o.version,
          brandVersion: o.brandVersion,
          originHash: o.originHash,
          previousId: o.previous.id,
          delta: "0.45",
          confirmed: "28.55",
          confirmedOn: "2026-10-02",
          evidence: "Agreement No. 1",
          ack: true,
        })),
    };
    assert.equal(draft.lines.length, 50);
    const small = { ...draft, lines: draft.lines.filter((l) => l.quoteId === ids[0]) };
    await assert.rejects(preview({ ...draft, lines: [...draft.lines, { ...small.lines[0], quoteId: f.q.id }] }), /25/);
    const c = await f.pool.connect();
    try {
      const read = (d: FxDraft) => measured(c, (p) => previewBatch(p, f.actor, d));
      await read(small);
      const single = await read(small);
      const all = await read(draft);
      assert.equal(single.value.orders.length, 1);
      assert.equal(all.value.orders.length, 25);
      assert.ok(all.queries <= single.queries + 1, `expected set reads, got ${single.queries} vs ${all.queries}`);
      assert.ok(all.value.publicPreview.orders.every((o) => o.delta === "-45" && !o.reason && o.lines.length === 2));
      t.diagnostic(
        `1 quote / 2 plans: ${single.queries} SQL in ${single.ms}ms; 25 quotes / 50 plans / 50 colors: ${all.queries} SQL in ${all.ms}ms`,
      );
      const body = {
        draft,
        selected: orders.slice(0, 24),
        requestId: randomUUID(),
        fingerprint: all.value.publicPreview.fingerprint,
      };
      await c.query("BEGIN");
      await c.query("SELECT id FROM quote_center_quotes WHERE id=$1 FOR UPDATE", [ids[0]]);
      const start = performance.now();
      const pending = Promise.all([run<FxSave>("publish", body), run<FxSave>("publish", body)]);
      await c.query("SELECT pg_sleep(0.1)");
      await c.query("ROLLBACK");
      const results = await pending;
      assert.equal(results.filter((x) => x.replayed).length, 1);
      assert.equal(results[0].batchId, results[1].batchId);
      assert.equal(results[0].updated, 24);
      t.diagnostic(`Concurrent submit and receipt with a 100ms hold: ${Math.round(performance.now() - start)}ms`);
      const scan = () => measured(c, (p) => queue(p, f.actor));
      const first = await scan(),
        second = await scan();
      assert.deepEqual(second.value, first.value);
      assert.equal(first.value.length, 1);
      assert.equal(first.value[0].id, orders[24]);
      assert.equal(first.value[0].status, "本次未选");
      assert.equal(first.value[0].delta, "-45");
      t.diagnostic(
        `Catch-up: ${first.queries} SQL in ${first.ms}ms; second scan ${second.queries} SQL in ${second.ms}ms`,
      );
      assert.equal((await line(orders[24]))[1].salePrice, "29");
      assert.equal((await line(orders[0]))[1].salePrice, "28.55");
      await assert.rejects(run("publish", { ...body, selected: orders }), /同一请求/);
      assert.equal((await c.query("SELECT count(*)::int AS n FROM quote_fx_batches")).rows[0].n, 1);
      assert.equal(
        (await c.query("SELECT count(*)::int AS n FROM quote_fx_prices WHERE event_id IS NOT NULL")).rows[0].n,
        50,
      );
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  },
);

test("simultaneous first adoption returns a single commercial version and rejects reuse with a different payload", async (t) => {
  const f = await ledgerFixture(t);
  const { actor, pool, order, q, r, pv } = f;
  const { draft, preview, publish } = ledgerOperations(f);
  const d = await draft("6.5", "2027-01-01", "28.55");
  const priceId = (await preview(d)).changes[0].after.id;
  await publish(d, []);
  const id = await order(r, 40, 60, 0, "2027-01-01", false);
  const selection = { kind: "quote", quoteId: q.id, revisionId: r.revisionId, priceVersionId: pv.id, priceId };
  const { fingerprint } = await previewOrderBusinessSource(pool, actor, id, selection);
  const body = { selection, fingerprint, expectedVersion: 0, reason: "Synchronized adoption", requestId: randomUUID() };
  const submit = () => adoptOrderBusinessSource(pool, actor, id, body);
  const results = await Promise.all([submit(), submit()]);
  assert.equal(results[0].commercialVersionId, results[1].commercialVersionId);
  assert.equal(results.filter((x) => x.replayed).length, 1);
  await assert.rejects(adoptOrderBusinessSource(pool, actor, id, { ...body, reason: "Changed" }), { status: 409 });
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM quote_fx_adoptions")).rows[0].n, 2);
});

test("an unavailable confirmation stays visible but unselectable and revocation invalidates an old preview", async (t) => {
  const f = await ledgerFixture(t);
  const q = structuredClone(f.q);
  q.id = "unconfirmed-quote";
  q.quoteCode = "SYNTHETIC-WAIT";
  q.activeEstimateCost = null;
  q.estimateCostHistory = [];
  q.revisions.forEach((r) =>
    r.priceVersions.forEach((p) => {
      p.confirmation = null;
    }),
  );
  await f.repo.create(quoteSnapshotFromBrowser(q));
  const { draft, preview, run } = ledgerOperations(f);
  const candidates = await run<FxSearch>("search", { quoteIds: [q.id] });
  assert.equal(candidates.items.length, 0);
  assert.equal(candidates.unavailable.length, 4);
  assert.ok(candidates.unavailable.every((x) => x.reason === "待客人确认价" && !Object.hasOwn(x, "previous")));
  const d = await draft("6.50", "2027-01-01", "28.55");
  const requestId = randomUUID(),
    fingerprint = (await preview(d)).fingerprint;
  await f.pool.query("DELETE FROM app_role_permissions WHERE role_id='price-test' AND permission_key='quote.confirm'");
  await assert.rejects(run("publish", { draft: d, selected: [], fingerprint, requestId }), { status: 403 });
  assert.equal((await f.pool.query("SELECT 1 FROM quote_fx_batches")).rowCount, 0);
});
