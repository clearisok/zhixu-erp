// Run only inside a disposable network=none container. No credentials or
// production pointers mounted. Keep the transport guard and request charges
// active even though the actual SDK response is synthetic.
import assert from "node:assert/strict";
import { captureOrderColors, verifyOrderRead } from "../../dist/server/server/ainuoke-source/next-order-capture.js";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { spawn } from "node:child_process";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import {
  hash,
  canonical,
} from "../../dist/server/server/ainuoke-source/contract.js";
import { APPROVED_HTTP_ORIGIN } from "../../dist/server/server/ainuoke-source/collector.js";
import {
  EDGE_POLICY,
  ORIGIN_PIN,
  digest,
  exactOrigin,
  edgeConfig,
  verifyGrant,
} from "../../dist/server/server/ainuoke-source/edge-policy.js";
import { createSessionCollector } from "../../dist/server/server/ainuoke-source/session-collector.js";
import { validateMaterialCapture } from "../../dist/server/server/ainuoke-source/material-recapture.js";
import { projectTrialMaterials } from "../../dist/server/server/ainuoke-source/material-trial.js";
import { materialFeed } from "../../dist/server/server/local-edition/material-feed.js";
import {
  probe,
  validateEvidence,
} from "../../dist/server/server/edge/handover.js";
import {
  attest,
  confirmed,
} from "../../dist/server/server/edge/attestation.js";

assert.deepEqual(await readdir("/sys/class/net"), ["lo"]);
assert.deepEqual(await readdir("/private"), ["edge-origin"]);
for (const d of ["/edge-state", "/material-feed", "/run/edge"])
  assert.deepEqual(await readdir(d), []);
const origin = exactOrigin(
  (await readFile("/private/edge-origin", "utf8")).trim(),
);
const username = "synthetic-user",
  password = "test-only-credential";
const logical = hash({ origin: APPROVED_HTTP_ORIGIN, username }),
  physical = hash({ origin, username });
const sourceKey = "syn-next",
  contracts = Array.from({ length: 13 }, (_, i) => ({
    sourceId: String(i + 1),
    contract: "SYN-SALES-" + (i + 1),
    due: "2027-01-04",
  }));
const scope = {
  owner: "SYN",
  contracts,
  accountFingerprint: logical,
  sourceKey,
};
const feed = materialFeed("/material-feed", "isolated-test", scope);
const keys = generateKeyPairSync("ed25519"),
  sender = generateKeyPairSync("ed25519");
const grant = (phase, epoch, comparisonEvidence) => {
  const g = {
    policy: EDGE_POLICY,
    originPin: ORIGIN_PIN,
    binding: feed.binding,
    sourceKey,
    epoch,
    phase,
    comparisonEvidence,
    logical,
    physical,
    principal: hash(username),
    tenant: hash("fixture"),
    organization: hash("test"),
    permissions: hash("read"),
    authorityEvidence: hash("synthetic"),
    directoryScope: hash({}),
    validFrom: Date.now() - 60000,
    expires: Date.now() + 3600000,
  };
  return verifyGrant(
    {
      grant: g,
      signature: sign(
        null,
        Buffer.from(canonical(g)),
        keys.privateKey,
      ).toString("base64"),
    },
    keys.publicKey,
    { ...g, pin: hash(g) },
  );
};
const mock = `
from unittest.mock import patch
import sys
sys.path.insert(0,'/fixtures')
from selected_source_fixture import FakeSelectedTransport,mutate_rows
from ainuoke_bridge.session_worker import main
from ainuoke_bridge.edge_guard import check
def change(report,page,data):
    if report==6086103:
        mutate_rows(data, lambda rows:[r.update(DeliveryDate="2027-01-04",userName="SYN",FSingleName="SYN",MSingleName="SYN") for r in rows])
    if report==6087051:
        def amend(rows):
            for r in rows:
                sid=r["ExpContractNo"].split("-")[-1]
                r.update(id=sid,ExpContractID=sid,ExpContractDetailID=sid)
                for k in ("cgnum","cgdh","cgrq","SupplierName","rknum","rkdh","rkrq","CYNum","cydh","cyrq","OutStoreNum","ckdh","ckrq"):
                    r.pop(k,None)
        mutate_rows(data,amend)
    if report in (6086257,6086259):
        data["reportId"]=report
transport=FakeSelectedTransport(change,total=718)
def guarded(self,**kw):
    check(kw['url'],kw['method'],kw['body'],kw['timeout'])
    return transport.request(**kw)
with patch("ainuoke_bridge.server_source.ProtectedTransport.request",guarded),patch("socket.socket.connect",side_effect=AssertionError):
    raise SystemExit(main())
`;
const owner = () =>
  createSessionCollector((command, args, opts) =>
    spawn(command, ["-B", "-c", mock], opts),
  );
