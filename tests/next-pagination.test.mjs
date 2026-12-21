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
      key === "cargo" ? cargo : await read(key, offset, options.signal);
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
