import { crc32 } from "node:zlib";

// Only the isolated decoder signals this permanent condition. Never modify or re-encode the source.
export const PNG_DATA_MISMATCH_EXIT = 42;
export function pngDataMismatch(bytes: Buffer) {
  for (let start = 8; start + 12 <= bytes.length;) {
    const end = start + 8 + bytes.readUInt32BE(start);
    if (end + 4 > bytes.length) return false; // incomplete or unknown input stays on the normal failure path
    const kind = bytes.toString("latin1", start + 4, start + 8);
    if (kind === "IEND") break;
    if (kind === "IDAT" && crc32(bytes.subarray(start + 4, end)) !== bytes.readUInt32BE(end)) return true;
    start = end + 4;
  }
  return false;
}
