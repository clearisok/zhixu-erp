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

import { spawn, type SpawnOptions } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createSessionCollector } from "./session-collector.js";
import { CatalogDiagnosticValidationError } from "./sync-diagnostics.js";

const discovery = { mode: "catalog-discovery" as const, contracts: [] as [] };
async function directory(mutate = "pass", total = 3) {
  const key = randomUUID();
  const owner = createSessionCollector(((
    exe: string,
    _args: string[],
    opts: SpawnOptions,
  ) =>
    spawn(
      exe,
      [
        "-B",
        "-c",
        `
from unittest.mock import patch
from tests.selected_source_fixture import FakeSelectedTransport, mutate_rows
from ainuoke_bridge.session_worker import main
def change(report, page, payload):
    if report == 6086103 and mock.discovery_pass == 2:
        ${mutate}
mock = FakeSelectedTransport(change, total=${total})
with patch("ainuoke_bridge.reliable_capture.ProtectedTransport", return_value=mock), patch("socket.socket.connect",side_effect=AssertionError):
    raise SystemExit(main())
`,
      ],
      opts,
    )) as typeof spawn);
  try {
    return (await owner.collect(cfg, discovery, {
      capturePolicy: "integrity-v2",
      nextWindow: key,
    })) as Raw;
  } finally {
    owner.close();
  }
}
const checkDirectory = (raw: Raw) =>
  validateMaterialCapture(raw, cfg, discovery, Date.now(), true, {
    key: raw.capture.nextWindow!,
  });
async function failDirectory(raw: Raw, retry: boolean) {
  try {
    await checkDirectory(raw);
  } catch (error) {
    assert(error instanceof SourceError);
    assert.equal(materialRetry(error, 0, false, true), null);
    for (const [i, delay] of [60000, 300000, null].entries())
      assert.deepEqual(
        materialRetry(error, i, true, true),
        retry ? { delay, canDefer: true } : null,
        error.code,
      );
    return error;
  }
  assert.fail("directory should not publish");
}

test("Next retries mixed business changes indefinitely, publishes only fresh equal rows", async () => {
  const stable = await directory();
  const edits = [
    { InsideOrderNo: "" },
    { InsideOrderNo: null },
    { Price: 0 },
    { Price: null },
    { userName: "SYN", CompanyName: "SYN", newColumn: "x", hsid: 10 },
    { Num: 2, Status: "已关闭", DeliveryDate: "2027-01-04" },
    { id: "３", BillNo: " ｓｙｎ -SALES -3 " },
  ];
  for (const [i, edit] of edits.entries()) {
    const raw = structuredClone(stable);
    Object.assign(last(raw), edit);
    if (i === 3) delete last(raw).Price;
    if (i === 3) raw.capture.reads[0].pages[0].rows[2].values.Price = 20;
    raw.capture.reads[1].pages[0].rows.reverse();
    const error = await failDirectory(raw, true);
    assert(
      error instanceof CatalogDiagnosticValidationError && error.catalogChange,
    );
    raw.capture.reads[0].pages[0].rows = structuredClone(
      raw.capture.reads[1].pages[0].rows,
    ).reverse();
    assert.equal((await checkDirectory(raw)).capture.result, "complete");
  }
  for (const mutation of [
    "mutate_rows(payload,lambda rows:rows.pop()); payload['dataCount']-=1",
    "mutate_rows(payload,lambda rows:rows.append(dict(rows[0],id='4',BillNo='SYN-SALES-4'))); payload['dataCount']+=1",
    "mutate_rows(payload,lambda rows:(rows.pop(),rows[0].pop('Brand'),rows[1].update(InsideOrderNo=None,userName='SYN',Price='123.0'),rows.reverse())); payload['dataCount']-=1",
    "mutate_rows(payload,lambda rows:(rows[0].update(id='4',BillNo='SYN-SALES-4'),rows[1].update(InsideOrderNo=''),rows.reverse()))",
  ])
    await failDirectory(await directory(mutation), true);
});

test("Next business drift cannot hide normalized identity, tenant, permission or auth failures", async () => {
  const clean = await directory();
  for (const change of [
    (r: Raw) => {
      last(r).id = "４";
    },
    (r: Raw) => {
      last(r).BillNo = "OTHER";
    },
    (r: Raw) => {
      Object.assign(last(r), { id: "２", BillNo: "ｓｙｎ -sales-2" });
    },
    (r: Raw) => {
      last(r).id = " ";
    },
    (r: Raw) => {
      last(r).BillNo = null;
    },
    (r: Raw) => {
      last(r).TenantID = 123;
    },
    (r: Raw) => {
      Object.assign(last(r), { id: "4", BillNo: "SYN-4", tenant_id: 456 });
    },
    (r: Raw) => {
      last(r).PermissionScope = "other";
    },
    (r: Raw) => {
      last(r).extra = { tenantId: 1 };
    },
    (r: Raw) => {
      r.capture.reads[1].queryContext = { tenant: "other" };
    },
    (r: Raw) => {
      r.requests[1].httpStatus = 403;
    },
    (r: Raw) => {
      r.requests[1].receivedRows = 0;
    },
    (r: Raw) => {
      r.requests[1].outcome = "auth_error";
    },
    (r: Raw) => {
      r.capture.sourceFingerprint = "other";
    },
  ]) {
    const raw = structuredClone(clean);
    for (let i = 0; i < 50; i++) last(raw)["A" + i] = i;
    change(raw);
    await failDirectory(raw, false);
  }
});

