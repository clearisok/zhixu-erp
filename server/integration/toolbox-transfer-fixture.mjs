import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { withDeskBrowser } from "./next-desk-browser.mjs";

const MiB = 1024 * 1024;
const tasks = "/api/v1/toolbox/tasks/";

// Loopback only. Forward the unmodified file body to the real isolated stack.
// Measure incoming bytes independently of any progress displayed by the browser.
async function relay(t, target, state) {
  const host = new URL(target);
  assert.equal(host.hostname, "127.0.0.1");
  const server = createServer((req, res) => {
    const { method, url } = req;
    const headers = { ...req.headers, host: host.host };
    if (headers.origin === origin) headers.origin = target;
    const batch = method === "POST" && url === tasks + "batches";
    const file = method === "POST" && url.startsWith(tasks + "batches/") && url.includes("/files/");
    if (batch) state.manifests++;
    if (method === "GET" && url.endsWith("?files=1")) {
      state.lookups++;
      if (state.rejectLookups) {
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "test_offline" }));
        return;
      }
    }
    if (file) {
      state.offsets.push(Number(new URL(url, target).searchParams.get("offset")));
      req.on("data", bytes => { state.bytes += bytes.length; });
    }
    const forward = request({ hostname: host.hostname, port: host.port, path: url, headers, method }, async reply => {
      if (batch) await wait(state.prepare);
      if (file) {
        state.receipts++;
        await wait(state.delay);
        if (state.drop) {
          state.drop--;
          // A close before response headers on a reused socket can be
          // replayed by Chrome below JS. Truncate the response mid-body
          // instead, so this exercises the application's recovery path.
          reply.resume();
          res.writeHead(200, { "Content-Type": "application/json", "Content-Length": "32" });
          res.write("{");
          await wait(50);
          res.destroy();
          return;
        }
      }
      if (res.destroyed) return reply.resume();
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    forward.on("error", () => res.destroy());
    req.pipe(forward);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  t.after(() => { server.close(); server.closeAllConnections(); });
  return origin;
}

export async function exerciseTransfer(t, f, tools, ledger) {
  const state = { bytes: 0, offsets: [], receipts: 0, prepare: 1000, delay: 10400, drop: 0,
    manifests: 0, lookups: 0, rejectLookups: false };
  const origin = await relay(t, f.origin, state);
  const pdf = await readFile(join(tools.base, "contract.pdf"));
  const padded = (name, size) => writeFile(join(tools.base, name),
    Buffer.concat([pdf, Buffer.alloc(size - pdf.length, 32)]));
  await padded("sample-2m.pdf", 2 * MiB);
  await padded("small.pdf", 256 * 1024);
  await padded("medium.pdf", 1536 * 1024);
  await padded("large.pdf", 5 * MiB);
  await withDeskBrowser(t, { ...f, origin }, async ({ login, visit, command, evaluate, until, has, screen, errors }) => {
    const size = width => command("Emulation.setDeviceMetricsOverride", {
      width, height: width < 600 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 600,
    });
    const select = async (...files) => {
      const { root } = await command("DOM.getDocument");
      const { nodeId } = await command("DOM.querySelector", { nodeId: root.nodeId, selector: "#files" });
      await command("DOM.setFileInputFiles", { nodeId, files: files.map(file => join(tools.base, file)) });
    };
    const rate = uploadThroughput => command("Network.emulateNetworkConditions", {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput,
    });
    await size(1366);
    await login("finance");
    await visit("/toolbox/upload");
    await has("艾诺科已连接");
    await rate(320 * 1024);
    const status = "document.querySelector('#transferStatus')";
    const progress = status + ".querySelector('progress')";
    const finished = () => until(status + ".hidden", "server confirmation");
    const start = performance.now();
    const sample = async name => {
      const { ui, sent } = await evaluate("({ ui: " + status + ".innerText, sent: " + progress + "?.value ?? null })");
      t.diagnostic(JSON.stringify({ name, ms: Math.round(performance.now() - start), sent,
        bytesAtRelay: state.bytes, receipts: state.receipts, ui }));
      await screen(name);
      return { ui, sent };
    };
    await select("sample-2m.pdf");
    await has("正在准备上传");
    const prepare = await sample("prepare");
    assert.doesNotMatch(prepare.ui, /0 B|%/);
    assert.equal(prepare.sent, null);
    await until(progress + "?.value > 180000", "first upload progress");
    const early = await sample("sending");
    assert.ok(early.sent > 0 && early.sent < 2 * MiB && state.bytes > 0);
    await until(progress + "?.value > 1100000", "later upload progress");
    const middle = await sample("middle");
    assert.ok(middle.sent > early.sent && middle.sent < 2 * MiB);
    assert.ok(middle.ui.includes(Math.floor(middle.sent * 100 / (2 * MiB)) + "%"));
    assert.match(middle.ui, /尚未确认接收/);
    assert.equal(state.receipts, 0);
    await has("等待 WeaveOps 确认接收");
    const pending = await sample("waiting");
    assert.equal(pending.sent, 2 * MiB);
    assert.match(pending.ui, /浏览器已发送.*100%/);
    assert.match(pending.ui, /0 \/ 1 个文件/);
    await size(390);
    await has("仍在等待接收回执");
    const stalled = await sample("waiting-390");
    assert.equal(stalled.sent, pending.sent);
    assert.equal(state.receipts, 1);
    await finished();
    await has("WeaveOps 已接收");
    await screen("received-390");
    assert.deepEqual(state.offsets, [0]);
    assert.equal(state.bytes, 2 * MiB);

    state.prepare = 0;
    state.delay = 180;
    await select("small.pdf", "medium.pdf");
    await until(status + ".innerText.includes('1 / 2 个文件') && !" + status + ".hidden", "one of two acknowledged");
    const multi = await sample("multiple-390");
    assert.match(multi.ui, /已确认接收 256 KB/);
    assert.ok(multi.sent >= 256 * 1024 && multi.sent < 1792 * 1024);
    assert.equal(await evaluate(progress + ".max"), 1792 * 1024);
    await finished();
    assert.deepEqual(state.offsets, [0, 0, 0]);
    await has("后台识别、核对中");
    await screen("background-390");

    // Discard the response after the real first part landed. A GET must
    // recover 4 MiB and the second POST must only carry the missing 1 MiB.
    await size(1366);
    await rate(8 * MiB);
    state.drop = 1;
    const prior = state.bytes;
    await select("large.pdf");
    await has("正在核对接收位置");
    await sample("readback");
    await finished();
    assert.equal(state.lookups, 1);
    assert.deepEqual(state.offsets.slice(3), [0, 4 * MiB]);
    assert.equal(state.bytes - prior, 5 * MiB);

    // If even the readback is unavailable, only a manual continuation can
    // re-open the original manifest. Never resend the already accepted file.
    state.rejectLookups = true;
    state.drop = 1;
    await select("contract.pdf");
    await has("继续传输");
    await sample("interrupted");
    const previousBatch = await evaluate("location.hash");
    const requests = state.offsets.length;
    assert.equal(requests, 6);
    assert.equal(state.lookups, 4);
    state.rejectLookups = false;
    await evaluate("document.querySelector('#retryTransfer').click()");
    await finished();
    assert.equal(await evaluate("location.hash"), previousBatch);
    assert.equal(state.offsets.length, requests);
    assert.equal(state.manifests, 5);
    t.diagnostic(JSON.stringify({ offsets: state.offsets, lookups: state.lookups, manifests: state.manifests }));
    assert.deepEqual(await ledger(), []);
    assert.deepEqual(errors, []);
  });
}
