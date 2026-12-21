import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, chmod, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import test from "node:test";
import { localObjects } from "./storage.js";

test("a local attachment can be read by its original key but never replaced or removed", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "wo-storage-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const storage = localObjects(folder, randomUUID()),
    id = randomUUID(),
    key = "attachments/" + id + "/original";
  const bytes = Buffer.from("local-only");
  assert.equal(await storage.head(key), null);
  assert.equal(await storage.get(key), null);
  const attempts = await Promise.allSettled([
    storage.put(key, bytes, "image/png"),
    storage.put(key, bytes, "image/png"),
  ]);
  assert.equal(
    attempts.filter((entry) => entry.status === "fulfilled").length,
    1,
  );
  const expected = {
    byteSize: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  assert.deepEqual(await storage.head(key), expected);
  await assert.rejects(storage.put(key, Buffer.from("changed"), "image/png"));
  await assert.rejects(storage.remove(key));
  const parts: Buffer[] = [];
  for await (const chunk of (await storage.get(key))!) parts.push(chunk);
  assert.deepEqual(Buffer.concat(parts), bytes);
  await assert.rejects(storage.get(key, AbortSignal.abort()));
  for (const suffix of [
    "../original",
    "../../escape",
    "original/",
    "original?key",
    "original%00",
  ]) {
    await assert.rejects(storage.head("attachments/" + id + "/" + suffix));
  }
});

test(
  "local attachments reject symlinks and files exposed to other accounts",
  { skip: process.platform === "win32" },
  async (t) => {
    const folder = await mkdtemp(join(tmpdir(), "wo-private-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const storage = localObjects(folder, randomUUID()),
      id = randomUUID(),
      link = randomUUID();
    await writeFile(join(folder, id), "sensitive", { mode: 0o600 });
    await symlink(join(folder, id), join(folder, link));
    await assert.rejects(storage.get("attachments/" + link + "/original"));
    await chmod(join(folder, id), 0o644);
    await assert.rejects(storage.get("attachments/" + id + "/original"));
  },
);
