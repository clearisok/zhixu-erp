import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { api } from "./api.ts";
import { revision } from "./engine.ts";
import { sample } from "./sample.ts";

async function local(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "weaveops-planning-test-"));
  const file = join(dir, "isolated.sqlite");
  let app = api(file);
  const server = createServer((req, res) => app.handle(req, res));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    app.close();
    rmSync(dir, { recursive: true });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const origin = "http://127.0.0.1:" + addr.port;
  const headers = {
    origin,
    "x-planning": "1",
    "content-type": "application/json",
  };
  const post = (path: string, data: unknown) =>
    fetch(origin + "/api/" + path, {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    });
  const history = async () => {
    const r = await fetch(origin + "/api/history");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    return r.json();
  };
  function reopen(readOnly = false) {
    app.close();
    app = api(file, readOnly);
  }
  return { file, origin, headers, post, history, reopen };
}

async function error(response: Response, expected: number) {
  assert.equal(response.status, expected);
  const data = await response.json();
  assert.deepEqual(Object.keys(data), ["error"]);
  assert.ok(data.error.length > 0);
  assert.doesNotMatch(data.error, /\.sqlite|SELECT |INSERT |\/Users\//);
}

test("仅允许本机同源、JSON 和指定标识。其他方法及业务接口不可用", async (t) => {
  const { origin, headers, history } = await local(t);
  const save = origin + "/api/save";
  const body = JSON.stringify({ name: "检查", input: sample() });
  for (const h of [
    { ...headers, origin: "null" },
    { ...headers, origin: origin + "1" },
    { ...headers, "x-planning": "0" },
    { "x-planning": "1", "content-type": "application/json" },
  ])
    await error(await fetch(save, { method: "POST", headers: h, body }), 403);
  const badHost = await new Promise<number | undefined>((resolve, reject) => {
    request(
      origin + "/api/history",
      { headers: { host: "example.invalid" } },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    )
      .on("error", reject)
      .end();
  });
  assert.equal(badHost, 403);
  await error(
    await fetch(origin + "/api/history", {
      headers: { origin: "https://example.invalid" },
    }),
    403,
  );
  await error(await fetch(save), 405);
  await error(await fetch(origin + "/api/history", { method: "DELETE" }), 405);
  await error(await fetch(origin + "/api/v1/cargo"), 404);
  await error(
    await fetch(save, {
      method: "POST",
      headers: { ...headers, "content-type": "text/plain" },
      body,
    }),
    415,
  );
  await error(await fetch(save, { method: "POST", headers, body: "{" }), 400);
  assert.deepEqual(await history(), []);
});

test("试算从受限输入独立计算，无写入，异常后重新请求可恢复", async (t) => {
  const { post, history } = await local(t);
  const input = sample();
  await error(await post("save", { name: "  ", input }), 400);
  await error(
    await post("save", { name: "X", input, result: { revision: "外部伪造" } }),
    400,
  );
  await error(
    await post("save", { name: "X", input: { ...input, version: "OTHER" } }),
    400,
  );
  await error(
    await post("calculate", { input: { ...input, actor: "admin" } }),
    400,
  );
  await error(
    await post("calculate", { input: { ...input, events: [{ qty: "1000" }] } }),
    400,
  );
  await error(
    await post("calculate", { input: { ...input, groups: [null] } }),
    400,
  );
  const duplicated = { ...input, orders: [...input.orders, input.orders[0]] };
  await error(await post("save", { input: duplicated, name: "X" }), 422);
  const r = await post("calculate", { input });
  assert.equal(r.status, 200);
  const result = await r.json();
  assert.equal(result.summary[0].executed, 1700);
  assert.equal(result.revision, revision);
  assert.deepEqual(await history(), []);
});

test("本地行数、请求与日展开上限，超限不写入", async (t) => {
  const { post, history } = await local(t);
  const input = sample();
  for (const [field, size] of Object.entries({
    orders: 101,
    groups: 101,
    segments: 501,
    materials: 501,
    usage: 1001,
    events: 5001,
  })) {
    await error(
      await post("save", {
        name: "大批量",
        input: { ...input, [field]: Array(size).fill(null) },
      }),
      413,
    );
  }
  input.segments[0].qty = 1e9;
  await error(await post("save", { name: "超长排期", input }), 413);
  await error(
    await post("save", {
      name: "超大载荷",
      input: "x".repeat(4 * 1024 * 1024),
    }),
    413,
  );
  assert.deepEqual(await history(), []);
});

test("并发保存同名方案不覆盖。重开历史保留原快照、版本和时间，只读库禁止保存", async (t) => {
  const { file, post, history, reopen } = await local(t);
  // Optional properties set to undefined are absent from the actual HTTP request.
  const expected = JSON.parse(JSON.stringify(sample())) as ReturnType<
    typeof sample
  >;
  const confirmed = structuredClone(expected);
  confirmed.basis = "confirmed";
  const records = await Promise.all(
    [expected, confirmed].map(async (input) => {
      const r = await post("save", { name: " 同名 ", input });
      assert.equal(r.status, 200);
      const record = await r.json();
      assert.deepEqual(record.input, input);
      assert.equal(record.result.revision, revision);
      assert.equal(record.name, "同名");
      return record;
    }),
  );
  assert.notEqual(records[0].id, records[1].id);
  assert.equal(records[0].result.summary[0].executed, 1700);
  assert.equal(records[1].result.summary[0].executed, 900);
  const inspect = new DatabaseSync(file);
  try {
    const row = inspect
      .prepare("SELECT * FROM planning_scenarios WHERE id=?")
      .get(records[0].id)!;
    assert.equal(row.source_version, expected.version);
    assert.equal(row.revision, revision);
    assert.equal(row.calculated_at, records[0].result.time);
    assert.throws(
      () => inspect.exec("UPDATE planning_scenarios SET name='X'"),
      /append only/,
    );
    assert.throws(
      () => inspect.exec("DELETE FROM planning_scenarios"),
      /append only/,
    );
  } finally {
    inspect.close();
  }
  reopen(true);
  await error(await post("save", { name: "不可写", input: expected }), 403);
  assert.equal((await post("calculate", { input: confirmed })).status, 200);
  assert.deepEqual(
    await history(),
    records.sort((a, b) => b.id - a.id),
  );
});

test("独立库互不影响，写锁冲突保留原方案，释放锁后可保存", async (t) => {
  const one = await local(t),
    two = await local(t);
  const draft = { input: sample(), name: "新版本" };
  const first = await (await one.post("save", draft)).json();
  assert.deepEqual(await two.history(), []);
  const writer = new DatabaseSync(one.file);
  try {
    writer.exec("BEGIN IMMEDIATE");
    await error(await one.post("save", draft), 500);
    writer.exec("ROLLBACK");
  } finally {
    writer.close();
  }
  assert.deepEqual(await one.history(), [first]);
  assert.equal((await one.post("save", draft)).status, 200);
  assert.equal((await one.history()).length, 2);
});

test("导出只采用所选历史方案，缺失或重复版本明确报错", async (t) => {
  const { post, history } = await local(t);
  const input = sample();
  const a = await (await post("save", { input, name: "第一份" })).json();
  const b = await (await post("save", { input, name: "第二份" })).json();
  await error(await post("export", { input, ids: [a.id, a.id] }), 400);
  await error(await post("export", { input, ids: [b.id + 10] }), 404);
  const response = await post("export", { input, ids: [b.id] });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /spreadsheetml/);
  assert.match(response.headers.get("content-disposition") ?? "", /\.xlsx/);
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await response.arrayBuffer());
  assert.equal(book.worksheets.length, 6);
  assert.equal(book.worksheets[4].rowCount, 3);
  assert.equal(book.worksheets[4].getCell("A3").value, "第二份");
  assert.deepEqual(await history(), [b, a]);
});
test("历史按游标读取；孤立引用可以诊断但不可进入交互方案", async (t) => {
  const { origin, post, history } = await local(t);
  const input = sample();
  for (let i = 0; i < 10; i++)
    assert.equal((await post("save", { name: String(i), input })).status, 200);
  const first = await history();
  assert.equal(first.length, 8);
  const second = await (
    await fetch(origin + "/api/history?before=" + first.at(-1).id)
  ).json();
  assert.deepEqual(
    second.map((i: { name: string }) => i.name),
    ["1", "0"],
  );
  input.materials.pop();
  await error(await post("save", { name: "孤立", input }), 422);
  assert.equal((await post("calculate", { input })).status, 200);
});
test("12 · 减量与取消只释放新方案的共用库存，重开后旧分配和数量仍可追溯", async (t) => {
  const { post, history, reopen } = await local(t);
  const input = sample();
  for (const n of [6000, 5500, 0]) {
    input.orders[4].qty = n;
    input.segments[4].qty = n;
    const response = await post("save", { name: "洗标分配", input });
    assert.equal(response.status, 200);
    const entry = await response.json();
    assert.equal(entry.id, [6000, 5500, 0].indexOf(n) + 1);
    assert.equal(entry.input.orders[4].qty, n);
  }
  reopen(true);
  const saved = await history();
  assert.deepEqual(
    saved.map(
      (s: {
        input: ReturnType<typeof sample>;
        result: { summary: { executed: number }[] };
      }) => [s.input.orders[4].qty, s.result.summary[5].executed],
    ),
    [
      [0, 5000],
      [5500, 4500],
      [6000, 4000],
    ],
  );
});

test("演示追踪和需求沿用本地校验，只读且不保存方案", async (t) => {
  const { post, history } = await local(t);
  const input = sample();
  const body = { input, source: "materials", query: "q=FT2618" };
  const list = await post("demo", body);
  assert.equal(list.status, 200);
  const { items } = await list.json();
  assert.equal(items.length, 2);
  const query = new URLSearchParams({
    orderId: items[0].order,
    key: items[0].demand.key,
  }).toString();
  const detail = await post("demo", { input, source: "demand", query });
  assert.equal(detail.status, 200);
  assert.equal((await detail.json()).canEdit, false);
  await error(await post("demo", { ...body, source: "write" }), 400);
  await error(await post("demo", { ...body, write: true }), 400);
  await error(await post("demo", { ...body, query: "x".repeat(4097) }), 400);
  assert.deepEqual(await history(), []);
});
