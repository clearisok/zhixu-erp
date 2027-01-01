import { createHash, verify, type KeyObject } from "node:crypto";
import { canonical, hash, sourceKeyValid, SourceError } from "./contract.js";
import type { CollectorConfig } from "./collector.js";
import { directoryScope } from "./next-directory.js";
import type { AdditionDiscoveryBundle } from "./additions.js";

// Keep the address itself in the deployment file. This is an exact origin pin,
// not an RFC1918 wildcard, DNS lookup or a general HTTP exception.
export const EDGE_POLICY = "next-intranet-284-v1";
export const ORIGIN_PIN =
  "691d89ae50b811e85ea315abfae0f4e4b8c5b3cecfaaced7296fd4391adfa92d";
export const digest = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
export const hex = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
function deny(): never {
  throw new SourceError("source_account_mismatch");
}

export type OriginGrant = {
  policy: typeof EDGE_POLICY;
  sourceKey: string;
  binding: string;
  epoch: number;
  originPin: string;
  physical: string;
  logical: string;
  tenant: string;
  organization: string;
  principal: string;
  permissions: string;
  directoryScope: string;
  authorityEvidence: string;
  comparisonEvidence: string | null;
  phase: "verify" | "live";
  validFrom: number;
  expires: number;
};
const keys =
  "authorityEvidence,binding,comparisonEvidence,directoryScope,epoch,expires,logical,organization,originPin,permissions,phase,physical,policy,principal,sourceKey,tenant,validFrom";
const verified = new WeakSet<OriginGrant>();
export function verifyGrant(
  input: unknown,
  authority: KeyObject,
  expected: {
    sourceKey: string;
    binding: string;
    logical: string;
    epoch: number;
    phase: OriginGrant["phase"];
    pin: string;
  },
  now = Date.now(),
): Readonly<OriginGrant> {
  const envelope = input as { grant: OriginGrant; signature: string };
  const g = envelope?.grant;
  if (
    !g ||
    Object.keys(envelope).sort().join() !== "grant,signature" ||
    Object.keys(g).sort().join() !== keys ||
    g.policy !== EDGE_POLICY ||
    !sourceKeyValid(g.sourceKey) ||
    g.sourceKey !== expected.sourceKey ||
    g.originPin !== ORIGIN_PIN ||
    g.phase !== expected.phase ||
    !["verify", "live"].includes(g.phase) ||
    g.epoch !== expected.epoch ||
    !Number.isSafeInteger(g.epoch) ||
    g.epoch < 1 ||
    !Number.isSafeInteger(g.validFrom) ||
    !Number.isSafeInteger(g.expires) ||
    now < g.validFrom ||
    now >= g.expires ||
    g.binding !== expected.binding ||
    g.logical !== expected.logical ||
    g.logical === g.physical ||
    ![
      g.binding,
      g.logical,
      g.physical,
      g.tenant,
      g.organization,
      g.principal,
      g.permissions,
      g.directoryScope,
      g.authorityEvidence,
    ].every(hex) ||
    (g.phase === "live"
      ? !hex(g.comparisonEvidence)
      : g.comparisonEvidence !== null) ||
    hash(g) !== expected.pin ||
    authority.type !== "public" ||
    authority.asymmetricKeyType !== "ed25519" ||
    typeof envelope.signature !== "string" ||
    !/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature) ||
    !verify(
      null,
      Buffer.from(canonical(g)),
      authority,
      Buffer.from(envelope.signature, "base64"),
    )
  )
    deny();
  const copy = Object.freeze({ ...g });
  verified.add(copy);
  return copy;
}
export function requireCurrent(g: OriginGrant) {
  const now = Date.now();
  if (!verified.has(g) || now < g.validFrom || now >= g.expires) deny();
}
export function exactOrigin(origin: string) {
  if (typeof origin !== "string" || digest(origin) !== ORIGIN_PIN) deny();
  return origin;
}
const permits = new WeakMap<CollectorConfig, OriginGrant>();
export function edgeConfig(
  grant: OriginGrant,
  origin: string,
  username: string,
  password: string,
  legacyOrigin: string,
): CollectorConfig {
  requireCurrent(grant);
  const user = username.normalize("NFKC").trim();
  if (
    !user ||
    !password ||
    hash({ origin: exactOrigin(origin), username: user }) !== grant.physical ||
    hash({ origin: legacyOrigin, username: user }) !== grant.logical
  )
    deny();
  const config: CollectorConfig = Object.freeze({
    sourceKey: grant.sourceKey,
    baseUrl: origin,
    transportPolicy: EDGE_POLICY,
    username,
    password,
    operatorUsername: "next-material",
    materialReport: "6087051",
  });
  permits.set(config, grant);
  return config;
}
// A JSON config cannot opt into the exception. parseCollectorConfig must also
// preserve the original frozen object so that a spread cannot inherit authority.
export function grantFor(config: CollectorConfig) {
  if (config.transportPolicy !== EDGE_POLICY) return;
  const g = permits.get(config);
  if (!g) deny();
  requireCurrent(g);
  exactOrigin(config.baseUrl);
  return g;
}
export function checkDirectoryScope(
  g: OriginGrant,
  bundle: AdditionDiscoveryBundle,
) {
  requireCurrent(g);
  for (const pages of [bundle.discoveryBefore, bundle.discoveryAfter]) {
    if (!pages.length || !pages.some((p) => p.rows.length)) deny();
    for (const page of pages)
      for (const row of page.rows) {
        if (hash(directoryScope(row.values)) !== g.directoryScope)
          throw new SourceError("source_scope_mismatch");
      }
  }
}
