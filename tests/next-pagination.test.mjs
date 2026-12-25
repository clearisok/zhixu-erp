import { test } from "node:test";
import assert from "node:assert/strict";
import { openWorkbook, load } from "../features/next-desk/data.ts";

const focus = "10000000-0000-4000-8000-000000000051";
const contract = { id: focus, attribution: { historicalDuplicate: false } };
const cargo = { lines: [], shipments: [], history: [], links: [] };
function page(key, offset, total, rows) {
  return {
    [key]:
      rows ??
      Array.from({ length: Math.min(50, total - offset) }, (_, i) => ({
        id: String(offset + i),
      })),
    page: { offset, total },
  };
}
function mock(t, read) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.cache, "no-store");
    const url = new URL(path, "http://localhost");
    const key = url.pathname.replace(/^\/api\/v1\//, "");
    assert.equal(
      options.headers?.["X-WeaveOps-View"],
      key === "sales-orders" ? "workbench" : undefined,
    );
    const offset = Number(url.searchParams.get("offset"));
    calls.push([key, offset]);
    const answer =
      key === "cargo"
        ? cargo
        : await read(
            key,
            offset,
            options.signal,
            Number(url.searchParams.get("limit")),
          );
    return answer instanceof Response ? answer : Response.json(answer);
  });
  return calls;
}
test("focus beyond page one does not move the cursor; retry resumes only failed pages", async (t) => {
  let offline = true;
  const calls = mock(t, (key, offset) => {
    if (key === "sales-orders/" + focus) return { salesOrder: contract };
    if (key === "quotes") return page("quotes", offset, 51);
    if (offset === 100 && offline) throw new Error("offline");
    return page(
      "salesOrders",
      offset,
      101,
      offset === 100 ? [contract] : undefined,
    );
  });
  const { first, finish } = await openWorkbook(
    new AbortController().signal,
    true,
    true,
    focus,
  );
  assert.equal(first.orders.length, 51);
  assert.deepEqual(first.orders.at(-1), contract);
  assert.deepEqual(first.partial, { orders: true, quotes: true });
  assert.ok(calls.every(([, offset]) => offset === 0));
  const interrupted = await finish();
  assert.deepEqual(interrupted.partial, { orders: true, quotes: false });
  assert.equal(interrupted.quotes.length, 51);
  assert.equal(interrupted.orders.length, 101);
  offline = false;
  const result = await finish();
  assert.equal(result.partial, undefined);
  assert.equal(result.orders.filter((o) => o.id === focus).length, 1);
  assert.deepEqual(
    calls.filter(([k]) => k === "sales-orders").map(([, o]) => o),
    [0, 50, 100, 100],
  );
  assert.equal(calls.filter(([k]) => k === "quotes").length, 2);
  assert.equal(calls.filter(([k]) => k === "cargo").length, 1);
  assert.equal(first.orders.length, 51);
});
test("quote-only and global search never read orders or publish partial search results", async (t) => {
  const calls = mock(t, (_, offset) =>
    offset ? new Response("", { status: 503 }) : page("quotes", 0, 51),
  );
  const signal = new AbortController().signal;
  const { first, finish } = await openWorkbook(signal, false, true, focus);
  assert.equal(first.quotes.length, 50);
  assert.deepEqual((await finish()).partial, { orders: false, quotes: true });
  await assert.rejects(load(signal, false, true), /全部记录/);
  assert.ok(calls.every(([k]) => k === "quotes"));
});
test("permission loss, invalid offsets, empty pages, changed totals and duplicates fail closed", async (t) => {
  let tail;
  mock(t, (_, offset) => (offset ? tail : page("salesOrders", 0, 51)));
  for (tail of [
    new Response("", { status: 403 }),
    new Response("", { status: 401 }),
    page("salesOrders", 50, 51, []),
    page("salesOrders", 50, 52),
    page("salesOrders", 0, 51),
    page("salesOrders", 50, 51, [{ id: "2" }]),
  ]) {
    const { finish } = await openWorkbook(
      new AbortController().signal,
      true,
      false,
    );
    await assert.rejects(finish);
  }
});
test("aborted tail cannot publish late results or advance to another page", async (t) => {
  const c = new AbortController();
  const calls = mock(t, (_, offset) => {
    if (offset) c.abort();
    return page("salesOrders", offset, 151);
  });
  const { finish } = await openWorkbook(c.signal, true, false, "2");
  await assert.rejects(finish, { name: "AbortError" });
  assert.deepEqual(calls, [
    ["cargo", 0],
    ["sales-orders", 0],
    ["sales-orders", 50],
  ]);
});
test("detail fallback never injects a duplicate or another contract", async (t) => {
  let salesOrder;
  mock(t, (key) =>
    key === "sales-orders" ? page("salesOrders", 0, 51) : { salesOrder },
  );
  for (salesOrder of [
    { ...contract, attribution: { historicalDuplicate: true } },
    { ...contract, id: "different" },
  ]) {
    const { first } = await openWorkbook(
      new AbortController().signal,
      true,
      false,
      focus,
    );
    assert.equal(first.orders.length, 50);
  }
});

