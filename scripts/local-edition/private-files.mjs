import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

export function requireCondition(condition, message) {
  if (!condition) throw new LocalError(message);
}
export class LocalError extends Error {}

export async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function privatePath(path, folder = false) {
  const stat = await lstat(path);
  requireCondition(
    (folder ? stat.isDirectory() : stat.isFile() && stat.nlink === 1) &&
      (stat.mode & 0o077) === 0 &&
      stat.uid === process.getuid() &&
      (await realpath(path)) === path,
    "本机数据必须是当前用户的私有文件或目录，不能使用链接。",
  );
  return stat;
}

export async function privateDirectory(path) {
  if (!(await exists(path))) await mkdir(path, { mode: 0o700 });
  await privatePath(path, true);
}

export async function privateJson(path, limit = 16384) {
  const stat = await privatePath(path);
  requireCondition(stat.size > 0 && stat.size <= limit, "本机记录大小异常。");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const now = await file.stat();
    requireCondition(
      now.ino === stat.ino && now.dev === stat.dev,
      "文件已变化，请重新检查。",
    );
    return JSON.parse(await file.readFile("utf8"));
  } finally {
    await file.close();
  }
}

export async function writeNew(path, data) {
  await writeFile(path, data, { flag: "wx", mode: 0o600, flush: true });
}

export const digest = (data) => createHash("sha256").update(data).digest("hex");
export async function fileDigest(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, {
    flags: constants.O_RDONLY | constants.O_NOFOLLOW,
    highWaterMark: 1024 * 1024,
  }))
    hash.update(chunk);
  return hash.digest("hex");
}

export async function verifyMarker(folder) {
  await privatePath(folder, true);
  const marker = await privateJson(join(folder, "ready.json"));
  const source = await privateJson(join(folder, "restored.json"));
  const receipt = /^[0-9a-f]{64}$/;
  requireCondition(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      marker.id,
    ) &&
      Number.isFinite(Date.parse(marker.when)) &&
      marker.when === source.at &&
      receipt.test(marker.manifest) &&
      source.journal === marker.manifest,
    "本机副本与原始恢复记录不一致。",
  );
  for (const [name, key] of [
    ["unit-confirmations.json", "units"],
    ["cargo.json", "gps"],
  ]) {
    const path = join(folder, name);
    await privatePath(path);
    requireCondition(
      receipt.test(marker[key]) && (await fileDigest(path)) === marker[key],
      "Cargo-GPS 或采购单位凭据校验失败，已保留现场。",
    );
  }
  await privatePath(join(folder, "objects"), true);
  await privatePath(join(folder, "data"), true);
  const account = await privateJson(join(folder, "access.json"));
  requireCondition(
    account.username === "weaveops.local" &&
      typeof account.password === "string" &&
      account.password.length >= 20,
    "本机初始账号凭据不完整。",
  );
  return marker;
}

const packageParts = [
  "access.json",
  "cargo.json",
  "data",
  "objects",
  "ready.json",
  "restored.json",
  "unit-confirmations.json",
];

// Build the inventory from disk. Never interpret a path read from a manifest as a copy destination.
export async function inventory(root, destination) {
  await privatePath(root, true);
  if (destination) {
    await privatePath(destination, true);
    requireCondition(
      (await readdir(destination)).length === 0,
      "目标必须是新建的空目录。",
    );
  }
  const entries = [];
  async function walk(name) {
    const path = join(root, name);
    const folder = (await lstat(path)).isDirectory();
    const info = await privatePath(path, folder);
    const to = destination && join(destination, name);
    if (folder) {
      entries.push({ name, folder: true });
      if (to) await mkdir(to, { mode: 0o700 });
      for (const child of (await readdir(path)).sort())
        await walk(join(name, child));
    } else {
      requireCondition(name !== "data/postmaster.pid", "数据库尚未安全停止。");
      const sha256 = await fileDigest(path);
      if (to) {
        await copyFile(
          path,
          to,
          constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE,
        );
        const file = await open(to, "r");
        try {
          await file.sync();
        } finally {
          await file.close();
        }
      }
      entries.push({ name, bytes: info.size, sha256 });
    }
  }
  for (const item of packageParts) await walk(item);
  return entries;
}

export async function readText(path) {
  await privatePath(path);
  return readFile(path, "utf8");
}

export async function verifyRelease(release, build) {
  const raw = await readText(join(release, "files.json"));
  requireCondition(digest(raw) === build.manifest, "程序包清单校验失败。");
  const files = JSON.parse(raw);
  requireCondition(
    Array.isArray(files) && build.files === files.length && files.length > 0,
    "程序包清单不完整。",
  );
  // Bound the number of files opened in parallel, including native image libraries.
  for (let i = 0; i < files.length; i += 12) {
    await Promise.all(
      files.slice(i, i + 12).map(async (entry) => {
        const file = join(release, entry.path);
        requireCondition(
          file.startsWith(release + "/") &&
            !entry.path.split("/").includes(".."),
          "程序路径异常。",
        );
        await privatePath(file);
        requireCondition(
          (await fileDigest(file)) === entry.sha256,
          "程序文件校验失败，请保留数据目录。",
        );
      }),
    );
  }
}
