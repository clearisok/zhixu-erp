import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { execFileSync } from "node:child_process";
import { X509Certificate, randomUUID, randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { connect } from "node:net";
import { roleServer, relay } from "../edge/relay.js";
import { edgeFixture } from "./edge-fixture.js";
import {
  connection,
  endpoint,
  leases,
  tailAddress,
  upload,
  transfer,
  Temporary,
} from "../edge/network.js";
import { hash } from "../ainuoke-source/contract.js";
import { digest } from "../ainuoke-source/edge-policy.js";
import { makePacket } from "../edge/batch.js";

function certificates(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "edge-keys-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const openssl = (...args: string[]) =>
    execFileSync("openssl", args, { cwd, stdio: "ignore" });
  const bytes = (name: string) => readFileSync(join(cwd, name));
  openssl(
    "req",
    "-new",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-keyout",
    "ca.key",
    "-out",
    "ca.crt",
    "-subj",
    "/CN=edge-test-ca",
  );
  function issue(name: string, serial: string, server = false) {
    const cn = server ? "edge-receiver.invalid" : name;
    writeFileSync(
      join(cwd, "ext"),
      "basicConstraints=CA:FALSE\nsubjectAltName=DNS:" +
        cn +
        "\nextendedKeyUsage=" +
        (server ? "serverAuth" : "clientAuth"),
    );
    openssl(
      "req",
      "-new",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      name + ".key",
      "-out",
      name + ".csr",
      "-subj",
      "/CN=" + cn,
    );
    openssl(
      "x509",
      "-req",
      "-in",
      name + ".csr",
      "-CA",
      "ca.crt",
      "-CAkey",
      "ca.key",
      "-set_serial",
      serial,
      "-days",
      "1",
      "-out",
      name + ".crt",
      "-extfile",
      "ext",
    );
    const cert = bytes(name + ".crt");
    return {
      identity: { cert, key: bytes(name + ".key"), ca: bytes("ca.crt") },
      pin: digest(new X509Certificate(cert).raw),
    };
  }
  return {
    server: issue("server", "1", true),
    client: issue("client", "2"),
    personal: issue("personal", "3"),
    unknown: issue("unknown", "4"),
  };
}
test("TLS pinning, exclusive renewal, resumable chunks, role checks, lease revocation", async (t) => {
  const keys = certificates(t);
  const f = await edgeFixture(t);
  const grant = f.grant;
  const id = randomUUID();
  const enrol = { id, epoch: grant.epoch, pin: hash(grant), now: Date.now() };
  let enabled = true;
  const owner = leases(grant, { public: id }, async () => assert(enabled));
  const push = upload(grant, f.publicKey, f.send);
  const address = "127.0.0.1";
  const server = endpoint(
    keys.server.identity,
    address,
    { public: keys.client.pin, personal: keys.personal.pin },
    async (role, path, data) => {
      if (path === "/lease") return owner.renew(role, data);
      await owner.fence(role);
      return push(path, data);
    },
  );
  server.listen(0, address);
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const info = server.address();
  assert(info && typeof info !== "string");
  function client(
    identity: typeof keys.client.identity,
    pin = keys.server.pin,
  ) {
    const c = connection(
      identity,
      address,
      (info as { port: number }).port,
      pin,
    );
    t.after(() => c.close());
    return c.post;
  }
  const post = client(keys.client.identity);
  await assert.rejects(post("/begin", {}), /rejected/);
  await assert.rejects(
    client(keys.unknown.identity)("/lease", enrol),
    /rejected/,
  );
  await assert.rejects(
    client(keys.client.identity, keys.personal.pin)("/lease", enrol),
    /security/,
  );
  await assert.rejects(
    client(keys.personal.identity)("/begin", {}),
    /rejected/,
  );
  await assert.rejects(
    post("/lease", { ...enrol, id: randomUUID() }),
    /rejected/,
  );
  await assert.rejects(post("/lease", { ...enrol, epoch: 0 }), /rejected/);
  const lease = (await post("/lease", enrol)) as {
    until: number;
    issued: number;
  };
  assert.equal(lease.until - lease.issued, 90000);
  await assert.rejects(post("/unapproved", {}), /rejected/);
  const jobs = Array.from({ length: 10001 }, () =>
    randomBytes(80).toString("base64"),
  );
  const packet = await makePacket(
    { channel: "schedule", pointer: Buffer.from(JSON.stringify(jobs)) },
    grant,
    f.privateKey,
    1,
    null,
    null,
  );
  let received = 0;
  const resume = upload(grant, f.publicKey, async (p) => {
    received++;
    assert.deepEqual(p.data, packet.data);
    return {
      id: p.head.id,
      seq: p.head.seq,
      hash: hash(p.head),
      state: "consumed",
    };
  });
  let count = 0;
  await assert.rejects(
    transfer(async (path, data) => {
      const result = await resume(path, data);
      if (path === "/chunk" && ++count === 1) throw new Temporary("down");
      return result;
    }, packet),
    /down/,
  );
  await transfer(async (path, data) => {
    if (path === "/chunk") assert.notEqual((data as { part: number }).part, 0);
    return resume(path, data);
  }, packet);
  assert.equal(received, 1);
  const writer = f.writer(f.box((packet) => transfer(post, packet)));
  await writer.defer(Date.now() + 10000, "temporary");
  assert((await f.remote.deferredUntil()) > 0);
  enabled = false;
  await assert.rejects(post("/lease", enrol), /rejected/);
  await assert.rejects(post("/begin", {}), /rejected/);
  for (const host of [
    "localhost",
    "0.0.0.0",
    "10.0.0.1",
    "100.128.0.1",
    "[::1]",
    "100.12.3.4",
  ])
    assert.throws(() => tailAddress(host));
  assert.equal(tailAddress("100.80.1.1"), "100.80.1.1");
});

test(
  "a local caller may finish sending before the delayed reply, including refusals",
  { timeout: 10000 },
  async (t) => {
    const folder = mkdtempSync(join(tmpdir(), "r-"));
    const name =
      process.platform === "win32"
        ? "\\\\.\\pipe\\next-" + randomUUID()
        : join(folder, "r");
    const host = relay("public", async () => {});
    const server = roleServer(host);
    t.after(() => {
      host.cancel();
      server.close();
      rmSync(folder, { recursive: true, force: true });
    });
    server.listen(name);
    await once(server, "listening");
    async function call(body: string) {
      const client = connect(name);
      const chunks: Buffer[] = [];
      client.on("data", (chunk) => chunks.push(chunk));
      const closed = once(client, "close");
      client.end(body);
      await closed;
      return Buffer.concat(chunks).toString();
    }
    // Python sends the complete JSON body, shuts down only SHUT_WR, then
    // waits for one line and EOF. Even a denial must return valid JSON.
    assert.equal(
      await call('{"action":"upload"}'),
      '{"error":"unavailable"}\n',
    );
    const reply = call('{"action":"cost","style":"SYN-1"}');
    const job = await host.poll(3000);
    assert(job);
    assert.deepEqual(job.input, { action: "cost", style: "SYN-1" });
    assert.equal(await host.poll(0), null);
    const result = { lines: [{ value: "合成" }] };
    assert.deepEqual(await host.reply({ id: job.id, result }), {
      accepted: true,
    });
    assert.equal(await reply, JSON.stringify(result) + "\n");
    assert.deepEqual(await host.reply({ id: job.id, result }), {
      accepted: false,
    });
  },
);

test("only an undispatched login can receive a retryable busy reply", { timeout: 10000 }, async t => {
  const folder = mkdtempSync(join(tmpdir(), "r-"));
  const name = process.platform === "win32" ? "\\\\.\\pipe\\next-" + randomUUID() : join(folder, "r");
  const host = relay("personal", async () => {});
  const server = roleServer(host);
  t.after(() => {
    host.cancel();
    server.close();
    rmSync(folder, { recursive: true, force: true });
  });
  server.listen(name);
  await once(server, "listening");
  async function login() {
    const client = connect(name);
    const chunks: Buffer[] = [];
    client.on("data", chunk => chunks.push(chunk));
    const closed = once(client, "close");
    client.end(JSON.stringify({ actor: randomUUID(), generation: randomUUID(), action: "login",
      username: "synthetic", password: "offline-only" }));
    await closed;
    return JSON.parse(Buffer.concat(chunks).toString());
  }
  const first = login();
  const job = await host.poll(3000);
  assert(job);
  assert.deepEqual(await login(), { error: "login_busy" });
  assert.equal(await host.poll(0), null);
  await host.reply({ id: job.id, result: { error: "login_busy" } });
  assert.deepEqual(await first, { error: "unavailable" });
});
