import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { discovery } from "./edge-fixture.js";
import { orderCycle, orderKey, selectOrders } from "../edge/order-cycle.js";
import { previewCatalog } from "../ainuoke-source/catalog.js";
import { digest } from "../ainuoke-source/edge-policy.js";
import { atomic } from "../edge/files.js";
import { selectedConfig } from "./selected-source-fixture.js";
import { createSessionCollector } from "../ainuoke-source/session-collector.js";

test("only consumed scoped orders advance the private pass, restarts and the two independent gates", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "next-orders-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const d = await discovery(30),
    directory = await previewCatalog(d.bundle),
    keys = directory.rows.map(orderKey);
  const binding = digest("bound"),
    key = randomBytes(32),
    owner = createSessionCollector();
  t.after(() => owner.close());
  const plan = {
    version: 1 as const,
    binding,
    priority: [keys[7], keys[2]],
    verify: keys.slice(0, 29),
  };
  const bytes = Buffer.from(JSON.stringify(plan)),
    pin = digest(bytes);
  await atomic(join(dir, "order-plan.json"), bytes);
  let now = Date.now();
  const open = () =>
    orderCycle(
      dir,
      dir,
      binding,
      key,
      pin,
      () => now,
      async (_cfg, _owner, _window, contract) => ({
        contract,
        problem: "report_content_changed",
      }),
    );
  await assert.rejects(
    orderCycle(dir, dir, binding, key, digest("wrong")),
    /edge_order_plan/,
  );
  const batch = async () => {
    const c = await open();
    assert.ok((await c.wake()) <= now);
    return (await c.batch(
      selectedConfig,
      owner,
      { key: randomUUID(), directory },
      async () => {},
    ))!;
  };
  const apply = async () => {
    const c = await open();
    const orders = await batch(),
      value = { ...d, requestId: randomUUID(), orders };
    await c.confirm(value);
    await (await open()).confirm(value);
    now += 6000;
    return value;
  };
  const gate = async (phase: string, after: string) =>
    atomic(
      join(dir, "order-phase.json"),
      Buffer.from(JSON.stringify({ plan: pin, phase, after })),
    );
  assert.deepEqual(
    (await batch()).reads.map((r) => r.contract),
    ["SYN-SALES-8"],
  );
  assert.equal((await apply()).orders.reads[0].contract, "SYN-SALES-8");
  const first = await apply();
  assert.equal(first.orders.reads[0].contract, "SYN-SALES-3");
  await gate("automatic", first.requestId);
  assert.equal(await (await open()).wake(), Number.MAX_SAFE_INTEGER);
  await gate("verify", first.requestId);
  assert.equal(await (await open()).wake(), 0);
  assert.equal((await apply()).orders.reads.length, 25);
  const last = await apply();
  assert.equal(last.orders.reads.length, 4);
  await gate("automatic", first.requestId);
  assert.equal(await (await open()).wake(), Number.MAX_SAFE_INTEGER);
  await gate("automatic", last.requestId);
  assert.equal(await (await open()).wake(), 0);
  const extra = await apply();
  assert.equal(extra.orders.phase, "automatic");
  assert.deepEqual(
    extra.orders.reads.map((r) => r.contract),
    ["SYN-SALES-30"],
  );
  assert.ok((await (await open()).wake()) > now);
  assert.equal(
    (await readFile(join(dir, "orders.bin"))).includes(keys[7]),
    false,
  );
  const p = {
    phase: "automatic" as const,
    done: [],
    attempts: { [keys[1]]: new Date(now).toISOString() },
    due: 0,
  };
  const row = { ...directory.rows[1], contractDate: null };
  assert.equal(selectOrders([row], plan, p, now).due, now + 1800000);
  assert.equal(selectOrders([row], plan, p, now + 1800000).pending.length, 1);
});
