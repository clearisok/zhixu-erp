import { previewCatalog } from "../ainuoke-source/catalog.js";
import { validateOrderBatch } from "../ainuoke-source/next-order-batch.js";
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readdir, readFile, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { edgeFixture, syntheticGrant, discovery } from "./edge-fixture.js";
import { initialSchedule } from "../local-edition/next-schedule.js";
import { digest } from "../ainuoke-source/edge-policy.js";
import { makePacket, publication, type Packet } from "../edge/batch.js";
import { seal, unseal, storage } from "../edge/files.js";
import { flight } from "../edge/recovery.js";
import { ExpiredDirectory, pruneConfirmed } from "../edge/journal.js";
import { acknowledgement, consumed } from "../edge/consumption.js";

test("an offline directory survives a restart and an ACK lost after the pointer swap", async (t) => {
  const f = await edgeFixture(t);
  const next = await discovery();
  const a = f.writer(
    f.box(async () => {
      throw Error("offline");
    }),
  );
  await assert.rejects(a.directory.write(next), /offline/);
  assert.notEqual(
    (await f.remote.directory.load())?.value.requestId,
    next.requestId,
  );
  assert(
    !(await readFile(join(f.sender, "pending.bin"))).includes(next.requestId),
  );
  const lost = f.box(async (packet) => {
    await f.send(packet);
    throw Error("reply_lost");
  });
  await assert.rejects(lost.restore(), /reply_lost/);
  assert.equal(
    (await f.remote.directory.load())?.value.requestId,
    next.requestId,
  );
  const inode = (await stat(join(f.target, "next-directory.json"))).ino;
  await f.box(f.buildReceiver()).restore();
  assert.equal(
    (await f.writer().directory.load())?.value.requestId,
    next.requestId,
  );
  assert.equal((await stat(join(f.target, "next-directory.json"))).ino, inode);
  assert.equal(f.count(), 1);
  await assert.rejects(stat(join(f.sender, "pending.bin")), { code: "ENOENT" });
});
test("publish and consume are distinct, duplicate delivery is idempotent and a fork is refused", async (t) => {
  const f = await edgeFixture(t);
  f.consume(false);
  let captured: Packet | undefined;
  const a = f.writer(
    f.box((packet) => {
      captured = packet;
      return f.send(packet);
    }),
  );
  const plan = initialSchedule();
  plan.directory.due = Date.now();
  await assert.rejects(a.saveSchedule(plan), /edge_unconfirmed/);
  assert(captured);
  const first = captured;
  const different = await makePacket(
    { channel: "schedule", pointer: Buffer.from("{}") },
    f.grant,
    f.privateKey,
    1,
    null,
    null,
  );
  await assert.rejects(f.send(different), /edge_conflict/);
  f.consume(true);
  await f.box(f.buildReceiver()).restore();
  const match = await f.send(first);
  assert.equal(match.state, "consumed");
  assert.equal(match.channel, "schedule");
  assert.equal(match.created, first.head.created);
  assert(
    match.publishedAt &&
      match.consumedAt &&
      match.consumedAt >= match.publishedAt,
  );
  assert.deepEqual(await f.buildReceiver()(first), match);
  assert.equal(f.count(), 1);
  assert.deepEqual(await f.remote.loadSchedule(), plan);
  await assert.rejects(
    f.send({ ...first, head: { ...first.head, seq: 9 } }),
    /edge_signature/,
  );
  await assert.rejects(
    f.send(
      await makePacket(
        { channel: "schedule", pointer: Buffer.from("{}") },
        f.grant,
        f.privateKey,
        3,
        null,
        null,
      ),
    ),
    /edge_sequence/,
  );
  await assert.rejects(
    f.send(
      await makePacket(
        { channel: "schedule", pointer: Buffer.from("{}") },
        f.grant,
        f.privateKey,
        2,
        null,
        null,
      ),
    ),
    /edge_stale_parent/,
  );
  f.pause();
  await assert.rejects(f.send(first));
});
test("a wrong binding is refused before the pointer swap", async (t) => {
  const f = await edgeFixture(t);
  const p = initialSchedule();
  p.material.due = 123;
  await f.writer().saveSchedule(p);
  const prev = await f.remote.loadSchedule();
  const path = join(f.target, "next-schedule.json");
  const bad = await makePacket(
    { channel: "schedule", pointer: Buffer.from('{"binding":"wrong"}') },
    f.grant,
    f.privateKey,
    2,
    digest(await readFile(path)),
    digest(await readFile(join(f.target, "next-directory.json"))),
  );
  await assert.rejects(f.send(bad), /edge_wrong_site/);
  assert.deepEqual(await f.remote.loadSchedule(), prev);
});
test("20,000 synthetic identities, chunk integrity, wrong key, wrong scope and disk limit", async (t) => {
  const f = await edgeFixture(t);
  const body = Buffer.from(
    JSON.stringify(
      Array.from({ length: 20000 }, (_, i) => [
        i,
        randomBytes(40).toString("hex"),
      ]),
    ),
  );
  const packet = await makePacket(
    { channel: "schedule", pointer: body },
    f.grant,
    f.privateKey,
    1,
    null,
    null,
  );
  assert(packet.head.chunks.length > 1);
  assert.deepEqual(
    (await publication(packet, f.grant, f.publicKey)).pointer,
    body,
  );
  await assert.rejects(
    publication(packet, syntheticGrant(), f.publicKey),
    /edge_signature/,
  );
  packet.data[10] ^= 1;
  await assert.rejects(
    publication(packet, f.grant, f.publicKey),
    /edge_corruption/,
  );
  const cipher = seal(f.secret, "a", body);
  assert.throws(() => unseal(f.secret, "b", cipher));
  assert.throws(() => unseal(randomBytes(32), "a", cipher));
  await assert.rejects(storage(f.sender, 100, 0, 86), /edge_capacity/);
});
test("application acknowledges only the exact observed pointer and site", async (t) => {
  const f = await edgeFixture(t);
  const observe = acknowledgement(f.receipts, f.grant.binding);
  const p = {
    channel: "material" as const,
    pointer: await readFile(join(f.target, "current.json")),
  };
  const uid = process.getuid!();
  assert(!(await consumed(f.receipts, f.grant.binding, p, uid)));
  await observe(undefined, undefined, "old");
  assert(!(await consumed(f.receipts, f.grant.binding, p, uid)));
  await observe(undefined, undefined, await f.remote.observedMaterial());
  assert(await consumed(f.receipts, f.grant.binding, p, uid));
  await assert.rejects(consumed(f.receipts, "wrong", p, uid), /edge_ack_site/);
});

