import { constants } from "node:fs";
import { link, open, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { AttachmentStorage } from "../attachments/storage.js";

const stat = (b: Buffer) => ({
  byteSize: b.length,
  sha256: createHash("sha256").update(b).digest("hex"),
});

// The original object IDs are preserved. New attachments are stored only on
// this machine. There is deliberately no S3 client, credential, or delete path.
export function localObjects(
  folder: string,
  installId: string,
): AttachmentStorage {
  function file(key: string) {
    const id =
      /^attachments\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/original$/u.exec(
        key,
      );
    if (!id) throw Error("invalid_attachment_key");
    return join(folder, id[1]);
  }

  async function read(key: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    try {
      const fd = await open(
        file(key),
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        const info = await fd.stat();
        if (
          !info.isFile() ||
          (info.mode & 0o077) !== 0 ||
          info.uid !== process.getuid?.()
        )
          throw Error("private_regular_file_required");
        return await fd.readFile({ signal });
      } finally {
        await fd.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  return {
    provider: "local",
    container: installId,
    async put(key, bytes) {
      const dest = file(key),
        temp = join(folder, "." + randomUUID());
      await writeFile(temp, bytes, { mode: 0o600, flag: "wx", flush: true });
      try {
        await link(temp, dest); // never replace a file already referenced by a snapshot
      } finally {
        await unlink(temp);
      }
      return stat(bytes);
    },
    async head(key, signal) {
      const b = await read(key, signal);
      return b && stat(b);
    },
    async get(key, signal) {
      const b = await read(key, signal);
      return b && Readable.from([b]);
    },
    async remove() {
      throw Error("attachment_deletion_disabled");
    },
  };
}
