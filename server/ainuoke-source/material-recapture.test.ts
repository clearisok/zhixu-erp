import assert from "node:assert/strict";
import test from "node:test";
import {
  reliableWorkerFixture,
  selectedConfig,
} from "../integration/selected-source-fixture.js";
import { SourceError } from "./contract.js";
import {
  materialRetry,
  validateMaterialCapture,
} from "./material-recapture.js";
import type { ReliableEnvelope } from "./reliable-capture.js";
import type { RequestDiagnostic } from "./sync-diagnostics.js";

const cfg = {
  ...selectedConfig,
  operatorUsername: "next-material",
  materialReport: "6087051" as const,
};
const request = {
  mode: "catalog-contracts" as const,
  contracts: ["SYN-SALES-1"],
};
function fixture(mutation = "") {
  const raw = reliableWorkerFixture(
    request.mode,
    mutation,
    request.contracts,
    3,
    cfg.materialReport,
  ) as {
    schemaVersion: string;
    capture: ReliableEnvelope;
    requests: RequestDiagnostic[];
  };
  raw.schemaVersion = "ainuoke-session-diagnostics.v1";
  return raw;
}
const clean = fixture();
type Raw = typeof clean;
const last = (raw: Raw) => raw.capture.reads.at(-1)!.pages[0].rows[2].values;
function changed() {
  const raw = structuredClone(clean);
  last(raw).InsideOrderNo = "STYLE-NEW";
  return raw;
}
async function rejected(raw: Raw, live = true, config = cfg) {
  try {
    await validateMaterialCapture(raw, config, request, Date.now(), live);
  } catch (error) {
    assert.ok(error instanceof SourceError);
    return error;
  }
  assert.fail("inconsistent capture was accepted");
}

test("Next rejects a drift even on a different order, then accepts only a new complete pair", async () => {
  for (const change of [
    { InsideOrderNo: "UPDATED" },
    { InsideOrderNo: "UPDATED", Num: 105 },
    { DeliveryDate: "2026-11-02" },
  ]) {
    const raw = structuredClone(clean);
    Object.assign(last(raw), change);
    const error = await rejected(raw);
    assert.equal(
      error.code,
      change.InsideOrderNo
        ? "material_factory_style_changed"
        : "catalog_business_content_changed",
    );
    assert.deepEqual(
      [0, 1, 2].map((i) => materialRetry(error, i, true, true)),
      [60000, 300000, null].map((delay) => ({ delay, canDefer: true })),
    );
    assert.equal(materialRetry(error, 2, true, false), null);
    assert.equal(materialRetry(error, 0, false, true), null);
    const fresh = structuredClone(clean);
    for (const r of fresh.capture.reads.filter((r) => r.contract === null))
      Object.assign(r.pages[0].rows[2].values, change);
    const result = await validateMaterialCapture(
      fresh,
      cfg,
      request,
      Date.now(),
      true,
    );
    assert.equal(result.capture.result, "complete");
  }
  const discovery = { mode: "catalog-discovery" as const, contracts: [] as [] };
  const raw = reliableWorkerFixture(discovery.mode, "", [], 3) as Raw;
  raw.schemaVersion = "ainuoke-session-diagnostics.v1";
  raw.requests.shift();
  raw.capture.metrics.logins = 0;
  raw.capture.metrics.httpAttempts--;
  last(raw).InsideOrderNo = "UPDATED";
  await assert.rejects(
    validateMaterialCapture(raw, cfg, discovery, Date.now(), true),
    { message: "material_factory_style_changed" },
  );
});
test("no approval by code alone, legacy, account, field, mixed scope, pagination or trace", async () => {
  const stop = (e: unknown) =>
    assert.equal(materialRetry(e, 0, true, true), null);
  stop(new SourceError("material_factory_style_changed"));
  stop(await rejected(changed(), false));
  stop(await rejected(changed(), true, { ...cfg, operatorUsername: "other" }));
  for (const mutate of [
    (r: Raw) => {
      last(r).InsideOrderNo = "  ";
    },
    (r: Raw) => {
      last(r).InsideOrderNo = null;
    },
    (r: Raw) => {
      last(r).id = "900";
    },
    (r: Raw) => {
      last(r).BillNo = "FOREIGN";
    },
    (r: Raw) => {
      last(r).PermissionScope = "foreign";
    },
    (r: Raw) => {
      last(r).TenantID = 2;
    },
    (r: Raw) => {
      last(r).hidden = "foreign";
    },
    (r: Raw) => {
      delete last(r).Brand;
    },
    (r: Raw) => {
      r.capture.reads[0].pages[0].total++;
    },
    (r: Raw) => {
      r.capture.reads[1].pages[0].rows[0].values.BillNo = "FOREIGN";
    },
    (r: Raw) => {
      r.capture.reads[3].pages[0].rows[0].values.ExpContractNo = "FOREIGN";
    },
    (r: Raw) => {
      r.capture.reads[3].phase = "verification";
    },
    (r: Raw) => {
      r.capture.sourceFingerprint = "bad";
    },
    (r: Raw) => {
      r.requests[1].outcome = "auth_error";
    },
    (r: Raw) => {
      r.requests[1].httpStatus = 403;
    },
    (r: Raw) => {
      r.requests[1].receivedRows = 90;
    },
    (r: Raw) => {
      r.requests.pop();
    },
    (r: Raw) => {
      r.schemaVersion = "ainuoke-request-diagnostics.v1";
    },
  ]) {
    const raw = changed();
    mutate(raw);
    stop(await rejected(raw));
  }
});
test("typed transport failures defer, mixed errors, denial and TLS cannot defer", async () => {
  const raw = fixture(
    "if report==6086103: from ainuoke_bridge.ainuoke_client import NetworkAinuokeError; raise NetworkAinuokeError('synthetic')",
  );
  const error = await rejected(raw);
  assert.equal(error.code, "source_unavailable");
  for (const [outcome, httpStatus, retry] of [
    ["timeout", null, true],
    ["http_error", 429, true],
    ["http_error", 503, true],
    ["http_error", 401, false],
    ["http_error", 403, false],
    ["tls_error", null, false],
    ["connection_reset", null, true],
    ["unknown_error", null, false],
  ] as const) {
    const next = structuredClone(raw);
    Object.assign(next.requests.at(-1)!, { outcome, httpStatus });
    const failure = await rejected(next);
    assert.equal(!!materialRetry(failure, 0, true, true), retry);
    assert.equal(!!materialRetry(failure, 2, true, true), retry);
  }
  raw.requests[0].outcome = "auth_error";
  assert.equal(materialRetry(await rejected(raw), 0, true, true), null);
  assert.equal(
    materialRetry(new SourceError("source_timeout"), 2, false, true)?.delay,
    null,
  );
  for (const code of [
    "invalid_credential",
    "auth_expired",
    "source_scope_mismatch",
    "source_unavailable",
    "source_tls_untrusted",
    "paused",
    "unknown_failure",
  ])
    assert.equal(materialRetry(new SourceError(code), 0, true, true), null);
});
