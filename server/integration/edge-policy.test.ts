import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { canonical, hash } from "../ainuoke-source/contract.js";
import {
  accountFingerprint,
  parseCollectorConfig,
  APPROVED_HTTP_ORIGIN,
  APPROVED_HTTP_POLICY,
} from "../ainuoke-source/collector.js";
import {
  checkDirectoryScope,
  EDGE_POLICY,
  edgeConfig,
  ORIGIN_PIN,
  requireCurrent,
  verifyGrant,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import type { AdditionDiscoveryBundle } from "../ainuoke-source/additions.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const scope = { tenantId: "tenant-a", PermissionScope: "scope" };
const base: OriginGrant = {
  policy: EDGE_POLICY,
  sourceKey: "syn-source",
  binding: hash("site"),
  epoch: 2,
  originPin: ORIGIN_PIN,
  physical: hash("new"),
  logical: hash("old"),
  tenant: hash("tenant-a"),
  organization: hash("org"),
  principal: hash("actor"),
  permissions: hash("permissions"),
  directoryScope: hash(scope),
  authorityEvidence: hash("company"),
  comparisonEvidence: hash("paired-read"),
  phase: "live",
  validFrom: Date.now() - 1000,
  expires: Date.now() + 60000,
};
function envelope(grant: OriginGrant) {
  return {
    grant,
    signature: sign(null, Buffer.from(canonical(grant)), privateKey).toString(
      "base64",
    ),
  };
}
const expected = { ...base, pin: hash(base) };
test("the signed migration cannot be copied, edited, used for another install or rolled back", () => {
  const signed = envelope(base);
  const g = verifyGrant(signed, publicKey, expected);
  requireCurrent(g);
  assert.ok(Object.isFrozen(g));
  assert.throws(() => requireCurrent({ ...g }));
  for (const delta of [
    { epoch: 1 },
    { binding: hash("elsewhere") },
    { physical: base.logical },
    { sourceKey: "other" },
    { tenant: hash("other") },
    { originPin: hash("arbitrary") },
    { comparisonEvidence: null },
    { phase: "verify" as const },
  ]) {
    const changed = { ...base, ...delta };
    assert.throws(() =>
      verifyGrant({ ...signed, grant: changed }, publicKey, {
        ...expected,
        pin: hash(changed),
      }),
    );
    assert.throws(() => verifyGrant(envelope(changed), publicKey, expected));
  }
  assert.throws(() => verifyGrant(signed, publicKey, expected, base.expires));
  assert.throws(() =>
    verifyGrant(signed, publicKey, expected, base.validFrom - 1),
  );
  assert.throws(() =>
    verifyGrant(signed, generateKeyPairSync("ed25519").publicKey, expected),
  );
  const verify = {
    ...base,
    phase: "verify" as const,
    comparisonEvidence: null,
  };
  assert.throws(() =>
    verifyGrant(envelope(verify), publicKey, {
      ...expected,
      pin: hash(verify),
    }),
  );
  assert.equal(
    verifyGrant(envelope(verify), publicKey, { ...verify, pin: hash(verify) })
      .phase,
    "verify",
  );
});
test("every row and both passes retain the attested directory permissions", () => {
  const g = verifyGrant(envelope(base), publicKey, expected);
  const pages = (values: object) => [{ rows: [{ values: scope }, { values }] }];
  const bundle = (values: object) =>
    ({
      discoveryBefore: pages(scope),
      discoveryAfter: pages(values),
    }) as unknown as AdditionDiscoveryBundle;
  checkDirectoryScope(g, bundle({ ...scope, other: "changed" }));
  for (const v of [
    {},
    { ...scope, tenantId: "tenant-b" },
    { ...scope, PermissionScope: "all" },
  ])
    assert.throws(
      () => checkDirectoryScope(g, bundle(v)),
      /source_scope_mismatch/,
    );
});
test("no JSON flag can opt in, no D109 fallback, physical fingerprint remains origin-specific", () => {
  const cfg = {
    sourceKey: "syn-source",
    baseUrl: APPROVED_HTTP_ORIGIN,
    username: " Ａ ",
    password: "sample",
    operatorUsername: "next-material",
    transportPolicy: APPROVED_HTTP_POLICY,
  };
  const legacy = parseCollectorConfig(cfg);
  assert.equal(
    accountFingerprint(legacy),
    hash({ origin: cfg.baseUrl, username: "A" }),
  );
  const g = verifyGrant(envelope(base), publicKey, expected);
  for (const baseUrl of [
    APPROVED_HTTP_ORIGIN,
    "http://example.invalid",
    "http://127.0.0.1",
    "https://example.invalid",
  ]) {
    assert.throws(() =>
      parseCollectorConfig({ ...cfg, baseUrl, transportPolicy: EDGE_POLICY }),
    );
    assert.throws(() =>
      edgeConfig(g, baseUrl, "A", "sample", APPROVED_HTTP_ORIGIN),
    );
  }
  assert.notEqual(
    accountFingerprint({ ...legacy, baseUrl: "https://example.invalid" }),
    accountFingerprint(legacy),
  );
});
