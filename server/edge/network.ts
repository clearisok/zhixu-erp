import { createServer, request, Agent } from "node:https";
import type { IncomingMessage } from "node:http";
import { checkServerIdentity, type TLSSocket } from "node:tls";
import { isIPv4 } from "node:net";
import type { KeyObject } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { hash, sourceUuidValid } from "../ainuoke-source/contract.js";
import {
  digest,
  hex,
  requireCurrent,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import {
  chunkSize,
  checkHead,
  maxHeader,
  type Header,
  type Packet,
} from "./batch.js";
import { sequence, type Delivery, type Receipt } from "./journal.js";
import { ensure, MiB } from "./files.js";

export type Role = "public" | "personal";
export type Identity = { ca: Buffer; cert: Buffer; key: Buffer };
export type Request = (
  path: string,
  data: unknown,
  timeout?: number,
) => Promise<unknown>;
export class Temporary extends Error {}
const service = "edge-receiver.invalid";
const postLimit = 18 * MiB;
export function tailAddress(ip: string) {
  ensure(
    isIPv4(ip) &&
      ip.startsWith("100.") &&
      Number(ip.split(".")[1]) >= 64 &&
      Number(ip.split(".")[1]) < 128,
    "edge_tailnet",
  );
  return ip;
}
async function collect(req: IncomingMessage, max: number) {
  const n = Number(req.headers["content-length"]);
  ensure(
    req.headers["content-type"] === "application/json" &&
      Number.isSafeInteger(n) &&
      n > 0 &&
      n <= max &&
      !req.headers["transfer-encoding"] &&
      !req.headers["content-encoding"],
    "edge_http",
  );
  let used = 0;
  const parts: Buffer[] = [];
  for await (const part of req) {
    used += part.length;
    ensure(used <= n);
    parts.push(part);
  }
  ensure(used === n);
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}
export function endpoint(
  credentials: Identity,
  peer: string,
  allowed: Partial<Record<Role, string>>,
  handle: (role: Role, path: string, body: unknown) => Promise<unknown>,
) {
  const server = createServer(
    {
      ...credentials,
      minVersion: "TLSv1.3",
      requestCert: true,
      rejectUnauthorized: true,
      maxHeaderSize: 4096,
      handshakeTimeout: 5000,
    },
    async (req, res) => {
      const reply = (status: number, value: unknown) => {
        const data = Buffer.from(JSON.stringify(value));
        res.writeHead(status, {
          "Content-Type": "application/json",
          "Content-Length": data.length,
          "Cache-Control": "no-store",
        });
        res.end(data);
      };
      try {
        const socket = req.socket as TLSSocket,
          cert = socket.getPeerCertificate();
        ensure(
          socket.authorized &&
            socket.remoteAddress === peer &&
            cert?.raw &&
            req.headers.host === service &&
            req.method === "POST" &&
            !req.headers.upgrade,
        );
        const role = (Object.keys(allowed) as Role[]).find(
          (k) => allowed[k] === digest(cert.raw),
        );
        const path = req.url ?? "";
        ensure(
          role &&
            [
              "/lease",
              "/begin",
              "/chunk",
              "/finish",
              "/poll",
              "/reply",
              "/plan-permit",
            ].includes(path),
        );
        if (role !== "public")
          ensure(path === "/lease" || path === "/poll" || path === "/reply" || path === "/plan-permit");
        else ensure(path !== "/plan-permit");
        const body = await collect(
          req,
          path === "/chunk" ? MiB : path === "/reply" ? postLimit : maxHeader,
        );
        const value = await handle(role, path, body);
        reply(200, value);
      } catch (e) {
        if (!res.headersSent)
          reply(e instanceof Temporary ? 503 : 403, { error: "unavailable" });
        else res.destroy();
      }
    },
  );
  server.maxConnections = 12;
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.setTimeout(45000, (s) => s.destroy());
  server.on("clientError", (_err, socket) => socket.destroy());
  return server;
}
export function connection(
  identity: Identity,
  host: string,
  port: number,
  pin: string,
) {
  ensure(hex(pin));
  const agent = new Agent({
    ...identity,
    keepAlive: true,
    maxSockets: 5,
    minVersion: "TLSv1.3",
    maxCachedSessions: 0,
    rejectUnauthorized: true,
    servername: service,
    checkServerIdentity: (_name, cert) =>
      checkServerIdentity(service, cert) ??
      (digest(cert.raw) === pin ? undefined : Error("edge_certificate")),
  });
  const post: Request = async (path, data, timeout = 30000) => {
    const encoded = Buffer.from(JSON.stringify(data));
    ensure(encoded.length <= postLimit);
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host,
          port,
          path,
          agent,
          method: "POST",
          headers: {
            Host: service,
            "Content-Type": "application/json",
            "Content-Length": encoded.length,
          },
        },
        async (res) => {
          try {
            const body = await collect(res, postLimit);
            if (res.statusCode === 503) throw new Temporary("edge_busy");
            ensure(res.statusCode === 200, "edge_rejected");
            resolve(body);
          } catch (e) {
            reject(e);
          }
        },
      );
      const timer = setTimeout(
        () => req.destroy(new Temporary("edge_timeout")),
        timeout,
      );
      req.once("close", () => clearTimeout(timer));
      req.once("error", (err) => {
        const code = (err as NodeJS.ErrnoException).code ?? "";
        reject(
          err instanceof Temporary ||
            [
              "ECONNREFUSED",
              "ECONNRESET",
              "EHOSTUNREACH",
              "ETIMEDOUT",
              "ENETUNREACH",
              "EPIPE",
            ].includes(code)
            ? new Temporary("edge_offline")
            : Error("edge_transport_security"),
        );
      });
      req.end(encoded);
    });
  };
  return { post, close: () => agent.destroy() };
}