const config = async (g) => {
  const issued = Date.now();
  await writeFile(
    "/run/edge/lease.json",
    JSON.stringify({
      role: g.phase === "verify" ? "verify" : "public",
      grant: hash(g),
      issued,
      until: issued + 85000,
      publicUser: digest(username),
    }),
  );
  return edgeConfig(g, origin, username, password, APPROVED_HTTP_ORIGIN);
};
await mkdir("/edge-state/audit");
const historical = owner(),
  verifying = owner();
let stage = "prior";
try {
  const cfg = await config(grant("live", 1, hash("prior")));
  const window = { key: randomUUID() },
    options = { capturePolicy: "integrity-v2", nextWindow: window.key };
  const discovery = { mode: "catalog-discovery", contracts: [] };
  const earlier = await historical.collect(cfg, discovery, options);
  const { capture } = await validateMaterialCapture(
    earlier,
    cfg,
    discovery,
    Date.now(),
    true,
    window,
  );
  window.directory = capture.preview;
  stage = "order-only";
  const order = await captureOrderColors(cfg, historical, window, contracts[0].contract, Date.now);
  assert.equal(order.contract, contracts[0].contract);
  assert.ok("pages" in order);
  verifyOrderRead(order, Date.now());
  for (const [p] of [order.pages, order.verification]) {
    assert.equal(p.reportId, "6087105");
    assert.equal(p.total, 1);
    assert.equal(p.rows[0].values.BillNo, order.contract);
  }
  await feed.directory.write({
    requestId: randomUUID(),
    bundle: capture.bundle,
    pending: [],
  });
  stage = "sample";
  const t = contracts[0],
    one = { mode: "catalog-contracts", contracts: [t.contract] };
  const raw = await historical.collect(cfg, one, {
    ...options,
    nextDemands: true,
  });
  delete raw.nextDemands;
  const detail = await validateMaterialCapture(
    raw,
    cfg,
    one,
    Date.now(),
    true,
    window,
  );
  const picked = detail.capture.contracts[t.contract];
  if (picked.code) throw Error(picked.code);
  const r = picked.materials.rows[0],
    at = picked.materials.capturedAt;
  const view = projectTrialMaterials(
    t,
    { styleNo: r.order.styleNo, insideOrderNo: r.order.insideOrderNo ?? "" },
    r.pages,
    true,
  );
  assert(view.rows.every((x) => !x.purchases.length && !x.inbounds.length));
  await feed.publish({
    scope: hash(["next-material.v1", scope]),
    checkedAt: at,
    known: contracts,
    active: [t],
    review: 0,
    results: new Map([
      [t.sourceId, { attemptedAt: at, lastGood: { at, view } }],
    ]),
  });
  historical.close();
  stage = "probe";
  const verify = grant("verify", 2, null);
  await mkdir("/edge-state/probe");
  await writeFile("/edge-state/probe/start", String(Date.now()));
  const proof = await probe(
    verify,
    feed,
    await config(verify),
    verifying,
    async () => {},
  );
  stage = "match";
  assert.equal(proof.match.count, 718);
  const receipt = attest(verify, proof, sender.privateKey);
  await validateEvidence(
    grant("live", 3, confirmed(verify, receipt, sender.publicKey)),
    proof,
    feed,
  );
  const charges = await readdir("/edge-state/probe");
  const count = (k) => charges.filter((x) => x.startsWith(k + "-")).length;
  assert.equal(count("login"), 1);
  assert(count("directory") > 1 && count("directory") <= 56);
  assert(count("detail") > 0 && count("detail") <= 8);
  assert.equal(count("cost"), 0);
  console.log(
    JSON.stringify({
      offline: true,
      match: true,
      login: count("login"),
      directory: count("directory"),
      detail: count("detail"),
    }),
  );
} catch (e) {
  console.error(
    stage,
    e.name,
    String(e.code ?? e.message).slice(0, 65),
    e.stack?.split("\n").slice(1, 4),
  );
  process.exitCode = 1;
} finally {
  historical.close();
  verifying.close();
}