for (const issues of [false, true])
test(`a whole synthetic directory, material and freight publication survives restart (issue evidence: ${issues})`, async (t) => {
  const key = "WEAVEOPS_NEXT_DOMESTIC_ISSUES", old = process.env[key];
  t.after(() => {
    if (old === undefined) delete process.env[key];
    else process.env[key] = old;
  });
  process.env[key] = issues ? "1" : "0";
  const f = await edgeFixture(t);
  const a = f.writer(),
    d = await discovery();
  await a.beginRound();
  await a.directory.write(d);
  const previous = await a.previous();
  assert(previous);
  await a.publish({ ...previous, checkedAt: new Date().toISOString() });
  const { previewCatalog } = await import("../ainuoke-source/catalog.js");
  const catalog = await previewCatalog(d.bundle);
  const table = (report: string) => ({ report, fields: ["id"], rows: [[1]] });
  const data = {
    requestId: d.requestId,
    at: new Date().toISOString(),
    contracts: catalog.rows.map(
      (r) =>
        [r.sourceId, r.salesContractNo, r.styleNo ?? ""] as [
          string,
          string,
          string,
        ],
    ),
    materials: {
      report: "6087051",
      ...(issues ? { issues: { version: 1 as const, requestId: d.requestId, rows: [] } } : {}),
      fields: ["SupplyType", "ExpContractNo", "id"],
      rows: [["厂供", catalog.rows[0].salesContractNo, 1]],
    },
    invoices: table("6087119"),
    declarations: {
      report: "6086020",
      fields: ["BillNo", "InvoiceNo"],
      rows: [["D", "I"]],
    },
    ledgers: Object.fromEntries(
      ["6086257", "6086259", "6087047", "6086875", "6086354", "6086930"].map(
        (id) => [id, table(id)],
      ),
    ),
  };
  await a.freight.write(data);
  await a.endRound();
  assert.deepEqual((await f.remote.freight.load())?.value, data);
  if (issues) {
    const pointer = await readFile(join(f.target, "next-declared-freight.json"));
    const e = JSON.parse(pointer.toString());
    const p = { channel: "freight" as const, pointer,
      body: await readFile(join(f.target, e.meta.file)) };
    const check = () => consumed(f.receipts, f.grant.binding, p, process.getuid!());
    const observe = acknowledgement(f.receipts, f.grant.binding);
    delete process.env[key];
    await observe(undefined, e.hash, "test");
    process.env[key] = "1";
    assert.equal(await check(), false);
    await observe(undefined, e.hash, "test");
    assert.equal(await check(), true);
  }
  assert.equal(
    (await f.remote.freight.load())?.link?.directory,
    (await f.remote.directory.load())?.key,
  );
  assert.equal(await f.remote.interrupted(), false);
  await f.box().restore();
  assert.deepEqual(await a.previous(), await f.remote.previous());
  await a.beginRound();
  await a.endRound();
  assert.equal(await f.remote.interrupted(), true);
});

