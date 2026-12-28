import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { ensure } from "./files.js";
import type { MaterialIndex } from "../cargo/next-materials.js";

export type Continuity = {
  status: "ok" | "delayed" | "protected" | "offline" | "paused";
  at: string | null;
};
export function readStatus(
  x: unknown,
  binding: string,
  now = Date.now(),
): Continuity {
  const record = x as {
    binding: string;
    now: number;
    times: (number | null)[];
    status: Continuity["status"];
  };
  ensure(
    record.binding === binding &&
      Array.isArray(record.times) &&
      record.times.length === 3 &&
      record.times.every(
        (n) =>
          n === null || (Number.isSafeInteger(n) && n > 0 && n <= now + 30000),
      ) &&
      Number.isSafeInteger(record.now) &&
      record.now <= now + 30000 &&
      ["ok", "delayed", "protected", "offline", "paused"].includes(
        record.status,
      ),
  );
  const last = record.times.includes(null)
    ? null
    : Math.min(...(record.times as number[]));
  const age = last ? now - last : Infinity;
  const status =
    now - record.now > 45000
      ? "offline"
      : record.status === "paused"
        ? "paused"
        : age >= 3600000
          ? "protected"
          : record.status === "ok" && age >= 2700000
            ? "delayed"
            : record.status;
  return { status, at: last ? new Date(last).toISOString() : null };
}
async function status(binding: string): Promise<Continuity> {
  const f = await open(
    "/edge-status/continuity.json",
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const s = await f.stat();
    ensure(
      s.uid === 10001 &&
        s.gid === 65534 &&
        s.isFile() &&
        !(s.mode & 0o037) &&
        s.size <= 2048,
    );
    return readStatus(JSON.parse((await f.readFile()).toString()), binding);
  } finally {
    await f.close();
  }
}
export async function withStatus(
  index: MaterialIndex,
  binding: string,
): Promise<MaterialIndex> {
  const continuity = await status(binding).catch((): Continuity => ({
    status: "offline",
    at: null,
  }));
  if (index.paused) continuity.status = "paused";
  return {
    ...index,
    continuity,
    paused: index.paused || !["ok", "delayed"].includes(continuity.status),
  };
}
