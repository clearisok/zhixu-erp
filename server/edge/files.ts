import { constants } from "node:fs";
import {
  open,
  rename,
  link,
  unlink,
  mkdir,
  statfs,
  readdir,
  lstat,
} from "node:fs/promises";
import { join, dirname } from "node:path";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { digest } from "../ainuoke-source/edge-policy.js";

export const MiB = 1024 * 1024;
export const limit = 64 * MiB;
export function ensure(
  condition: unknown,
  code = "edge_invalid",
): asserts condition {
  if (!condition) throw Error(code);
}
export async function sync(path: string) {
  const dir = await open(
    path,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}
export async function directory(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const s = await lstat(path);
  ensure(
    s.isDirectory() && s.uid === process.getuid?.() && !(s.mode & 0o077),
    "edge_private_directory",
  );
}
export async function read(
  path: string,
  size = limit,
  shared = false,
): Promise<Buffer> {
  const f = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const s = await f.stat();
    ensure(
      s.isFile() &&
        s.uid === process.getuid?.() &&
        !(s.mode & (shared ? 0o037 : 0o077)) &&
        s.size <= size &&
        s.size > 0,
      "edge_private_file",
    );
    const data = await f.readFile();
    ensure(data.length === s.size, "edge_file_changed");
    return data;
  } finally {
    await f.close();
  }
}
export async function optional(path: string, size = limit, shared = false) {
  try {
    return await read(path, size, shared);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}
export async function atomic(
  path: string,
  data: Buffer,
  mode = 0o600,
  immutable = false,
) {
  const dir = dirname(path),
    tmp = join(dir, randomUUID() + ".tmp");
  const f = await open(tmp, "wx", 0o600);
  try {
    await f.writeFile(data);
    await f.chmod(mode);
    await f.sync();
  } finally {
    await f.close();
  }
  if (immutable) {
    try {
      await link(tmp, path);
    } catch (e) {
      if (
        (e as NodeJS.ErrnoException).code !== "EEXIST" ||
        !data.equals(await read(path, data.length, true))
      )
        throw Error("edge_immutable_conflict");
    }
    await unlink(tmp);
  } else await rename(tmp, path);
  await sync(dir);
}
export function seal(key: Buffer, context: string, plain: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context));
  const bytes = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
}
export function unseal(key: Buffer, context: string, data: Buffer) {
  ensure(data.length > 28);
  const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
}
export async function storage(
  path: string,
  quota: number,
  reserve: number,
  extra = 0,
) {
  const disk = await statfs(path);
  let used = 0;
  for (const item of await readdir(path, { withFileTypes: true })) {
    ensure(!item.isSymbolicLink(), "edge_unsafe_entry");
    if (item.isFile()) used += (await lstat(join(path, item.name))).size;
  }
  ensure(
    disk.bavail * disk.bsize >= reserve + extra && used + extra < quota * 0.85,
    "edge_capacity",
  );
  return { used, warning: used + extra >= quota * 0.7 };
}
export async function current(path: string) {
  const value = await optional(path, limit, true);
  return value ? digest(value) : null;
}