export function upload(grant: OriginGrant, key: KeyObject, deliver: Delivery) {
  const lock = sequence();
  let current:
    { head: Header; signature: string; data: Buffer; next: number } | undefined;
  return (path: string, input: unknown) =>
    lock(async () => {
      const b = input as {
        head: Header;
        signature: string;
        id: string;
        part: number;
        data: string;
      };
      if (path === "/begin") {
        checkHead(b.head, b.signature, grant, key);
        if (current && current.head.id === b.head.id) {
          ensure(hash(current.head) === hash(b.head), "edge_header_conflict");
        } else {
          current = {
            head: b.head,
            signature: b.signature,
            data: Buffer.alloc(b.head.bytes),
            next: 0,
          };
        }
        return { next: current.next };
      }
      if (!current) throw new Temporary("edge_reconnect");
      ensure(current.head.id === b.id);
      if (path === "/chunk") {
        const i = b.part;
        ensure(
          i === current.next &&
            i < current.head.chunks.length &&
            typeof b.data === "string",
        );
        const chunk = Buffer.from(b.data, "base64");
        ensure(
          chunk.length ===
            Math.min(chunkSize, current.head.bytes - i * chunkSize) &&
            digest(chunk) === current.head.chunks[i],
          "edge_chunk",
        );
        chunk.copy(current.data, i * chunkSize);
        return { next: ++current.next };
      }
      ensure(path === "/finish" && current.next === current.head.chunks.length);
      const ack = await deliver(current);
      if (ack.state === "consumed" || ack.state === "quarantined")
        current = undefined;
      return ack;
    });
}
export async function transfer(
  post: Request,
  { head, signature, data }: Packet,
  signal?: AbortSignal,
) {
  const { next } = (await post("/begin", { head, signature })) as {
    next: number;
  };
  ensure(Number.isSafeInteger(next) && next >= 0 && next <= head.chunks.length);
  for (let i = next; i < head.chunks.length; i++) {
    signal?.throwIfAborted();
    const chunk = data.subarray(i * chunkSize, (i + 1) * chunkSize);
    const receipt = (await post("/chunk", {
      id: head.id,
      part: i,
      data: chunk.toString("base64"),
    })) as { next: number };
    ensure(receipt.next === i + 1);
  }
  for (let i = 0; i < 15; i++) {
    signal?.throwIfAborted();
    const ack = (await post("/finish", { id: head.id })) as Receipt;
    ensure(
      ack.id === head.id && ack.seq === head.seq && ack.hash === hash(head),
    );
    if (ack.state === "consumed" || ack.state === "quarantined") return ack;
    ensure(ack.state === "published");
    await sleep(2000, undefined, { signal });
  }
  throw new Temporary("edge_consumption_pending");
}

const backoff = [5000, 15000, 45000, 120000, 300000];
export async function retry<T>(
  run: () => Promise<T>,
  signal: AbortSignal,
  onWait: (count: number) => void,
) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await run();
    } catch (e) {
      if (!(e instanceof Temporary)) throw e;
      onWait(attempt + 1);
      const wait = backoff[Math.min(attempt, backoff.length - 1)];
      await sleep(Math.ceil(wait * (1 + Math.random() * 0.1)), undefined, {
        signal,
      });
    }
  }
}

// Both services hold local exclusive process locks. Only the pre-enrolled
// installation may renew. An expired lease never elects another owner.
export function leases(
  grant: OriginGrant,
  owners: Partial<Record<Role, string>>,
  enabled: () => Promise<void>,
) {
  const byRole = new Map<Role, number>();
  async function fence(role: Role) {
    requireCurrent(grant);
    await enabled();
    ensure((byRole.get(role) ?? 0) > Date.now(), "edge_fenced");
  }
  async function renew(role: Role, body: unknown) {
    const msg = body as { id: string; pin: string; epoch: number; now: number };
    requireCurrent(grant);
    ensure(
      sourceUuidValid(msg.id) &&
        owners[role] === msg.id &&
        msg.epoch === grant.epoch &&
        msg.pin === hash(grant) &&
        Number.isSafeInteger(msg.now) &&
        Math.abs(Date.now() - msg.now) < 10000,
      "edge_lease_refused",
    );
    await enabled();
    const issued = Date.now(),
      until = Math.min(issued + 90000, grant.expires);
    byRole.set(role, until);
    return { id: msg.id, pin: msg.pin, epoch: msg.epoch, issued, until };
  }
  return { renew, fence };
}
