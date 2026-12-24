import { createHash } from "node:crypto";

export const digest = (input: unknown) =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");

// #226. Exact, user-reviewed exceptions. Never infer a void from a missing receipt.
const voids = new Set([
  "bf308a834e20444481c19066c2345e5b3b7a1cd3ca660692803cfad8114815d9",
  "99d1972dac644cc3643c3532051779d8c8e5b7e331b87736f499bacede53e7c8",
]);
export function isVoidedReceipt(
  contract: string,
  style: string,
  kind: string,
  demandId: string,
  receiptId: string,
) {
  return voids.has(digest([contract, style, kind, demandId, receiptId]));
}

// Historical purchase decisions imported at version zero, keyed by the complete
// source/material identity. A team revision (including undo) always takes priority.
const decisions = new Map<string, readonly [number, string, string[]]>([
  [
    "aa048abdd983c7ad8bcbf9d8b47fed9b99f224ae4f44e068d0d7f7c9ed009c51",
    [
      732,
      "031ebcea103afb9afdcad7a1d7cf0f11a1119d415b2a00c8b1c52c98c2133edb",
      [
        "bb5864ca7ba6546ced6895e67aa9a3a53741d55598ceb33e1f80841c227296fd",
        "60ad6f41ed06d9fe9a61cdddff3d2675d4dd68d95c6d805988329f8189823b25",
      ],
    ],
  ],
  [
    "0b75455751de44b5704043c97436333fb8680ab76ea9b64598ef6c94f73b4dee",
    [
      550,
      "1baf5485e13c4b1f6b80df28266ac19de116170b0c863db9daba114e5e59ad40",
      [
        "da97b18edf64f42391130aa5a4ff3e4ce03eea51f0abd4c48c3a8b30f86d62bd",
        "0cbb2dad399a092cbdd177f867b94b5dd250c89d6a767326d69e857cdfcd71ab",
      ],
    ],
  ],
]);
export const approvedPurchase = (key: string) => decisions.get(key);