const orderPage = (offset, total) =>
  page(
    "salesOrders",
    offset,
    total,
    Array.from({ length: Math.min(200, total - offset) }, (_, i) => ({
      id: String(offset + i),
    })),
  );

test("716 orders require two rounds, preserve ordering and never wait on quotes for ledgers", async (t) => {
  const pending = new Map();
  const calls = mock(t, (key, offset, signal, limit) => {
    assert.equal(key, "sales-orders");
    assert.equal(limit, 200);
    if (!offset) return orderPage(0, 716);
    return new Promise((resolve) => pending.set(offset, resolve));
  });
  const result = load(new AbortController().signal, true, false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([...pending.keys()], [200, 400, 600]);
  for (const offset of [600, 400, 200])
    pending.get(offset)(orderPage(offset, 716));
  const book = await result;
  assert.equal(calls.length, 5);
  assert.equal(book.partial, undefined);
  assert.deepEqual(
    book.orders.map((o) => o.id),
    Array.from({ length: 716 }, (_, i) => String(i)),
  );
  assert.deepEqual(book.quotes, []);
});

test("large complete reads cap order concurrency at three and still load authorized quotes", async (t) => {
  let active = 0,
    peak = 0;
  const calls = mock(t, async (key, offset, signal, limit) => {
    if (key === "quotes") {
      assert.equal(limit, 50);
      return page("quotes", offset, 51);
    }
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return orderPage(offset, 1401);
  });
  const book = await load(new AbortController().signal, true, true);
  assert.equal(peak, 3);
  assert.equal(book.orders.length, 1401);
  assert.equal(book.quotes.length, 51);
  assert.deepEqual(
    calls.filter(([key]) => key === "sales-orders").map(([, offset]) => offset),
    [0, 200, 400, 600, 800, 1000, 1200, 1400],
  );
});

test("full ledgers refuse missing, inconsistent or forbidden parallel pages", async (t) => {
  let broken;
  mock(t, (_, offset) => (offset === 400 ? broken : orderPage(offset, 716)));
  const duplicate = orderPage(400, 716);
  duplicate.salesOrders[0].id = "250";
  const short = orderPage(400, 716);
  short.salesOrders.pop();
  for (broken of [
    short,
    duplicate,
    orderPage(200, 716),
    orderPage(400, 717),
    { ...orderPage(400, 716), page: { total: 716 } },
    new Response("", { status: 401 }),
    new Response("", { status: 403 }),
    new Response("", { status: 503 }),
  ]) {
    await assert.rejects(
      load(new AbortController().signal, true, false),
      broken.status === 401 || broken.status === 403
        ? { status: broken.status }
        : /分页数据已变化|无法读取全部记录/,
    );
  }
});

test("leaving the ledger cancels the active requests without fetching another round", async (t) => {
  const controller = new AbortController();
  const calls = mock(t, (_, offset) => {
    if (offset === 400) controller.abort();
    return orderPage(offset, 1200);
  });
  await assert.rejects(load(controller.signal, true, false), {
    name: "AbortError",
  });
  assert.ok(calls.every(([, offset]) => offset < 800));
});
