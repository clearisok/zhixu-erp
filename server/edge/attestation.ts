import { sign, verify, type KeyObject } from "node:crypto";
import { canonical, hash } from "../ainuoke-source/contract.js";
import {
  hex,
  requireCurrent,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import { ensure } from "./files.js";
import type { Evidence } from "./handover.js";

// No source records or credentials leave the isolated probe. The offline
// authority signs a live grant only after the sender has proved a match.
export function attest(g: OriginGrant, result: Evidence, key: KeyObject) {
  requireCurrent(g);
  ensure(
    g.phase === "verify" &&
      result.epoch === g.epoch &&
      result.binding === g.binding &&
      result.physical === g.physical &&
      result.logical === g.logical &&
      result.authority === g.authorityEvidence &&
      result.source === g.sourceKey &&
      result.match.count > 0 &&
      result.detail !== null &&
      hex(result.detail),
    "edge_sample_required",
  );
  const match = {
    pin: hash(g),
    proof: hash(result),
    at: result.match.at,
    epoch: g.epoch,
  };
  return {
    match,
    signature: sign(null, Buffer.from(canonical(match)), key).toString(
      "base64",
    ),
  };
}
export function confirmed(
  g: OriginGrant,
  receipt: ReturnType<typeof attest>,
  key: KeyObject,
  now = Date.now(),
) {
  requireCurrent(g);
  const { match, signature } = receipt;
  const age = now - Date.parse(match.at);
  ensure(
    g.phase === "verify" &&
      match.pin === hash(g) &&
      match.epoch === g.epoch &&
      hex(match.proof) &&
      age >= -10000 &&
      age < 540000 &&
      key.type === "public" &&
      key.asymmetricKeyType === "ed25519" &&
      verify(
        null,
        Buffer.from(canonical(match)),
        key,
        Buffer.from(signature, "base64"),
      ),
    "edge_unconfirmed_origin",
  );
  return match.proof;
}
