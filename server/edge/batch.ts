import { randomUUID, sign, verify, type KeyObject } from "node:crypto";
import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";
import {
  hash,
  canonical,
  sourceUuidValid,
} from "../ainuoke-source/contract.js";
import {
  digest,
  hex,
  requireCurrent,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import { ensure, limit, MiB } from "./files.js";

const compress = promisify(gzip),
  decompress = promisify(gunzip);
export const pointers = {
  directory: "next-directory.json",
  material: "current.json",
  freight: "next-declared-freight.json",
  round: "next-material-round.json",
  schedule: "next-schedule.json",
  defer: "next-material-retry.json",
  paused: "paused",
} as const;
export type Channel = keyof typeof pointers;
export type Publication = { channel: Channel; pointer: Buffer; body?: Buffer };
export type Header = {
  version: 1;
  grant: string;
  epoch: number;
  binding: string;
  id: string;
  seq: number;
  channel: Channel;
  parent: string | null;
  directory: string | null;
  created: number;
  bytes: number;
  pointer: string;
  digest: string;
  chunks: string[];
  rows: number;
  pages: number;
  request: string | null;
};
export type Packet = { head: Header; signature: string; data: Buffer };
export const chunkSize = 512 * 1024;
export const maxPacket = 2 * limit + MiB;
export const maxHeader = 64 * 1024;

export function channelOf(name: string) {
  const channel = (Object.keys(pointers) as Channel[]).find(
    (k) => pointers[k] === name,
  );
  ensure(channel, "edge_unknown_channel");
  return channel;
}
export async function unpack(p: Publication) {
  const envelope = JSON.parse(p.pointer.toString());
  const meta = p.channel === "material" ? envelope.manifest : envelope.meta;
  if (["directory", "material", "freight"].includes(p.channel)) {
    ensure(
      p.body &&
        p.body.length <= limit &&
        meta &&
        hex(envelope.hash) &&
        hash(meta) === envelope.hash &&
        digest(p.body) === meta.digest &&
        typeof meta.file === "string",
      "edge_body_invalid",
    );
    const file = meta.file;
    if (p.channel === "material")
      ensure(/^\d+-[0-9a-f-]{36}\.json\.gz$/.test(file));
    else
      ensure(
        new RegExp(
          "^next-" +
            (p.channel === "directory" ? "directory" : "declared-freight") +
            "-[0-9a-f-]{36}[.]gz$",
        ).test(file),
      );
    const value = JSON.parse(
      (await decompress(p.body, { maxOutputLength: limit })).toString(),
    );
    return { envelope, meta, value };
  }
  ensure(!p.body && !meta);
  return { envelope, meta: undefined, value: undefined };
}
export async function describe(p: Publication) {
  const { value } = await unpack(p);
  if (p.channel === "directory") {
    const pages = value.bundle.discoveryAfter;
    return {
      request: value.requestId,
      pages: pages.length,
      rows: pages.reduce(
        (n: number, page: { rows: unknown[] }) => n + page.rows.length,
        0,
      ),
    };
  }
  if (p.channel === "freight") {
    const tables = [
      value.materials,
      ...(value.materials.issues ? [value.materials.issues] : []),
      value.invoices,
      value.declarations,
      ...Object.values(value.ledgers ?? {}),
    ];
    return {
      request: value.requestId,
      pages: tables.length,
      rows: tables.reduce((n, t) => n + t.rows.length, 0),
    };
  }
  return {
    request: null,
    pages: 0,
    rows: p.channel === "material" ? value.results.length : 0,
  };
}
function chunkHashes(data: Buffer) {
  const list: string[] = [];
  for (let i = 0; i < data.length; i += chunkSize)
    list.push(digest(data.subarray(i, i + chunkSize)));
  return list;
}
export async function makePacket(
  p: Publication,
  grant: OriginGrant,
  signing: KeyObject,
  seq: number,
  parent: string | null,
  directory: string | null,
): Promise<Packet> {
  requireCurrent(grant);
  ensure(
    grant.phase === "live" &&
      signing.asymmetricKeyType === "ed25519" &&
      p.pointer.length <= limit,
  );
  const headSize = Buffer.alloc(4);
  const pointer = await compress(p.pointer);
  headSize.writeUInt32BE(pointer.length);
  const data = Buffer.concat([headSize, pointer, ...(p.body ? [p.body] : [])]);
  const head: Header = {
    version: 1,
    grant: hash(grant),
    epoch: grant.epoch,
    binding: grant.binding,
    id: randomUUID(),
    seq,
    channel: p.channel,
    parent,
    directory,
    created: Date.now(),
    bytes: data.length,
    pointer: digest(p.pointer),
    digest: digest(data),
    chunks: chunkHashes(data),
    ...(await describe(p)),
  };
  return {
    head,
    signature: sign(null, Buffer.from(canonical(head)), signing).toString(
      "base64",
    ),
    data,
  };
}
export function checkHead(
  head: Header,
  signature: string,
  grant: OriginGrant,
  key: KeyObject,
) {
  requireCurrent(grant);
  ensure(
    grant.phase === "live" &&
      head &&
      head.version === 1 &&
      head.epoch === grant.epoch &&
      head.binding === grant.binding &&
      head.grant === hash(grant) &&
      sourceUuidValid(head.id) &&
      typeof head.channel === "string" &&
      Object.hasOwn(pointers, head.channel) &&
      Number.isSafeInteger(head.seq) &&
      head.seq >= 1 &&
      Number.isSafeInteger(head.created) &&
      head.created >= grant.validFrom &&
      head.created < Date.now() + 30_000 &&
      [head.rows, head.pages].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      [head.parent, head.directory].every((v) => v === null || hex(v)) &&
      (head.request === null || sourceUuidValid(head.request)) &&
      hex(head.pointer) &&
      hex(head.digest) &&
      Number.isSafeInteger(head.bytes) &&
      head.bytes > 4 &&
      head.bytes <= maxPacket &&
      Array.isArray(head.chunks) &&
      head.chunks.length === Math.ceil(head.bytes / chunkSize) &&
      head.chunks.every(hex) &&
      key.asymmetricKeyType === "ed25519" &&
      typeof signature === "string" &&
      /^[A-Za-z0-9+/]{86}==$/.test(signature) &&
      verify(
        null,
        Buffer.from(canonical(head)),
        key,
        Buffer.from(signature, "base64"),
      ),
    "edge_signature",
  );
}
export function encode({ head, signature, data }: Packet) {
  const header = Buffer.from(JSON.stringify({ head, signature }));
  ensure(header.length < maxHeader);
  return Buffer.concat([header, Buffer.from("\n"), data]);
}
export function decode(data: Buffer): Packet {
  const n = data.indexOf(10);
  ensure(n > 0 && n < maxHeader && data.length <= maxPacket + maxHeader);
  const { head, signature } = JSON.parse(data.subarray(0, n).toString());
  return { head, signature, data: data.subarray(n + 1) };
}
export async function publication(
  packet: Packet,
  grant: OriginGrant,
  key: KeyObject,
): Promise<Publication> {
  const { head, signature, data } = packet;
  checkHead(head, signature, grant, key);
  ensure(
    data.length === head.bytes &&
      digest(data) === head.digest &&
      hash(chunkHashes(data)) === hash(head.chunks),
    "edge_corruption",
  );
  const start = 4 + data.readUInt32BE();
  ensure(start <= data.length);
  const pointer = await decompress(data.subarray(4, start), {
    maxOutputLength: limit,
  });
  ensure(digest(pointer) === head.pointer);
  const p = {
    channel: head.channel,
    pointer,
    body: start === data.length ? undefined : data.subarray(start),
  };
  const counts = await describe(p);
  ensure(
    head.request === counts.request &&
      head.pages === counts.pages &&
      head.rows === counts.rows,
    "edge_counts",
  );
  return p;
}
