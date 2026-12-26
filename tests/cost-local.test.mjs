import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { Ledger } from "../tools/cost/ledger.ts";
import { localServer } from "../tools/cost/local.ts";
import { localReader } from "../tools/cost/connector.ts";
import { summarize } from "../server/cost/model.ts";
const fixture = () => ({
  schema: 1,
  contracts: [
    {
      order: {
        id: "1",
        BillNo: "T1",
        InsideOrderNo: "S-A(01)",
        GoodsDesc: "S",
        Num: "100",
        QtyUnit: "件",
        Status: "生效",
      },
      colors: [{ BillNo: "T1", SizeNum: "100" }],
      materials: [],
      shipments: [
        {
          id: "10",
          ExpContractNo: "T1",
          GoodsNo: "S",
          insideorderno: "S-A(01)",
          billno: "G1",
          Num: "95",
          QtyUnit: "件",
        },
      ],
    },
  ],
  purchases: [],
});
function directory(t) {
  const folder = mkdtempSync(join(tmpdir(), "cost-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}
test("cost • append-only local short confirmation and reversal survive reopening", (t) => {
  const path = join(directory(t), "sample.sqlite");
  const one = new Ledger(path);
  const a = one.sync(fixture(), "S-A");
  assert.throws(() => one.decide(a.id, "1", true, " "));
  const b = one.decide(a.id, "1", true, "参考单据");
  assert.throws(() => one.decide(a.id, "1", true, "重复提交"));
  one.close();
  const two = new Ledger(path);
  assert.equal(summarize(two.get(a.id).contracts).quantity, 100);
  assert.equal(summarize(two.get(b.id).contracts).quantity, 95);
  const c = two.sync(fixture(), "S");
  assert.equal(summarize(c.contracts).quantity, 95);
  const d = two.decide(c.id, "1", false, "待发货");
  assert.equal(summarize(d.contracts).quantity, 100);
  assert.equal(two.list().length, 4);
  assert.throws(() => two.sync(fixture(), "S-AB"));
  two.close();
});
test("cost • isolated reader rejects errors and truncated output, withholds raw diagnostics", async (t) => {
  const dir = directory(t);
  const set = (text, code = 0) =>
    writeFileSync(
      join(dir, "reader"),
      "#!/bin/sh\ncat >/dev/null\nprintf '%s\\n' '" +
        text +
        "'\nexit " +
        code +
        "\n",
      { mode: 0o700 },
    );
  const read = localReader(dir);
  set('{"error":"network","stage":"6086979","private":"sensitive"}');
  await assert.rejects(
    read("S", () => {}),
    /中断.*6086979/,
  );
  set('{"error":"sensitive","stage":"sensitive"}');
  await assert.rejects(
    read("S", () => {}),
    (err) => !err.message.includes("sensitive"),
  );
  set('{"result":{}}', 1);
  await assert.rejects(read("S", () => {}));
  set(JSON.stringify({ result: fixture() }));
  await assert.rejects(
    read("S", () => {}),
    /双口径采集/,
  );
  const updated = {
    ...fixture(),
    schema: 2,
    issues: [],
    labor: [],
    freight: [],
  };
  set('{"done":1,"total":1}\n' + JSON.stringify({ result: updated }));
  let progress;
  assert.deepEqual(
    await read("S", (p) => {
      progress = p;
    }),
    updated,
  );
  assert.deepEqual(progress, { done: 1, total: 1 });
});
test("cost • only same-origin, single writer, failed refresh retains history and six export sheets", async (t) => {
  const db = new Ledger(":memory:");
  let done;
  const app = localServer(
    db,
    async (style, progress) => {
      if (style === "X") throw new Error("sensitive");
      progress({ done: 0, total: 1 });
      return new Promise((resolve) => {
        done = resolve;
      });
    },
    new Map(),
  );
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.closeAllConnections();
    app.close();
    db.close();
  });
  const origin = "http://127.0.0.1:" + app.address().port;
  const headers = {
    "x-weaveops-cost": "1",
    "content-type": "application/json",
    origin,
  };
  const post = (path, data, h = headers) =>
    fetch(origin + path, {
      method: "POST",
      body: JSON.stringify(data),
      headers: h,
    });
  assert.equal((await fetch(origin + "/history")).status, 403);
  const search = async (q) => fetch(origin + "/search?q=" + q, { headers });
  assert.equal((await fetch(origin + "/search?q=S")).status, 403);
  assert.equal((await search("S&q=x")).status, 400);
  assert.deepEqual(await (await search("S")).json(), { matches: [] });
  assert.equal(done, undefined);
  assert.equal(
    (
      await post(
        "/sync",
        { style: "S" },
        { ...headers, origin: "https://unrelated.invalid" },
      )
    ).status,
    403,
  );
  assert.equal((await post("/sync", { style: "S\nA" })).status, 422);
  const sync = post("/sync", { style: "S" });
  while (!done) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await post("/sync", { style: "S" })).status, 409);
  done(fixture());
  const { report } = await (await sync).json();
  const err = await post("/sync", { style: "X" });
  assert.equal(err.status, 500);
  assert.doesNotMatch(await err.text(), /sensitive/);
  assert.equal(db.list().length, 1);
  const resp = await post("/decision", {
    id: report.id,
    contractId: "1",
    reason: "=10+20",
    confirmed: true,
  });
  const after = await resp.json();
  assert.equal(after.history.length, 2);
  assert.deepEqual(await (await search("s%2Fa")).json(), {
    matches: [{ style: "S", factory: "S-A(01)", factories: 1, quantity: 100 }],
  });
  for (const factory of ["S-WRONG", "S-A(01)"]) {
    done = undefined;
    const retry = post("/sync", { style: "S", factory });
    while (!done) await new Promise((resolve) => setTimeout(resolve, 5));
    done(fixture());
    assert.equal((await retry).status, factory === "S-WRONG" ? 422 : 200);
  }
  assert.equal(db.list().length, 3);
  const data = await fetch(origin + "/export/" + after.report.id, { headers });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await data.arrayBuffer());
  assert.equal(workbook.worksheets.length, 6);
  assert.equal(workbook.worksheets[0].getCell("E4").value, 95);
  assert.equal(workbook.worksheets[2].getCell("J4").value, "=10+20");
  assert.equal(workbook.worksheets[2].getCell("J4").formula, undefined);
  assert.equal(workbook.worksheets[0].getCell("F4").value, "待核");
});
