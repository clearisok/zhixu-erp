import { join } from "node:path";
import { readdir, unlink, lstat } from "node:fs/promises";
import { hash, SourceError } from "../ainuoke-source/contract.js";
import { type Schedule } from "../local-edition/next-schedule.js";
import { type OriginGrant } from "../ainuoke-source/edge-policy.js";
import { atomic, ensure, optional, directory, read } from "./files.js";
import { type Settings } from "./installation.js";

export const code = (e: unknown) =>
  e instanceof SourceError && /^[a-z0-9_]{3,80}$/.test(e.code)
    ? e.code
    : e instanceof Error && /^edge_[a-z0-9_]{1,55}$/.test(e.message)
      ? e.message
      : "edge_stopped";

let lastPrune = -1;
export async function audit(path: string, now = Date.now()) {
  const day = Math.floor(now / 86400000);
  if (lastPrune === day) return;
  const folder = join(path, "audit");
  await directory(folder);
  for (const file of await readdir(folder)) {
    if (!/^\d{5,6}\.attempts$/.test(file) || parseInt(file, 10) >= day - 90)
      continue;
    const target = join(folder, file),
      stat = await lstat(target);
    ensure(
      stat.isFile() && stat.uid === process.getuid?.() && !(stat.mode & 0o077),
    );
    await unlink(target);
  }
  lastPrune = day;
}
export async function register(path: string, g: OriginGrant, cfg: Settings) {
  await directory(path);
  const lock = join(path, "epoch.json");
  const record = { pin: hash(g), epoch: g.epoch, owners: cfg.owners };
  const current = await optional(lock, 2048);
  if (!current)
    await atomic(lock, Buffer.from(JSON.stringify(record)), 0o600, true);
  else {
    const stored = JSON.parse(current.toString());
    if (hash(stored) !== hash(record)) {
      ensure(
        stored.epoch + 1 === g.epoch &&
          g.phase === "live" &&
          hash(stored.owners) === hash(cfg.owners) &&
          !(await optional(join(path, "receipts", "intent.json"), 4096)) &&
          !(await optional(join(path, "outbox", "cursor.bin"), 4096)) &&
          !(await optional(join(path, "receipts", "published.json"), 4096)),
        "edge_epoch_conflict",
      );
      await atomic(lock, Buffer.from(JSON.stringify(record)));
    }
  }
}
export function freshness(plan: Schedule, now: number) {
  const times = [plan.directory, plan.material, plan.freight].map((s) =>
    Date.parse(s.observation?.lastSuccessAt ?? ""),
  );
  const age = now - Math.min(...times);
  const status =
    times.some((t) => !Number.isFinite(t) || t > now + 30000) || age >= 3600000
      ? "protected"
      : age >= 2700000 ||
          Object.values(plan).some((s) => s.failures || s.bounded)
        ? "delayed"
        : "ok";
  return {
    status,
    at: times.every(Number.isFinite) ? Math.min(...times) : null,
    times,
  };
}
export async function pulse(root: string, revision: string, status: string) {
  await atomic(
    join(root, "health.json"),
    Buffer.from(JSON.stringify({ at: Date.now(), revision, status })),
  );
}
export async function healthy(
  root: string,
  revision: string,
  now = Date.now(),
) {
  const info = JSON.parse(
    (await read(join(root, "health.json"), 1024)).toString(),
  );
  return (
    info.revision === revision &&
    info.at <= now &&
    now - info.at < 45000 &&
    ["ok", "delayed", "verify"].includes(info.status)
  );
}
