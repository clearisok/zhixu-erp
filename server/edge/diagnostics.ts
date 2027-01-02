import {
  appendFileSync,
  openSync,
  closeSync,
  fstatSync,
  constants,
  lstatSync,
  readdirSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { directory, MiB } from "./files.js";

const safeCode = /^[a-z][a-z0-9_]{1,60}$/;
const names = new Set(["event", "stage", "code", "channel", "phase", "reason"]);
const counts = new Set([
  "attempt",
  "attempted",
  "succeeded",
  "seq",
  "rows",
  "directory",
  "review",
  "good",
  "items",
  "matched",
  "invoices",
  "logistics",
  "declarations",
  "created",
  "publishedAt",
  "page",
  "report",
  "index",
  "pageSize",
  "group",
]);
const issueLimits = new Map([
  ["requests", 420],
  ["bytes", 256 * MiB],
  ["activeMs", 300000],
]);
export function redacted(input: unknown) {
  let data: unknown = input;
  if (typeof input === "string") {
    if (
      /^(edge|source|capture|selected|trial|next)_/.test(input) &&
      safeCode.test(input)
    )
      return { code: input };
    try {
      data = JSON.parse(input);
    } catch {
      return { code: "edge_diagnostic" };
    }
  }
  if (!data || typeof data !== "object") return { code: "edge_diagnostic" };
  const result: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(data)) {
    if (names.has(key) && typeof v === "string" && safeCode.test(v))
      result[key] = v;
    if (counts.has(key) && Number.isSafeInteger(v)) result[key] = v;
    if ("stage" in data && data.stage === "domestic_issues") {
      const limit = issueLimits.get(key);
      if (limit !== undefined && Number.isSafeInteger(v) && v >= 0 && v <= limit) result[key] = v;
    }
    if (key === "report" && typeof v === "string" && /^608[0-9]{4}$/.test(v))
      result[key] = v;
    if (key === "problems" && Array.isArray(v)) result[key] = v.length;
    if (["at", "lastSuccessAt", "startedAt", "retryAt"].includes(key)) {
      const at = typeof v === "string" ? Date.parse(v) : v;
      if (Number.isSafeInteger(at)) result[key] = at;
    }
  }
  return result;
}
export function pruneDiagnostics(folder: string, day: number) {
  for (const name of readdirSync(folder)) {
    if (!/^\d{5,6}\.ndjson$/.test(name) || parseInt(name, 10) > day - 14)
      continue;
    const path = join(folder, name),
      s = lstatSync(path);
    if (s.isFile() && s.uid === process.getuid?.() && !(s.mode & 0o077))
      unlinkSync(path);
  }
}
// Install only in a dedicated edge executable. Never intercept the Next web
// process or the binary export/import pipe.
export async function diagnostics(root: string, signal?: AbortSignal) {
  const folder = join(root, "logs");
  await directory(folder);
  let day = -1,
    bytes = 0;
  function rotate() {
    const today = Math.floor(Date.now() / 86400000);
    if (today === day) return;
    pruneDiagnostics(folder, today);
    let size = 0;
    try {
      size = lstatSync(join(folder, today + ".ndjson")).size;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    day = today;
    bytes = size;
  }
  rotate();
  const report = () => process.stderr.write("edge_diagnostic_unavailable\n");
  const timer = setInterval(() => {
    try {
      rotate();
    } catch {
      report();
    }
  }, 3600000);
  timer.unref();
  signal?.addEventListener("abort", () => clearInterval(timer), { once: true });
  const logger = (level: string) => (value: unknown) => {
    try {
      rotate();
      const line =
        JSON.stringify({ ts: Date.now(), level, ...redacted(value) }) + "\n";
      if (bytes + Buffer.byteLength(line) > 2 * MiB) return;
      const file = openSync(
        join(folder, day + ".ndjson"),
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_APPEND |
          constants.O_NOFOLLOW |
          constants.O_NONBLOCK,
        0o600,
      );
      try {
        const stat = fstatSync(file);
        if (
          !stat.isFile() ||
          stat.nlink !== 1 ||
          stat.uid !== process.getuid?.() ||
          stat.mode & 0o077
        )
          throw Error("edge_log_mode");
        appendFileSync(file, line);
        bytes += Buffer.byteLength(line);
      } finally {
        closeSync(file);
      }
    } catch {
      report();
    }
  };
  console.log = logger("info");
  console.warn = logger("warn");
  console.error = logger("error");
}
