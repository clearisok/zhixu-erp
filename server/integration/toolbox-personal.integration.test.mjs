import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { toolOperation } from "../personal-ainuoke/tool-port.ts";
import { isolatedTools, missing } from "./toolbox-personal-fixture.mjs";

test("fixed tool operations omit login, account management and unrelated actions", () => {
  for (const path of [
    "connect",
    "disconnect",
    "account",
    "/jobs",
    "../instructions",
    "batches/../jobs",
    "billing/prepare",
    "review?next=x",
    "jobs%2f",
    "instructions/#",
    "lookup?",
    "jobs/a".repeat(800),
  ]) {
    for (const method of ["GET", "POST"]) assert.equal(toolOperation(method, path), undefined);
  }
  assert.equal(toolOperation("POST", "instructions").id, "plan");
  assert.equal(toolOperation("POST", "review").needsAccount, true);
  assert.equal(toolOperation("GET", "batches").id, "upload");
  assert.equal(toolOperation("GET", "jobs/" + "e".repeat(32) + "/original").file, true);
});

test(
  "real engine, two vault identities, private batches, pause, change and forget",
  { skip: missing },
  async (t) => {
    const { socket, port, owner, advance } = await isolatedTools(t);
    function task(actor, revision, path, data, writes = false) {
      const body = data ? Buffer.from(JSON.stringify(data)) : undefined;
      return new Promise((resolve, reject) => {
        const q = request(
          {
            socketPath: socket,
            path: "/tasks/" + path,
            method: body ? "POST" : "GET",
            headers: {
              "X-Tool-Actor": actor,
              "X-Tool-Revision": revision,
              ...(writes ? { "X-Tool-Writes": "1" } : {}),
              ...(body
                ? { "Content-Length": body.length, "Content-Type": "application/json" }
                : {}),
            },
          },
          (res) => {
            let out = "";
            res.setEncoding("utf8");
            res.on("data", (part) => (out += part));
            res.on("end", () => {
              try {
                assert.doesNotMatch(out, /test-sample|sample-one|sample-two|jwtToken|sessionId/);
                resolve([res.statusCode, JSON.parse(out)]);
              } catch (e) {
                reject(e);
              }
            });
          },
        );
        q.on("error", reject);
        q.end(body);
      });
    }
    const a = randomUUID(),
      b = randomUUID();
    const bind = async (actor, username) =>
      port(actor, {
        action: "save",
        consent: true,
        username,
        password: randomUUID(),
        revision: (await port(actor, { action: "view" })).revision,
      });
    const lookup = (id, rev) => task(id, rev, "lookup", { kind: "contract", number: "M0000001" });
    assert.equal((await lookup(a, "none"))[0], 409);
    const first = await bind(a, "sample-one");
    assert.equal(first.connected, true);
    const second = await bind(b, "sample-two");
    assert.equal(second.connected, true);
    const ra = first.revision,
      rb = second.revision;
    assert.deepEqual(await lookup(a, ra), [200, { fixture: 1 }]);
    assert.deepEqual(await lookup(b, rb), [200, { fixture: 2 }]);
    assert.equal((await lookup(a, rb))[0], 409);
    const batch = {
      request_id: randomUUID(),
      kind: "auto",
      mode: "check",
      files: [{ name: "synthetic.pdf", size: 104 }],
    };
    const [code, created] = await task(a, ra, "batches", batch);
    assert.equal(code, 200);
    assert.equal(created.files.length, 1);
    assert.equal((await task(a, ra, "batches", batch))[1].id, created.id);
    assert.equal((await task(b, rb, "batches"))[1].total, 0);
    assert.notEqual((await task(b, rb, "batches/" + created.id))[0], 200);
    assert.equal((await task(a, ra, "batches/" + created.id + "/submit", {}))[0], 403);
    assert.equal((await task(a, ra, "review/draft", {}))[0], 403);
    // The account service remains authoritative if the site was enabled first.
    assert.equal((await task(a, ra, "review/draft", {}, true))[0], 403);
    assert.equal((await task(a, ra, "batches/" + created.id + "/submit", {}, true))[0], 403);
    assert.equal(
      (await task(a, ra, "batches", { ...batch, mode: "auto", exclusive: true }, true))[0],
      403,
    );
    assert.equal((await task(a, ra, "account", {}))[0], 403);
    const paused = await port(a, { action: "pause", revision: ra });
    assert.equal(paused.state, "paused");
    assert.equal((await lookup(a, ra))[0], 409);
    assert.equal((await port(a, { action: "auto" })).connected, false);
    assert.deepEqual(await lookup(b, rb), [200, { fixture: 2 }]);
    advance();
    const resumed = await port(a, { action: "resume", revision: paused.revision });
    assert.deepEqual(await lookup(a, resumed.revision), [200, { fixture: 1 }]);
    await owner.drop(a);
    advance();
    assert.equal((await lookup(a, resumed.revision))[0], 409);
    const renewed = await port(a, { action: "auto" });
    assert.ok(renewed.connected);
    assert.deepEqual(await lookup(a, renewed.revision), [200, { fixture: 1 }]);
    assert.equal((await port(a, { action: "forget", revision: renewed.revision })).state, "empty");
    assert.equal((await lookup(a, renewed.revision))[0], 409);
    assert.equal((await port(a, { action: "auto" })).state, "empty");
    assert.equal((await task(a, "none", "batches"))[1].total, 1);
  },
);
