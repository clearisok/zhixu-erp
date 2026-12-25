import assert from "node:assert/strict";
import test from "node:test";
import { spawn, type SpawnOptions } from "node:child_process";
import { randomUUID } from "node:crypto";
import { selectedConfig } from "./selected-source-fixture.js";
import { createSessionCollector } from "../ainuoke-source/session-collector.js";
import {
  validateMaterialCapture,
  materialRetry,
} from "../ainuoke-source/material-recapture.js";
import { DirectoryIssue } from "../ainuoke-source/next-directory.js";
import { CatalogDiagnosticValidationError } from "../ainuoke-source/sync-diagnostics.js";
import type { ReliableEnvelope } from "../ainuoke-source/reliable-capture.js";

const cfg = {
  ...selectedConfig,
  operatorUsername: "next-material",
  materialReport: "6087051" as const,
};
const discovery = { mode: "catalog-discovery" as const, contracts: [] as [] };
const detail = {
  mode: "catalog-contracts" as const,
  contracts: ["SYN-SALES-1"],
};
const start = (total: number) =>
  createSessionCollector(((exe: string, _args: string[], opts: SpawnOptions) =>
    spawn(
      exe,
      [
        "-B",
        "-c",
        `
from unittest.mock import patch
from tests.selected_source_fixture import FakeSelectedTransport,mutate_rows
from ainuoke_bridge.session_worker import main
def change(report,page,data):
    if report==6086103:
        mutate_rows(data, lambda rows:[r.update(DeliveryDate="2027-01-04",userName="SYN" if int(r["id"])<=24 else "OTHER") for r in rows])
    if report==6087051:
        def amend(rows):
            for r in rows:
                sid=r["ExpContractNo"].split("-")[-1]
                r.update(id=sid,ExpContractID=sid,ExpContractDetailID=sid)
                if sid=="3":
                    rows.clear()
        mutate_rows(data,amend)
        if not __import__("json").loads(data["dataList"])["rows"]:data["dataCount"]=0
    if report in (6086257,6086259):
        data["reportId"]=report
mock=FakeSelectedTransport(change,total=${total})
with patch("ainuoke_bridge.reliable_capture.ProtectedTransport",return_value=mock),patch("ainuoke_bridge.next_demands.ProtectedTransport",return_value=mock),patch("socket.socket.connect",side_effect=AssertionError):
    raise SystemExit(main())
`,
      ],
      opts,
    )) as typeof spawn);

const options = (key: string) => ({
  capturePolicy: "integrity-v2" as const,
  nextWindow: key,
});
test("only the same Next worker can reuse its validated pair with real request accounting", async (t) => {
  const owner = start(718),
    key = randomUUID();
  t.after(() => owner.close());
  const raw = await owner.collect(cfg, discovery, options(key));
  const validate = (value: unknown) =>
    validateMaterialCapture(value, cfg, discovery, Date.now(), true, { key });
  const { capture } = await validate(raw);
  assert(capture.mode === "catalog-discovery" && "integrity" in capture);
  assert.equal(capture.metrics.reportRequests, 2);
  assert.equal(capture.preview.rows.length, 718);
  assert.equal(capture.bundle.discoveryBefore[0].pageSize, 1000);
  await assert.rejects(
    validateMaterialCapture(raw, cfg, discovery, Date.now(), true),
  );
  const frame = (await owner.collect(cfg, detail, {
    ...options(key),
    nextDemands: true,
  })) as { nextDemands: unknown };
  const { nextDemands, ...batch } = frame;
  assert(Array.isArray(nextDemands));
  const check = (
    directory = capture.preview,
    id: string = key,
    time = Date.now(),
  ) =>
    validateMaterialCapture(batch, cfg, detail, time, true, {
      key: id,
      directory,
    });
  const details = await check();
  assert(details.capture.mode === "catalog-contracts");
  assert.equal(details.capture.metrics.logins, 0);
  assert.equal(details.capture.metrics.reportRequests, 4);
  assert(!("code" in details.capture.contracts[detail.contracts[0]]));
  await assert.rejects(
    check(structuredClone(capture.preview)),
    /scope_mismatch/,
  );
  await assert.rejects(check(capture.preview, randomUUID()), /scope_mismatch/);
  await assert.rejects(
    check(capture.preview, key, Date.now() + 601000),
    /next_directory_expired/,
  );
  capture.preview.rows[0].sourceId = "untrusted";
  await assert.rejects(check(), /scope_mismatch/);
});
test("only an independently corroborated boundary repeat allows a new pair", async (t) => {
  const owner = start(1001),
    key = randomUUID();
  t.after(() => owner.close());
  const raw = (await owner.collect(cfg, discovery, options(key))) as {
    capture: ReliableEnvelope;
    requests: { outcome: string }[];
  };
  const verify = (r: typeof raw) =>
    validateMaterialCapture(r, cfg, discovery, Date.now(), true, { key });
  assert.equal((await verify(raw)).capture.metrics.reportRequests, 4);
  for (const kind of [
    "boundary",
    "both",
    "blank",
    "rebind",
    "within",
    "mixed",
    "trace",
  ]) {
    const copy = structuredClone(raw);
    const [a, b] = copy.capture.reads;
    const last = a.pages[0].rows.at(-1)!;
    a.pages[1].rows[0] = structuredClone(last);
    if (kind === "both") b.pages[1].rows[0] = structuredClone(last);
    if (kind === "blank") a.pages[1].rows[0].values.BillNo = "";
    if (kind === "rebind") a.pages[1].rows[0].values.id = "90001";
    if (kind === "within") a.pages[0].rows[1] = structuredClone(last);
    if (kind === "mixed") b.pages[0].rows[0].values.Num = 1;
    if (kind === "trace") copy.requests.at(-1)!.outcome = "auth_error";
    await assert.rejects(verify(copy), (e) => {
      if (kind === "boundary") {
        assert.equal((e as Error).message, "next_page_overlap");
        assert.deepEqual(materialRetry(e, 0, true, true), {
          delay: 60000,
          canDefer: true,
        });
      } else {
        assert.equal(materialRetry(e, 0, true, true), null);
        assert(
          e instanceof CatalogDiagnosticValidationError &&
            e.cause instanceof DirectoryIssue,
        );
      }
      return true;
    });
  }
});
