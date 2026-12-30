import { domesticEnabled } from "../local-edition/issue-evidence.js";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { atomic, ensure } from "./files.js";
import { unpack, type Publication } from "./batch.js";
import { hash } from "../ainuoke-source/contract.js";

// Separate mount. The web process never gets a writable handle to the feed.
// Only consumed pointer hashes leave this mount, never response bodies.
export function acknowledgement(path: string, binding: string) {
  let last = "";
  return async (
    directory: string | undefined,
    freight: string | undefined,
    material: string,
  ) => {
    const orderDetails =
      process.env.WEAVEOPS_NEXT_ORDER_DETAILS === "1" ? directory : undefined;
    const record = JSON.stringify({
      binding,
      directory,
      freight,
      material,
      orderDetails,
      domesticIssues: domesticEnabled() ? freight : undefined,
    });
    if (record === last) return;
    await atomic(join(path, "observed.json"), Buffer.from(record), 0o640);
    last = record;
  };
}
export async function consumed(
  path: string,
  binding: string,
  p: Publication,
  uid = 65534,
) {
  if (!["directory", "material", "freight"].includes(p.channel)) return true;
  const file = await open(
    join(path, "observed.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((e) => {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  });
  if (!file) return false;
  try {
    const stat = await file.stat();
    ensure(
      stat.uid === uid &&
        stat.isFile() &&
        !(stat.mode & 0o037) &&
        stat.size <= 1024,
      "edge_ack_invalid",
    );
    const data = JSON.parse((await file.readFile()).toString());
    ensure(data.binding === binding, "edge_ack_site");
    const envelope = JSON.parse(p.pointer.toString());
    ensure(
      hash(envelope.meta ?? envelope.manifest) === envelope.hash,
      "edge_ack_invalid",
    );
    if (data[p.channel] !== envelope.hash) return false;
    if (p.channel === "freight" && (await unpack(p)).value.materials?.issues !== undefined)
      return domesticEnabled() && data.domesticIssues === envelope.hash;
    if (
      p.channel === "directory" &&
      (await unpack(p)).value.orders !== undefined
    )
      return (
        process.env.WEAVEOPS_NEXT_ORDER_DETAILS === "1" &&
        data.orderDetails === envelope.hash
      );
    return true;
  } finally {
    await file.close();
  }
}
