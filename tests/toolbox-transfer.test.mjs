import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../public/toolbox-kit/transfer.js", import.meta.url), "utf8");

function fixture(request) {
  const window = {};
  const deskClient = { active: () => true, request };
  const timers = new Set();
  runInNewContext(source, {
    window, deskClient,
    setTimeout(fn, ms) {
      if (ms < 8000) queueMicrotask(fn); // skip retry backoff
      else timers.add(fn);
      return fn;
    },
    clearTimeout(id) { timers.delete(id); },
  });
  const transfer = window.deskTransfer;
  const file = new Blob(["12345678"]);
  const tx = { files: [file] };
  const item = { id: "part", pos: 0, size: file.size, received: 0, status: "open" };
  const data = { id: "batch", files: [item], chunk: 4 };
  const states = [];
  function render(current, slow) {
    states.push(transfer.view(current, String, render, slow));
  }
  render(tx);
  transfer.begin(tx, data);
  return { transfer, tx, item, file, data, states, timers, render, deskClient };
}

test("preparation and stall notices never advance bytes, partial sends are not receipts", async () => {
  let current;
  const f = fixture(async (path, init, onBytes) => {
    const start = current;
    onBytes(2);
    onBytes(2);
    onBytes(9);
    assert.equal(f.tx.done, start);
    assert.match(f.states.at(-1), new RegExp("value=\"" + (start + 2) + "\""));
    const count = f.states.length;
    [...f.timers][0]();
    assert.equal(f.states.length, count + 1);
    assert.match(f.states.at(-1), /发送暂无进展/);
    assert.match(f.states.at(-1), new RegExp("value=\"" + (start + 2) + "\""));
    onBytes(init.body.size);
    assert.match(f.states.at(-1), /等待 WeaveOps 确认接收/);
    current += init.body.size;
    return Response.json({ received: current, status: current === 8 ? "ready" : "open" });
  });
  current = 0;
  assert.doesNotMatch(f.states[0], /0 B|progress|%/);
  await f.transfer.send(f.tx, f.item, f.file, assert.fail, f.render);
  f.transfer.finish(f.tx);
  assert.equal(f.tx.count, 1);
  assert.equal(f.tx.done, 8);
  assert.equal(f.timers.size, 0);
});

test("after an uncertain transfer, only a confirmed unchanged offset permits sending that part again", async () => {
  const calls = [];
  const f = fixture(async (path, init, onBytes) => {
    calls.push(path);
    onBytes(init.body.size);
    if (calls.length === 1) throw Error("offline");
    return Response.json(path.endsWith("=0") ? { received: 4, status: "open" } : { received: 8, status: "ready" });
  });
  await f.transfer.send(f.tx, f.item, f.file, async path => {
    calls.push(path);
    return { id: f.tx.id, entries: [{ ...f.item }] };
  }, f.render);
  const chunk = "batches/batch/files/part?offset=";
  assert.deepEqual(calls, [chunk + 0, "batches/batch?files=1", chunk + 0, chunk + 4]);
  assert.equal(f.tx.done, 8);
  assert.ok(f.states.every(html => !html.includes("value=\"12\"")));
});

test("denied requests, foreign receipts, bad offsets and changed manifests cannot complete the upload", async () => {
  for (const kind of ["denied", "foreign", "offset"]) {
    let sent = 0;
    const f = fixture(async () => {
      sent++;
      if (kind === "denied") return Response.json({ error: "denied" }, { status: 403 });
      if (kind === "foreign") throw Error("offline");
      return Response.json({ status: "ready", received: 9 });
    });
    const read = async () => {
      assert.equal(kind, "foreign");
      return { id: "different", entries: [{ ...f.item, received: 8, status: "ready" }] };
    };
    await assert.rejects(f.transfer.send(f.tx, f.item, f.file, read, f.render), /denied|连接中断|接收进度异常/);
    assert.equal(sent, 1);
    assert.equal(f.tx.done, 0);
    assert.throws(() => f.transfer.finish(f.tx));
    assert.throws(() => f.transfer.begin(f.tx, { ...f.data, id: "different" }));
  }
});
