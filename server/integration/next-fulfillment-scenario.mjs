import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { day } from "./next-fulfillment-fixture.mjs";

// Advance two orders through normal HTTP commands. A failed second allocation
// must leave even the first order untouched. Re-use IDs only for exact retries.
export async function dispatch({ request, primary, secondary, serve }) {
  const cargo = (command, status, origin) =>
    request("buyer", "cargo", command, status, origin);
  const ledger = (order) =>
    request("buyer", "cargo/orders/" + order + "/reconciliation");
  const line = async (order) =>
    (await ledger(order)).lines.find((l) => l.name === "缝线");
  const demand = (order, amount) => ({
    requestId: randomUUID(),
    action: "line",
    order,
    name: "缝线",
    variant: "涤纶线",
    supplier: "禾丰线业",
    unit: "套",
    supply: "自购",
    demand: amount,
    inbound: "",
  });
  const first = demand(primary, "100");
  for (const job of ["follow", "planner", "finance"])
    await request(job, "cargo", first, 403);
  const frozen = await serve("frozen");
  const paused = await cargo(first, 503, frozen);
  assert.equal(paused.error.code, "order_commands_frozen");
  assert.equal(await line(primary), undefined);
  const { id } = await cargo(first);
  const second = await cargo(demand(secondary, "60"));
  const items = async () =>
    Promise.all(
      [primary, secondary].map(async (order) => {
        const row = await line(order);
        return {
          line: row.id,
          version: row.version,
          amount: order === primary ? "100" : "60",
        };
      }),
    );
  const po = {
    action: "purchaseGroup",
    requestId: randomUUID(),
    date: day(-4),
    reference: "PO-5",
    note: "",
    items: await items(),
  };
  const stale = structuredClone(po);
  stale.items[1].version++;
  await cargo(stale, 409);
  for (const order of [primary, secondary]) {
    const row = await line(order);
    assert.equal(row.purchased, null);
    assert.equal(row.version, 1);
  }
  const response = await cargo(po);
  assert.deepEqual(await cargo(po), response);
  await cargo({ ...po, reference: "PO-CHANGED" }, 409);
  await cargo({ ...po, requestId: randomUUID(), items: await items() }, 409);
  for (const [order, key, amount] of [
    [primary, id, 100],
    [secondary, second.id, 60],
  ]) {
    const data = await ledger(order);
    const docs = data.documents.filter((d) => d.reference === po.reference);
    assert.deepEqual(
      docs.map((d) => [d.line, Number(d.amount)]),
      [[key, amount]],
    );
    assert.equal(Number((await line(order)).purchased), amount);
  }
  const save = async (action, amount, status) =>
    cargo(
      {
        id,
        action,
        amount,
        date: day(-3),
        reference: action + "-5",
        note: "",
        version: (await line(primary)).version,
        requestId: randomUUID(),
      },
      status,
    );
  await save("receive", "100");
  await save("issue", "101", 400);
  assert.equal(Number((await line(primary)).stock), 100);
  await save("issue", "100");
  const issue = (await ledger(primary)).documents.find(
    (d) => d.line === id && d.kind === "issue",
  );
  const ship = async (invoice, amount, status) =>
    cargo(
      {
        requestId: randomUUID(),
        action: "ship",
        note: "",
        invoice,
        mode: "陆运",
        departed: day(-2),
        eta: day(5),
        items: [
          {
            line: id,
            version: (await line(primary)).version,
            amount,
            issue: issue.id,
          },
        ],
      },
      status,
    );
  const part = await ship("P5-A", "60");
  await ship("P5-B", "41", 400);
  const rest = await ship("P5-B", "40");
  const arrive = (shipment, date) => ({
    action: "arrive",
    id: shipment,
    version: 1,
    lines: [id],
    date,
    requestId: randomUUID(),
  });
  const receipt = arrive(part.id, day(-1));
  await cargo(receipt);
  assert.deepEqual(await cargo(receipt), { id: part.id });
  await cargo({ ...receipt, requestId: randomUUID() }, 409);
  await cargo(arrive(rest.id, day(1)), 400);
  const row = await line(primary);
  assert.deepEqual(
    ["inbound", "outbound", "stock", "staged", "shipped", "arrived"].map((k) =>
      Number(row[k]),
    ),
    [100, 100, 0, 0, 100, 60],
  );
  assert.equal((await line(secondary)).inbound, null);
  return { id, finish: () => cargo(arrive(rest.id, day())) };
}
