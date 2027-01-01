// Offline issuance. No credentials in argv/stdout, no network access. Supply
// the independently checked management evidence and a read-only existing feed.
// Sign once for verification. A separately signed successful match is mandatory
// for live. The private signing key is never part of a runtime directory.
import {
  createPrivateKey,
  createPublicKey,
  randomUUID,
  sign,
  X509Certificate,
} from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import {
  hash,
  canonical,
} from "../../dist/server/server/ainuoke-source/contract.js";
import { APPROVED_HTTP_ORIGIN } from "../../dist/server/server/ainuoke-source/collector.js";
import {
  EDGE_POLICY,
  ORIGIN_PIN,
  exactOrigin,
  digest,
  hex,
  verifyGrant,
} from "../../dist/server/server/ainuoke-source/edge-policy.js";
import { directoryScope } from "../../dist/server/server/ainuoke-source/next-directory.js";
import { checkMaterialTrial } from "../../dist/server/server/ainuoke-source/material-trial.js";
import {
  materialFeed,
  privateInput,
} from "../../dist/server/server/local-edition/material-feed.js";
import {
  assertJuntoBuild,
  juntoHost,
} from "../../dist/server/server/local-edition/junto.js";
import { readFile } from "node:fs/promises";
import { confirmed } from "../../dist/server/server/edge/attestation.js";
import { ensure, read, atomic } from "../../dist/server/server/edge/files.js";
import { tailAddress } from "../../dist/server/server/edge/network.js";
import { code } from "../../dist/server/server/edge/status.js";

const root = "/issuer";
const bytes = (n) => read(join(root, n), 65536);
const text = async (n) => (await bytes(n)).toString().trim();
const json = async (n) => JSON.parse(await text(n));
const cert = async (n) => new X509Certificate(await bytes(n + "/tls.crt"));
const put = (name, object) =>
  atomic(join(root, name), Buffer.from(JSON.stringify(object)), 0o400, true);

