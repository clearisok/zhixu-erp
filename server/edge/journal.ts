import { createPublicKey, type KeyObject } from "node:crypto";
import { join } from "node:path";
import { readdir, unlink, lstat, link, statfs } from "node:fs/promises";
import { hash } from "../ainuoke-source/contract.js";
import {
  requireCurrent,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import {
  atomic,
  current,
  directory,
  ensure,
  MiB,
  optional,
  read,
  seal,
  storage,
  sync,
  unseal,
} from "./files.js";
import {
  channelOf,
  checkHead,
  decode,
  encode,
  makePacket,
  maxHeader,
  maxPacket,
  pointers,
  publication,
  type Channel,
  type Header,
  type Packet,
  type Publication,
} from "./batch.js";
import { publish } from "./accept.js";

export class ExpiredDirectory extends Error {
  constructor(readonly created: number) {
    super("edge_transit_expired");
  }
}
export async function pruneConfirmed(root: string, now = Date.now()) {
  for (const name of await readdir(root)) {
    if (!/^[a-f0-9-]{36}\.confirmed$/.test(name)) continue;
    const path = join(root, name),
      s = await lstat(path);
    if (
      s.isFile() &&
      s.nlink === 1 &&
      s.uid === process.getuid?.() &&
      now - s.mtimeMs > 7 * 86400000
    )
      await unlink(path);
  }
}
export type Receipt = {
  seq: number;
  id: string;
  hash: string;
  state: "published" | "consumed" | "quarantined";
  channel?: Channel;
  created?: number;
  publishedAt?: number;
  consumedAt?: number;
  rows?: number;
  pages?: number;
};
const json = (v: unknown) => Buffer.from(JSON.stringify(v));
const ceiling = maxPacket + maxHeader + 32;
const latest = (h: Header, state: Receipt["state"]): Receipt => ({
  id: h.id,
  seq: h.seq,
  channel: h.channel,
  created: h.created,
  rows: h.rows,
  pages: h.pages,
  hash: hash(h),
  state,
});
export type Delivery = (packet: Packet) => Promise<Receipt>;
const GiB = 1024 * MiB;
export type DiskLimits = { quota: number; reserve: number };
export const senderDisk = { quota: 20 * GiB, reserve: 50 * GiB };
export const receiverDisk = { quota: 5 * GiB, reserve: 50 * GiB };
async function checkSpace(root: string, limits: DiskLimits, extra: number) {
  const result = await storage(root, limits.quota, limits.reserve, extra);
  if (result.warning) console.warn("edge_capacity_warning");
}
export function sequence() {
  let tail = Promise.resolve();
  return function enqueue<T>(run: () => Promise<T>) {
    const result = tail.then(run);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  };
}
export function receiver(options: {
  root: string;
  feed: string;
  grant: OriginGrant;
  key: KeyObject;
  fence: () => Promise<void>;
  accept: (h: Header, p: Publication) => Promise<void>;
  consumed: (h: Header, p: Publication) => Promise<boolean>;
  limits?: DiskLimits;
}) {
  const {
    root,
    feed,
    grant,
    key,
    fence,
    accept,
    consumed,
    limits = receiverDisk,
  } = options;
  const headPath = join(root, "published.json"),
    intentPath = join(root, "intent.json");
  const lock = sequence();
  async function deliver(packet: Packet): Promise<Receipt> {
    const h = packet.head;
    checkHead(h, packet.signature, grant, key);
    await fence();
    const ackPath = join(root, h.id + ".ack");
    const record = await optional(ackPath, 4096);
    if (record) {
      const ack: Receipt = JSON.parse(record.toString());
      ensure(
        ack.hash === hash(h) &&
          (ack.state === "consumed" || ack.state === "quarantined"),
        "edge_id_conflict",
      );
      return ack;
    }
    const p = await publication(packet, grant, key);
    const last = await optional(headPath, 4096);
    const tip: Receipt | undefined = last && JSON.parse(last.toString());
    const intent = await optional(intentPath, 4096);
    const path = join(feed, pointers[h.channel]);
    const existing = await current(path);
    if (tip?.seq === h.seq) {
      ensure(tip.hash === hash(h), "edge_conflict");
      if (tip.state === "quarantined") {
        ensure(
          existing === h.parent && h.channel === "directory",
          "edge_conflict",
        );
        if (intent) {
          ensure(JSON.parse(intent.toString()).hash === tip.hash);
          await unlink(intentPath);
          await sync(root);
        }
        await atomic(ackPath, json(tip), 0o600, true);
        return tip;
      }
      ensure(existing === h.pointer, "edge_conflict");
      if (tip.state === "consumed") {
        await atomic(ackPath, json(tip), 0o600, true);
        return tip;
      }
    } else {
      ensure(
        h.seq === (tip?.seq ?? 0) + 1 &&
          (!tip || tip.state === "consumed" || tip.state === "quarantined"),
        "edge_sequence",
      );
      if (intent)
        ensure(
          JSON.parse(intent.toString()).hash === hash(h),
          "edge_intent_conflict",
        );
      if (!intent || existing !== h.pointer) {
        ensure(existing === h.parent, "edge_stale_parent");
        await checkSpace(root, limits, h.bytes + p.pointer.length);
        const disk = await statfs(feed);
        ensure(
          disk.bavail * disk.bsize >=
            limits.reserve + h.bytes + p.pointer.length,
          "edge_capacity",
        );
        try {
          await accept(h, p);
        } catch (e) {
          if (
            h.channel !== "directory" ||
            !(e instanceof Error) ||
            e.message !== "edge_transit_expired"
          )
            throw e;
          await fence();
          ensure((await current(path)) === h.parent, "edge_stale_parent");
          const quarantined = latest(h, "quarantined");
          await atomic(headPath, json(quarantined));
          if (intent) {
            await unlink(intentPath);
            await sync(root);
          }
          await atomic(ackPath, json(quarantined), 0o600, true);
          return quarantined;
        }
        await atomic(intentPath, json(latest(h, "published")));
        await publish(feed, p, async () => {
          await fence();
          ensure((await current(path)) === h.parent, "edge_stale_parent");
        });
      }
      await atomic(headPath, json(latest(h, "published")));
    }
    if (await optional(intentPath, 4096)) {
      await unlink(intentPath);
      await sync(root);
    }
    const publishedAt = Math.floor((await lstat(path)).mtimeMs);
    if (!(await consumed(h, p)))
      return { ...latest(h, "published"), publishedAt };
    const ack = {
      ...latest(h, "consumed"),
      publishedAt,
      consumedAt: Date.now(),
    };
    await atomic(headPath, json(ack));
    await atomic(ackPath, json(ack), 0o600, true);
    return ack;
  }
  return (packet: Packet) => lock(() => deliver(packet));
}

// One unacknowledged publication at a time. A restart restores the last
// confirmed copy of each channel, then resends the exact pending packet.
// No new ERP read is needed to find out whether the peer committed.
export function outbox(options: {
  root: string;
  feed: string;
  grant: OriginGrant;
  signing: KeyObject;
  secret: Buffer;
  send: Delivery;
  limits?: DiskLimits;
}) {
  const {
    root,
    feed,
    grant,
    signing,
    secret,
    send,
    limits = senderDisk,
  } = options;
  const pending = join(root, "pending.bin"),
    cursor = join(root, "cursor.bin");
  const context = hash(grant),
    key = createPublicKey(signing);
  const lock = sequence();
  const cache = (channel: Channel) => join(root, channel + ".bin");
  const load = async (path: string, tag: string) => {
    const bytes = await optional(path, ceiling);
    return bytes && unseal(secret, context + ":" + tag, bytes);
  };
  const save = (path: string, tag: string, bytes: Buffer) =>
    atomic(path, seal(secret, context + ":" + tag, bytes));
  const last = async () => {
    const value = await load(cursor, "cursor");
    ensure(value, "edge_missing_seed");
    const n = Number(value.toString());
    ensure(Number.isSafeInteger(n) && n >= 0);
    return n;
  };
  async function complete(packet: Packet, restore: boolean) {
    const h = packet.head;
    const p = await publication(packet, grant, key);
    const n = await last();
    ensure(h.seq === n + 1 || h.seq === n, "edge_cursor");
    const ack = await send(packet);
    ensure(
      (ack.state === "consumed" ||
        (h.channel === "directory" && ack.state === "quarantined")) &&
        ack.seq === h.seq &&
        ack.id === h.id &&
        ack.hash === hash(h),
      "edge_unconfirmed",
    );
    const held = ack.state === "quarantined";
    // Hard link the exact encrypted packet before advancing the cursor. Only
    // fully consumed, positive copies have a retention deadline.
    const archived = join(root, h.id + (held ? ".held" : ".confirmed"));
    try {
      await link(pending, archived);
    } catch (e) {
      if (
        (e as NodeJS.ErrnoException).code !== "EEXIST" ||
        (await lstat(archived)).ino !== (await lstat(pending)).ino
      )
        throw e;
    }
    await sync(root);
    if (!held) await save(cache(h.channel), h.channel, encode(packet));
    if (restore && !held)
      await publish(feed, p, async () => requireCurrent(grant), false);
    await save(cursor, "cursor", Buffer.from(String(h.seq)));
    await unlink(pending);
    await sync(root);
    if (held) throw new ExpiredDirectory(h.created);
  }
  async function restore() {
    await directory(root);
    await last();
    for (const channel of Object.keys(pointers) as Channel[]) {
      const bytes = await load(cache(channel), channel);
      if (!bytes) {
        ensure(
          !["material", "directory", "freight", "schedule"].includes(channel),
          "edge_missing_seed",
        );
        continue;
      }
      const packet = decode(bytes);
      ensure(packet.head.channel === channel);
      const p = await publication(packet, grant, key);
      await publish(feed, p, async () => requireCurrent(grant), false);
    }
    const bytes = await load(pending, "pending");
    if (bytes) await complete(decode(bytes), true);
  }
  async function seed(copies: Publication[]) {
    await directory(root);
    ensure(
      (await readdir(root)).every(
        (n) =>
          /^(directory|material|freight|round|defer|schedule)\.bin$/.test(n) ||
          /^[a-f0-9-]{36}\.tmp$/.test(n),
      ),
      "edge_already_seeded",
    );
    ensure(
      ["material", "directory", "freight", "schedule"].every((c) =>
        copies.some((p) => p.channel === c),
      ) &&
        !copies.some((p) => p.channel === "paused") &&
        new Set(copies.map((p) => p.channel)).size === copies.length,
      "edge_missing_seed",
    );
    for (const p of copies) {
      const loaded = await load(cache(p.channel), p.channel);
      if (loaded) {
        const recovered = await publication(decode(loaded), grant, key);
        ensure(
          recovered.channel === p.channel &&
            recovered.pointer.equals(p.pointer) &&
            ((!p.body && !recovered.body) ||
              !!(p.body && recovered.body?.equals(p.body))),
          "edge_already_seeded",
        );
        continue;
      }
      const packet = await makePacket(p, grant, signing, 1, null, null);
      await save(cache(p.channel), p.channel, encode(packet));
    }
    await save(cursor, "cursor", Buffer.from("0"));
  }
  async function transfer(name: string, pointer: Buffer, body?: Buffer) {
    const channel = channelOf(name);
    ensure(!(await optional(pending, ceiling)), "edge_already_pending");
    const packet = await makePacket(
      { channel, pointer, body },
      grant,
      signing,
      (await last()) + 1,
      await current(join(feed, name)),
      await current(join(feed, pointers.directory)),
    );
    await checkSpace(root, limits, 2 * packet.head.bytes + 2 * maxHeader);
    await save(pending, "pending", encode(packet));
    await complete(packet, false);
  }
  return {
    seed,
    restore: () => lock(restore),
    transfer: (name: string, pointer: Buffer, body?: Buffer) =>
      lock(() => transfer(name, pointer, body)),
  };
}

// Age out only positive, terminal receipts. No pending data or old feed is touched.
export async function pruneReceipts(root: string, now = Date.now()) {
  for (const name of await readdir(root)) {
    if (!/^[a-f0-9-]{36}\.ack$/.test(name)) continue;
    const path = join(root, name);
    if (now - (await lstat(path)).mtimeMs <= 90 * 86400000) continue;
    const receipt = JSON.parse((await read(path, 4096)).toString());
    if (receipt.state === "consumed" && receipt.id + ".ack" === name)
      await unlink(path);
  }
}
