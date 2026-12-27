import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:net";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nextCostReader } from "../tools/cost/connector.ts";

test(
  "cost • socket sends only the normalized style; incomplete or rejected data stays private",
  {
    skip: process.platform === "win32",
  },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), "cost-"));
    const path = join(root, "r.sock");
    let count = 0;
    const messages = [
      '{"result":{"schema":2}}\n',
      '{"done":0,"total":3}\n{"result":{"schema":2}}\n',
      '{"result":{"schema":2}}',
      '{"error":"busy","stage":"secret"}\n',
      '{"error":"paused"}\n',
      '{"result":{"schema":2}}\n{"result":{"schema":2}}\n',
    ];
    const service = createServer({ allowHalfOpen: true }, (socket) => {
      let request = "";
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => (request += chunk));
      socket.on("end", () => {
        assert.deepEqual(JSON.parse(request), { style: count === 0 ? "T\\123" : "T/1" });
        const response = messages[count++];
        socket.write(response.slice(0, 4));
        socket.end(response.slice(4));
      });
    });
    t.after(async () => {
      await new Promise((done) => service.close(done));
      rmSync(root, { recursive: true, force: true });
    });
    service.listen(path);
    await once(service, "listening");
    const read = nextCostReader(path);
    await assert.rejects(read("X\nY", () => {}));
    assert.deepEqual(await read(" t\\123 ", () => {}), { schema: 2 });
    const updates = [];
    const sync = () => read(" t/1 ", (p) => updates.push(p));
    assert.deepEqual(await sync(), { schema: 2 });
    assert.deepEqual(updates, [{ done: 0, total: 3 }]);
    await assert.rejects(sync());
    await assert.rejects(
      sync(),
      (err) => err.message.includes("稍后") && !err.message.includes("secret"),
    );
    await assert.rejects(sync(), /暂停/);
    await assert.rejects(sync());
    assert.equal(count, messages.length);
  },
);
