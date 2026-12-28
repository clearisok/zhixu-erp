import {
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";
import { mkdtemp, rm, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { hash, canonical } from "../ainuoke-source/contract.js";
import {
  EDGE_POLICY,
  ORIGIN_PIN,
  verifyGrant,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import { materialFeed } from "../local-edition/material-feed.js";
import { initialSchedule } from "../local-edition/next-schedule.js";
import { validateCatalogDiagnostic } from "../ainuoke-source/sync-diagnostics.js";
import {
  reliableWorkerFixture,
  selectedConfig,
} from "./selected-source-fixture.js";
import { directoryScope } from "../ainuoke-source/next-directory.js";
import { pointers, type Publication } from "../edge/batch.js";
import { receiver, outbox, type Delivery } from "../edge/journal.js";
import { accept } from "../edge/accept.js";
import type { Freight } from "../local-edition/direct-sync.js";

export async function discovery(count = 14) {
  const { capture } = await validateCatalogDiagnostic(
    reliableWorkerFixture("catalog-discovery", "", [], count),
    selectedConfig,
    { mode: "catalog-discovery", contracts: [] },
    Date.now(),
  );
  assert(capture.mode === "catalog-discovery");
  return { bundle: capture.bundle, requestId: randomUUID(), pending: [] };
}
export function syntheticGrant(binding = hash("site"), directory = hash({})) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const grant: OriginGrant = {
    policy: EDGE_POLICY,
    sourceKey: "syn-source",
    binding,
    epoch: 1,
    originPin: ORIGIN_PIN,
    physical: hash("new"),
    logical: hash("original"),
    tenant: hash("tenant"),
    organization: hash("org"),
    principal: hash("actor"),
    permissions: hash("permissions"),
    directoryScope: directory,
    authorityEvidence: hash("network"),
    comparisonEvidence: hash("pair"),
    phase: "live",
    validFrom: Date.now() - 60000,
    expires: Date.now() + 3600000,
  };
  return verifyGrant(
    {
      grant,
      signature: sign(null, Buffer.from(canonical(grant)), privateKey).toString(
        "base64",
      ),
    },
    publicKey,
    { ...grant, pin: hash(grant) },
  );
}
export async function edgeFixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), "edge-test-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const [target, local, sender, receipts] = [
    "target",
    "local",
    "sender",
    "receipts",
  ].map((name) => join(base, name));
  for (const path of [target, local, sender, receipts])
    await mkdir(path, { mode: 0o700 });
  const scope = {
    sourceKey: "syn-source",
    owner: "SYN",
    contracts: [],
    accountFingerprint: hash("original"),
  };
  const install = "synthetic";
  const remote = materialFeed(target, install, scope);
  const d = await discovery();
  const grant = syntheticGrant(
    remote.binding,
    hash(directoryScope(d.bundle.discoveryAfter[0].rows[0].values)),
  );
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const secret = randomBytes(32);
  await remote.directory.write(d);
  await remote.publish({
    active: [],
    known: [],
    scope: hash(["next-material.v1", scope]),
    results: new Map(),
    review: 0,
    checkedAt: new Date().toISOString(),
  });
  const table = { rows: [["synthetic"]], fields: ["id"], report: "example" };
  await remote.freight.write({
    requestId: d.requestId,
    at: new Date().toISOString(),
    materials: table,
    invoices: table,
    declarations: table,
    contracts: [],
  } as Freight);
  await remote.saveSchedule(initialSchedule());
  const copies: Publication[] = [];
  for (const channel of [
    "directory",
    "material",
    "freight",
    "schedule",
  ] as const) {
    const pointer = await readFile(join(target, pointers[channel]));
    const env = JSON.parse(pointer.toString());
    const file = (env.meta ?? env.manifest)?.file;
    copies.push({
      channel,
      pointer,
      body: file ? await readFile(join(target, file)) : undefined,
    });
  }
  let validations = 0,
    consumption = true,
    allowed = true;
  const limits = { quota: 1e9, reserve: 0 };
  const buildReceiver = () =>
    receiver({
      root: receipts,
      feed: target,
      grant,
      key: publicKey,
      limits,
      fence: async () => assert(allowed),
      consumed: async () => consumption,
      accept: async (h, p) => {
        validations++;
        await accept(target, install, scope, grant, h, p);
      },
    });
  const send = buildReceiver();
  const box = (transport: Delivery = send) =>
    outbox({
      root: sender,
      feed: local,
      grant,
      signing: privateKey,
      secret,
      send: transport,
      limits,
    });
  const client = box();
  await client.seed(copies);
  await client.restore();
  const writer = (b = client) =>
    materialFeed(local, install, scope, b.transfer);
  return {
    target,
    local,
    sender,
    receipts,
    scope,
    remote,
    box,
    send,
    writer,
    grant,
    privateKey,
    publicKey,
    secret,
    buildReceiver,
    pause() {
      allowed = false;
    },
    consume(v: boolean) {
      consumption = v;
    },
    count() {
      return validations;
    },
  };
}