test("an expired valid packet is held across an ACK loss without advancing the old pointer", async (t) => {
  const f = await edgeFixture(t);
  const old = (await f.remote.directory.load())!.key;
  const next = await discovery();
  await assert.rejects(
    f
      .writer(
        f.box(async () => {
          throw Error("dropped");
        }),
      )
      .directory.write(next),
    /dropped/,
  );
  const real = Date.now();
  const fake = t.mock.method(Date, "now", () => real + 600001);
  await assert.rejects(
    f
      .box(async (packet) => {
        const ack = await f.send(packet);
        assert.equal(ack.state, "quarantined");
        throw Error("ack_lost");
      })
      .restore(),
    /ack_lost/,
  );
  await assert.rejects(f.box(f.buildReceiver()).restore(), ExpiredDirectory);
  assert.equal((await f.remote.directory.load())!.key, old);
  await f.box().restore();
  assert.equal((await f.writer().directory.load())!.key, old);
  fake.mock.restore();
  const fresh = await discovery();
  await f.writer().directory.write(fresh);
  assert.equal(
    (await f.remote.directory.load())!.value.requestId,
    fresh.requestId,
  );
  const names = () => readdir(f.sender);
  const held = (await names()).find((x) => x.endsWith(".held"));
  assert(
    held && !(await readFile(join(f.sender, held))).includes(next.requestId),
  );
  assert((await names()).some((x) => x.endsWith(".confirmed")));
  await pruneConfirmed(f.sender, Date.now() + 8 * 86400000);
  assert((await names()).includes(held));
  assert(!(await names()).some((x) => x.endsWith(".confirmed")));
  await f.box().restore();
});

test("unknown ERP completion waits for the natural slot without forging success or repeating a saved lane", async (t) => {
  const f = await edgeFixture(t);
  const start = Date.now();
  const tracker = flight(f.sender, f.secret, f.grant.binding);
  const before = initialSchedule();
  before.freight.due = start + 2400000;
  await tracker.begin(before, start);
  await assert.rejects(
    tracker.begin(before, start + 1),
    /edge_immutable_conflict/,
  );
  const mid = structuredClone(before);
  mid.directory.due = start + 1900000;
  const saved = structuredClone(mid.directory);
  const commit = async (s: typeof mid) => {
    await f.writer().saveSchedule(s);
  };
  await assert.rejects(
    flight(f.sender, randomBytes(32), f.grant.binding).resume(mid, commit),
  );
  assert(await tracker.resume(mid, commit));
  assert.deepEqual(mid.directory, saved);
  assert.equal(mid.material.due, start + 1800000);
  assert.equal(mid.material.observation, undefined);
  assert.equal(mid.material.failures, 1);
  assert.deepEqual(mid.freight, before.freight);
  assert.deepEqual(await f.remote.loadSchedule(), mid);
  assert(!(await tracker.resume(mid, commit)));
});

test("order directories require explicit opt-in and matching application acknowledgement", async (t) => {
  const key = "WEAVEOPS_NEXT_ORDER_DETAILS",
    prior = process.env[key];
  t.after(() => {
    if (prior === undefined) delete process.env[key];
    else process.env[key] = prior;
  });
  const f = await edgeFixture(t),
    d = await discovery();
  const batch = {
    version: 1 as const,
    phase: "priority" as const,
    reads: [{ contract: "SYN-SALES-1", problem: "report_content_changed" }],
  };
  const checked = await previewCatalog(d.bundle);
  const read = batch.reads[0];
  for (const reads of [
    [],
    [read, read],
    [{ ...read, contract: "OUTSIDE" }],
    [{ ...read, problem: "arbitrary" }],
  ])
    assert.throws(() =>
      validateOrderBatch({ ...batch, reads }, checked, Date.now()),
    );
  const dir = { ...d, orders: batch };
  delete process.env[key];
  await assert.rejects(f.writer().directory.write(dir), /edge_orders_disabled/);
  process.env[key] = "1";
  await f.box().restore();
  const pointer = await readFile(join(f.target, "next-directory.json")),
    e = JSON.parse(pointer.toString());
  const p = {
    channel: "directory" as const,
    pointer,
    body: await readFile(join(f.target, e.meta.file)),
  };
  const check = () =>
    consumed(f.receipts, f.grant.binding, p, process.getuid!());
  delete process.env[key];
  const legacy = acknowledgement(f.receipts, f.grant.binding);
  await legacy(e.hash, undefined, "test");
  process.env[key] = "1";
  assert.equal(await check(), false);
  const next = acknowledgement(f.receipts, f.grant.binding);
  await next(e.hash, undefined, "test");
  assert.equal(await check(), true);
});
