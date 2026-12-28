import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { edgeFixture, syntheticGrant, discovery } from "./edge-fixture.js";
import { initialSchedule } from "../local-edition/next-schedule.js";
import { digest } from "../ainuoke-source/edge-policy.js";
import { makePacket, publication, type Packet } from "../edge/batch.js";
import { seal, unseal, storage } from "../edge/files.js";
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
  assert.equal((await f.send(first)).state, "consumed");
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

test("a whole synthetic directory, material, nine-ledger publication and round chain survives restart", async (t) => {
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