test("Next checks real SDK failed pages, including evidence beyond the first 1000 rows", async () => {
  for (const [mutation, total, code] of [
    ["if page==2: payload['dataCount']+=1", 1001, "report_paging_inconsistent"],
    [
      "if page==2: mutate_rows(payload,lambda rows:rows.clear())",
      1001,
      "report_paging_inconsistent",
    ],
    ["payload['pageSize']=50", 3, "report_schema_invalid"],
    ["del payload['pageSize']", 3, "report_schema_invalid"],
    ["payload['dataCount']=1401", 3, "selected_source_row_limit"],
    [
      "if page==2: payload['dataCount']=1401",
      1001,
      "selected_source_row_limit",
    ],
  ] as const) {
    const raw = await directory(mutation, total);
    const error = await failDirectory(raw, true);
    assert.equal(error.code, code);
    assert.deepEqual(error.failure, raw.capture.failure);
    assert(error instanceof CatalogDiagnosticValidationError);
    assert.deepEqual(error.diagnostics, raw.requests);
    assert.equal(
      materialRetry(new SourceError(code, error.failure), 0, true, true),
      null,
    );
    const failed = raw.capture.reads[1];
    failed.failure!.pageSize = 500;
    await failDirectory(raw, false);
  }
  const raw = await directory("payload['pageSize']=50");
  for (const change of [
    (r: Raw) => {
      r.requests.at(-1)!.httpStatus = 403;
    },
    (r: Raw) => {
      r.capture.reads[1].rejectedResponse = undefined;
    },
    (r: Raw) => {
      r.capture.reads[1].queryContext = { tenant: "other" };
    },
    (r: Raw) => {
      (r.capture.reads[1].rejectedResponse as { pageSize: number }).pageSize =
        1000;
    },
    (r: Raw) => {
      (
        r.capture.reads[1].rejectedResponse as {
          rows: Record<string, unknown>[];
        }
      ).rows[1].BillNo = "OTHER";
    },
    (r: Raw) => {
      (
        r.capture.reads[1].rejectedResponse as {
          rows: Record<string, unknown>[];
        }
      ).rows[1].PermissionScope = "other";
    },
  ]) {
    const copy = structuredClone(raw);
    change(copy);
    await failDirectory(copy, false);
  }
  await failDirectory(await directory("payload['dataList']='invalid'"), false);
});

test("Next isolates a missing detail contract only after checking both passes for conflicts", async () => {
  const raw = await directory();
  const { capture } = await checkDirectory(raw);
  assert(capture.mode === "catalog-discovery" && "integrity" in capture);
  const window = { key: raw.capture.nextWindow!, directory: capture.preview };
  const detail = structuredClone(clean);
  detail.capture.nextWindow = window.key;
  detail.capture.reads = detail.capture.reads.filter(
    (r) => r.contract !== null,
  );
  detail.requests = detail.requests.filter((r) => r.reportId !== 6086103);
  detail.capture.metrics.reportRequests -= 2;
  detail.capture.metrics.httpAttempts -= 2;
  detail.capture.metrics.sourceRows -= 6;
  const checks = () =>
    validateMaterialCapture(detail, cfg, request, Date.now(), true, window);
  const [a, b] = detail.capture.reads.filter((r) => r.reportId === "6087051");
  for (const read of [a, b]) read.pages[0].rows[0].values.ExpContractID = "１";
  const first = a.pages[0].rows[0].values,
    second = b.pages[0].rows[0].values;
  for (const missing of [null, " ", undefined]) {
    if (missing === undefined) delete first.ExpContractNo;
    else first.ExpContractNo = missing;
    const checked = await checks();
    assert(
      checked.capture.mode === "catalog-contracts" &&
        "integrity" in checked.capture,
    );
    const item = checked.capture.contracts[request.contracts[0]];
    assert(
      "code" in item &&
        item.code === "report_contract_missing" &&
        item.failure.scope === "CONTRACT",
    );
  }
  for (const row of [first, second]) {
    row.ExpContractID = "２";
    await assert.rejects(checks(), { code: "source_scope_mismatch" });
    row.ExpContractID = "１";
  }
  second.ExpContractNo = "OTHER";
  await assert.rejects(checks(), { code: "source_scope_mismatch" });
  delete second.ExpContractNo;
  b.rejectedResponse = { rows: [{ ExpContractID: "2" }] };
  await assert.rejects(checks(), { code: "source_scope_mismatch" });
});
