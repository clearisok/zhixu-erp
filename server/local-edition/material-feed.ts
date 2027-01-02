import { validateSchedule, type Schedule } from "./next-schedule.js";
import { constants } from "node:fs";
import { open, rename, lstat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import {
  materialIndex,
  trackingIndex,
  type MaterialIndex,
} from "../cargo/next-materials.js";
import { hash } from "../ainuoke-source/contract.js";
import type {
  LiveState,
  MaterialTrial,
} from "../ainuoke-source/material-trial.js";

const compress = promisify(gzip),
  decompress = promisify(gunzip);
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
export const materialFeedLimit = 64 * 1024 * 1024;
const budget = materialFeedLimit;
type Manifest = {
  binding: string;
  file: string;
  digest: string;
  index: MaterialIndex;
  tracking?: ReturnType<typeof trackingIndex>;
};

async function read(path: string, shared: boolean) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const s = await file.stat();
    if (
      !s.isFile() ||
      s.size > budget ||
      s.mode & (shared ? 0o037 : 0o077) ||
      (s.uid !== process.getuid?.() &&
        (!shared || s.uid !== 10001 || s.gid !== process.getgid?.()))
    )
      throw Error("invalid_material_file");
    return await file.readFile();
  } finally {
    await file.close();
  }
}
export async function privateInput(path: string) {
  const value = await read(path, false);
  if (!value.length || value.length > 32768)
    throw Error("invalid_private_input");
  return value.toString("utf8").trim();
}
async function durable(path: string, data: Buffer, mode: number) {
  if (data.length > budget) throw Error("material_feed_limit");
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(data);
    await file.chmod(mode);
    await file.sync();
  } finally {
    await file.close();
  }
}
async function syncDir(path: string) {
  const dir = await open(path, "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}

export function materialFeed(
  root: string,
  install: string,
  scope: MaterialTrial,
  transfer?: (name: string, pointer: Buffer, body?: Buffer) => Promise<void>,
) {
  const binding = hash(["next-material.v1", install, scope]);
  const pointer = join(root, "current.json");
  const cooldown = join(root, "next-material-retry.json");
  const schedule = join(root, "next-schedule.json");
  async function current(): Promise<Manifest> {
    const envelope = JSON.parse((await read(pointer, true)).toString("utf8"));
    const m: Manifest = envelope.manifest;
    if (
      m.binding !== binding ||
      !/^\d+-[a-f0-9-]{36}\.json\.gz$/.test(m.file) ||
      !/^[a-f0-9]{64}$/.test(m.digest) ||
      hash(m) !== envelope.hash
    )
      throw Error("material_pointer_invalid");
    return m;
  }
  // Directory and freight can advance independently from slower unit lookups.
  // Each channel is immutable until the rename of a verified, install-bound pointer.
  // A round starts once, outside the worker's retry loop. Only a published
  // freight pointer completes it. An orphaned body or manifest is invisible.
  type Round = {
    binding: string;
    id: string;
    sequence: number;
    start: number;
    previous: string | null;
    interrupted: boolean;
    failed?: boolean;
  };
  type Pair = {
    directory: string;
    checked: number;
    request: string;
    scope: string;
  };
  type Link = Pair & { round: Round };
  type Meta = {
    binding: string;
    file: string;
    digest: string;
    link?: Link;
    pair?: Pair;
  };
  let round: Round | undefined;
  let completed = false;
  let checkedDirectory:
    | { key: string; checked: number; request: string; bytes: Buffer }
    | undefined;
  const journal = join(root, "next-material-round.json");
  function history(key: string) {
    if (!/^[0-9a-f]{64}$/.test(key)) throw Error("invalid_publication_key");
    return join(root, "next-publication-" + key + ".json");
  }
  async function atomic(
    path: string,
    bytes: Buffer,
    body?: Buffer,
    mode = 0o640,
  ) {
    if (transfer) await transfer(path.slice(root.length + 1), bytes, body);
    const pending = join(root, randomUUID() + ".pending");
    await durable(pending, bytes, mode);
    await rename(pending, path);
    await syncDir(root);
  }
  async function saveRound(r: Round) {
    const bytes = Buffer.from(JSON.stringify({ round: r, hash: hash(r) }));
    await durable(history(hash(r)), bytes, 0o640);
    await atomic(journal, bytes);
    round = r;
  }
  async function readRound(): Promise<Round> {
    const x = JSON.parse((await read(journal, true)).toString());
    if (
      x.round.binding !== binding ||
      hash(x.round) !== x.hash ||
      !Number.isSafeInteger(x.round.sequence)
    )
      throw Error("invalid_round");
    return x.round;
  }
  function channel<T extends { requestId: string }>(
    name: "directory" | "declared-freight",
  ) {
    const path = join(root, "next-" + name + ".json");
    async function manifest(
      key?: string,
      pin?: number,
    ): Promise<{ meta: Meta; hash: string }> {
      const x = JSON.parse(
        (
          await read(
            pin !== undefined
              ? join(root, "next-arrival-proof-" + pin + ".json")
              : key
                ? history(key)
                : path,
            true,
          )
        ).toString(),
      );
      if (
        !x.meta ||
        x.meta.binding !== binding ||
        hash(x.meta) !== x.hash ||
        (key && key !== x.hash) ||
        !new RegExp("^next-" + name + "-[a-f0-9-]{36}[.]gz$").test(x.meta.file)
      )
        throw Error("direct_manifest");
      return x;
    }
    async function load(previous?: string, key?: string, pin?: number) {
      const x = await manifest(key, pin);
      if (previous === x.hash) return;
      const bytes = await read(join(root, x.meta.file), true).catch((e) => {
        if (e.code === "ENOENT") throw Error("direct_history_missing");
        throw e;
      });
      if (digest(bytes) !== x.meta.digest) throw Error("direct_hash");
      const value = JSON.parse(
        (await decompress(bytes, { maxOutputLength: budget })).toString(),
      ) as T;
      return { key: x.hash, value, link: x.meta.link, pair: x.meta.pair };
    }
    return {
      manifest,
      load,
      // Only a preserved publication pointer, never a scan of orphan bodies.
      async arrivalProof(pin: number) {
        if (name !== "declared-freight" || !Number.isSafeInteger(pin))
          throw Error("invalid_receipt_pin");
        return (await load(undefined, undefined, pin))!;
      },
      async at(key: string) {
        return (await load(undefined, key))!;
      },
      async write(value: T) {
        const data = Buffer.from(JSON.stringify(value));
        if (data.length > budget) throw Error("direct_size");
        const body = await compress(data);
        const file = "next-" + name + "-" + randomUUID() + ".gz";
        const meta: Meta = { binding, file, digest: digest(body) };
        if (name === "declared-freight" && (round || "isolated" in value ||
          (value as unknown as import("./direct-sync.js").Freight).materials?.issues !== undefined)) {
          if (!checkedDirectory || checkedDirectory.request !== value.requestId)
            throw Error("unpaired_directory");
          const f = value as unknown as import("./direct-sync.js").Freight;
          const pair = {
            directory: checkedDirectory.key,
            checked: checkedDirectory.checked,
            request: f.requestId,
            scope: publicationScope(f),
          };
          if (round) meta.link = { ...pair, round };
          else {
            // Even when history is disabled the isolated subset needs its
            // original directory after another discovery or an app restart.
            await durable(
              history(pair.directory),
              checkedDirectory.bytes,
              0o640,
            );
            meta.pair = pair;
          }
        }
        await durable(join(root, file), body, 0o640);
        await syncDir(root);
        const key = hash(meta),
          bytes = Buffer.from(JSON.stringify({ meta, hash: key }));
        if (round) {
          await durable(history(key), bytes, 0o640);
          await syncDir(root);
          if ((await load(undefined, key))?.value.requestId !== value.requestId)
            throw Error("unverified_publish");
        }
        await atomic(path, bytes, body);
        if (round && name === "declared-freight") completed = true;
        if (name === "directory")
          checkedDirectory = {
            key,
            bytes,
            checked: Date.now(),
            request: value.requestId,
          };
      },
    };
  }
  const freight =
    channel<import("./direct-sync.js").Freight>("declared-freight");
  return {
    binding,
    // Only the deployment's sealed reference list. No receipt payloads,
    // queryable audit columns or filesystem enumeration in the app role.
    async receiptPins(): Promise<[number, string, string[]][]> {
      const bytes = await read(join(root, "next-arrival-pins.json"), true);
      if (bytes.length > 1024 * 1024) throw Error("invalid_pin_size");
      const { site, entries } = JSON.parse(bytes.toString());
      if (site !== binding || !Array.isArray(entries) || entries.length > 128)
        throw Error("invalid_pin_index");
      const seen = new Set<number>();
      for (const [at, manifest, ids] of entries) {
        if (
          !Number.isSafeInteger(at) ||
          seen.has(at) ||
          !/^[a-f0-9]{64}$/.test(manifest) ||
          !Array.isArray(ids) ||
          !ids.every(
            (id) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id),
          )
        )
          throw Error("invalid_receipt_pin");
        seen.add(at);
      }
      return entries;
    },
    roundActive: () => !!round,
    publishedInRound: () => !!round && completed,
    async beginRound() {
      completed = false;
      const last = await freight.manifest().catch(() => undefined);
      const prior = await readRound().catch(() => undefined);
      const published = last?.meta.link?.round;
      checkedDirectory = undefined;
      await saveRound({
        binding,
        id: randomUUID(),
        start: Date.now(),
        sequence: 1 + Math.max(published?.sequence ?? 0, prior?.sequence ?? 0),
        previous: published ? last!.hash : null,
        interrupted:
          !published || !prior || prior.id !== published.id || !!prior.failed,
      });
    },
    async endRound() {
      if (!round) return;
      const tip = await freight.manifest().catch(() => undefined);
      if (tip?.meta.link?.round.id !== round.id)
        await saveRound({ ...round, failed: true });
      round = undefined;
    },
    async interrupted() {
      const r = await readRound();
      const tip = await freight.manifest();
      return (
        tip.meta.link?.round.id !== r.id &&
        (r.failed || Date.now() - r.start > 1800000)
      );
    },
    // Separate from the last-good manifest. A restart cannot skip the wait
    // or report an attempted capture as a successful one.
    async loadSchedule(): Promise<Schedule | undefined> {
      try {
        const x = JSON.parse((await read(schedule, false)).toString("utf8"));
        if (x.binding !== binding || x.digest !== hash([binding, x.plan]))
          throw Error("invalid_next_schedule");
        return validateSchedule(x.plan);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
        throw e;
      }
    },
    async saveSchedule(plan: Schedule) {
      validateSchedule(plan);
      await atomic(
        schedule,
        Buffer.from(
          JSON.stringify({ binding, plan, digest: hash([binding, plan]) }),
        ),
        undefined,
        0o600,
      );
    },
    async defer(until: number, code: string) {
      await atomic(
        cooldown,
        Buffer.from(JSON.stringify({ binding, until, code })),
        undefined,
        0o600,
      );
    },
    async deferredUntil(): Promise<number> {
      try {
        const value = JSON.parse(
          (await read(cooldown, false)).toString("utf8"),
        );
        if (
          value.binding !== binding ||
          !Number.isSafeInteger(value.until) ||
          value.until <= 0
        )
          throw Error("invalid_material_cooldown");
        return value.until;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return 0;
        throw e;
      }
    },
    directory: channel<import("./direct-sync.js").Directory>("directory"),
    // Keep the v2 pointer intact for rollback. A v2 payload has no customs master.
    freight,
    async observedMaterial() {
      return hash(await current());
    },
    async index() {
      const { index, tracking } = await current();
      const paused = await lstat(join(root, "paused")).then(
        () => true,
        (e) => {
          if (e.code === "ENOENT") return false;
          throw e;
        },
      );
      return { ...index, tracking, paused };
    },
    async previous(): Promise<LiveState | undefined> {
      let m: Manifest;
      try {
        m = await current();
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        // An interrupted initial write requires review, never silently re-seed.
        const { readdir } = await import("node:fs/promises");
        if (
          (await readdir(root)).some(
            (f) => !f.startsWith("next-") && f.endsWith(".gz"),
          )
        )
          throw Error("material_pointer_missing");
        return;
      }
      const bytes = await read(join(root, m.file), false);
      if (digest(bytes) !== m.digest) throw Error("material_history_invalid");
      const raw = JSON.parse(
        (await decompress(bytes, { maxOutputLength: budget })).toString("utf8"),
      );
      const state: LiveState = { ...raw, results: new Map(raw.results) };
      if (
        state.scope !== hash(["next-material.v1", scope]) ||
        (m.tracking !== undefined &&
          hash(trackingIndex(state)) !== hash(m.tracking)) ||
        hash(JSON.parse(JSON.stringify(materialIndex(state)))) !== hash(m.index)
      )
        throw Error("material_history_mismatch");
      return state;
    },
    async publish(state: LiveState) {
      if (state.scope !== hash(["next-material.v1", scope]))
        throw Error("material_scope_mismatch");
      const raw = Buffer.from(
        JSON.stringify({ ...state, results: [...state.results] }),
      );
      if (raw.length > budget) throw Error("material_feed_limit");
      const bytes = await compress(raw);
      const file = Date.now() + "-" + randomUUID() + ".json.gz";
      await durable(join(root, file), bytes, 0o600);
      await syncDir(root);
      const manifest: Manifest = {
        binding,
        file,
        digest: digest(bytes),
        index: JSON.parse(JSON.stringify(materialIndex(state))),
        tracking: trackingIndex(state),
      };
      await atomic(
        pointer,
        Buffer.from(JSON.stringify({ manifest, hash: hash(manifest) })),
        bytes,
      );
    },
  };
}

export function publicationScope(f: import("./direct-sync.js").Freight) {
  return hash([
    f.contracts.map(([source, contract]) => [source, contract]).sort(),
    ...(f.isolated ? [f.isolated] : []),
    f.materials.report,
    Object.keys(f.ledgers ?? {}).sort(),
  ]);
}