async function issue() {
  process.umask(0o077);
  const phase = process.argv[2],
    live = phase === "live";
  ensure(
    process.getuid() === 10001 &&
      process.getgid() === 65534 &&
      (live || phase === "verify"),
  );
  const revision = process.env.WEAVEOPS_REVISION;
  assertJuntoBuild(
    JSON.parse(await readFile("dist/client/build-info.json", "utf8")),
    revision,
  );
  const auth = await json("evidence.json");
  ensure(
    auth.revision === revision &&
      auth.policy === EDGE_POLICY &&
      auth.originPin === ORIGIN_PIN &&
      Object.keys(auth).sort().join() ===
        "approval,continuity,originPin,plan,policy,readOnly,revision,route" &&
      [
        auth.approval,
        auth.continuity,
        auth.plan,
        auth.readOnly,
        auth.route,
      ].every(hex),
    "edge_authorization",
  );
  const origin = exactOrigin(await text("edge-origin"));
  const user = (await privateInput("/private/username"))
    .normalize("NFKC")
    .trim();
  ensure(user.length > 0);
  const logical = hash({ origin: APPROVED_HTTP_ORIGIN, username: user }),
    physical = hash({ origin, username: user });
  const raw = JSON.parse(await privateInput("/private/pins.json"));
  const scope = checkMaterialTrial(raw, raw.sourceKey, logical);
  const installation = JSON.parse(await privateInput("/private/install.json"));
  ensure(
    installation.target === juntoHost &&
      typeof installation.id === "string" &&
      installation.id,
  );
  const feed = materialFeed("/material-feed", installation.id, scope);
  const directory = await feed.directory.load();
  ensure(directory && (await feed.previous()) && (await feed.loadSchedule()));
  const set = new Set();
  for (const pages of [
    directory.value.bundle.discoveryBefore,
    directory.value.bundle.discoveryAfter,
  ]) {
    ensure(pages.length);
    for (const page of pages)
      for (const r of page.rows) set.add(hash(directoryScope(r.values)));
  }
  ensure(set.size === 1, "edge_ambiguous_scope");
  const scopeDigest = [...set][0];
  const publicUser = digest(
    execFileSync(
      "python3",
      [
        "-B",
        "-c",
        "import sys;sys.stdout.buffer.write(sys.stdin.read().casefold().encode())",
      ],
      { input: user, stdio: ["pipe", "pipe", "ignore"] },
    ),
  );
  const local = tailAddress(await text("receiver.ip")),
    peer = tailAddress(await text("collector.ip"));
  ensure(local !== peer);
  const authority = createPublicKey(await bytes("authority.pub")),
    secret = createPrivateKey(await bytes("authority.key"));
  const server = await cert("receiver"),
    sender = await cert("public"),
    personal = await cert("personal");
  const ca = new X509Certificate(await bytes("ca.crt"));
  for (const item of [server, sender, personal]) {
    ensure(
      item.verify(ca.publicKey) &&
        item.validFromDate <= new Date() &&
        item.validToDate.getTime() > Date.now() + 3 * 86400000,
    );
  }
  ensure(
    server.checkHost("edge-receiver.invalid") &&
      sender.checkHost("edge-public.invalid") &&
      personal.checkHost("edge-personal.invalid"),
  );
  const pins = {
    serverPin: digest(server.raw),
    clientPins: { public: digest(sender.raw), personal: digest(personal.raw) },
  };
  const binding = feed.binding,
    sourceKey = scope.sourceKey;
  // The current directory can omit tenancy fields. These are digests of the
  // documented continuity attestation, not invented ERP identifiers.
  const originIdentity = {
    sourceKey,
    binding,
    logical,
    physical,
    policy: EDGE_POLICY,
    originPin: ORIGIN_PIN,
    principal: hash([sourceKey, logical, publicUser]),
    directoryScope: scopeDigest,
    tenant: hash(["attested-tenant", auth.continuity, sourceKey, binding]),
    organization: hash([
      "attested-organization",
      auth.continuity,
      sourceKey,
      binding,
    ]),
    permissions: hash([auth.approval, auth.readOnly, scopeDigest, scope]),
    authorityEvidence: hash([auth, pins, local, peer]),
  };
  let owners = { public: randomUUID(), personal: randomUUID() };
  let comparisonEvidence = null;
  if (live) {
    const config = await json("verify/receiver/edge.json");
    const previous = verifyGrant(
      await json("verify/receiver/grant.json"),
      authority,
      config,
    );
    ensure(
      previous.phase === "verify" &&
        previous.epoch === 1 &&
        Object.entries(originIdentity).every(([k, v]) => previous[k] === v),
      "edge_origin_drift",
    );
    owners = config.owners;
    comparisonEvidence = confirmed(
      previous,
      await json("comparison.json"),
      createPublicKey(await bytes("receiver/sender.pub")),
    );
  }
  const now = Date.now(),
    epoch = live ? 2 : 1;
  const grant = {
    ...originIdentity,
    epoch,
    phase,
    validFrom: now - 15000,
    expires: now + (live ? 365 * 86400000 : 3 * 86400000),
    comparisonEvidence,
  };
  const envelope = {
    grant,
    signature: sign(null, Buffer.from(canonical(grant)), secret).toString(
      "base64",
    ),
  };
  const pin = hash(grant);
  await mkdir(join(root, phase), { mode: 0o700 });
  for (const site of live
    ? ["receiver", "public", "personal"]
    : ["receiver", "public"]) {
    const cfg = {
      site,
      local: site === "receiver" ? local : peer,
      peer: site === "receiver" ? peer : local,
      pin,
      epoch,
      phase,
      publicUser,
      owners,
      ...pins,
      logical,
      sourceKey,
      binding,
    };
    verifyGrant(envelope, authority, cfg);
    const dir = join(phase, site);
    await mkdir(join(root, dir), { mode: 0o700 });
    await put(join(dir, "grant.json"), envelope);
    await put(join(dir, "edge.json"), cfg);
  }
  // Enabling is a separate handover step after the previous owner exits.
  await atomic(
    join(root, phase, "activation.pin"),
    Buffer.from(pin),
    0o400,
    true,
  );
  console.log(
    JSON.stringify({ phase, epoch, revision, signed: true, at: now }),
  );
}
issue().catch((e) => {
  console.error(code(e));
  process.exitCode = 1;
});
