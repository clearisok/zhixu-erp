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

import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountFingerprint } from "../ainuoke-source/collector.js";
import { materialFeed } from "../local-edition/material-feed.js";
import {
  initialSchedule,
  runNextTick,
  wakeAt,
  evidence,
} from "../local-edition/next-schedule.js";
import { SourceError } from "../ainuoke-source/contract.js";

const scope = {
  sourceKey: cfg.sourceKey,
  accountFingerprint: accountFingerprint(cfg),
  owner: "SYN",
  contracts: Array.from({ length: 13 }, (_, i) => ({
    sourceId: String(i + 1),
    contract: "SYN-SALES-" + (i + 1),
    due: "2027-01-04",
  })),
};
test("one bad detail leaves peers live; freight-only retry reloads no details and never splices generations", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "next-tick-")),
    owner = start(24);
  t.after(async () => {
    owner.close();
    await rm(root, { recursive: true });
  });
  let details = 0,
    queries = 0,
    fail = true;
  const wrapped: typeof owner = {
    ...owner,
    async collect(c, r, o) {
      if (o?.nextLogistics) {
        if (fail) return { logistics: { problem: "logistics_transport" } };
        const report =
          o.nextLedger?.report ??
          (o.nextLogistics === "invoices" ? "6087119" : "6086020");
        const fields =
          report === "6086020"
            ? ["BillNo", "InvoiceNo"]
            : ["ExpContractNo", "InStorageNum", "SupplyType"];
        const rows =
          report === "6086020" ? [["A", "B"]] : [["SYN-SALES-1", 1, "厂供"]];
        return { logistics: { report, fields, rows } };
      }
      if (r.mode === "catalog-contracts") details++;
      const raw = (await owner.collect(c, r, o)) as {
        requests: { reportId: number }[];
      };
      queries += raw.requests.filter((q) => q.reportId === 6086103).length;
      return raw;
    },
  };
  const feed = materialFeed(root, "test", scope),
    plan = initialSchedule();
  const state = await runNextTick(
    plan,
    undefined,
    feed,
    scope,
    cfg,
    wrapped,
    async () => {},
  );
  assert(state);
  assert.equal(details, 24);
  assert.equal(queries, 2);
  assert.equal(state.results.size, 24);
  assert.equal(
    [...state.results.values()].filter((x) => x.lastGood && !x.problem).length,
    23,
  );
  assert(state.results.get("3")?.problem);
  assert.equal(plan.freight.failures, 1);
  assert.equal(wakeAt(plan), plan.freight.due);
  await assert.rejects(feed.freight.load(), { code: "ENOENT" });
  const old = await readFile(join(root, "current.json"));
  const restarted = materialFeed(root, "test", scope);
  const next = await restarted.loadSchedule();
  assert.deepEqual(next, plan);
  const scheduled = next.freight.due;
  const time = () => scheduled;
  fail = false;
  await runNextTick(
    next,
    state,
    restarted,
    scope,
    cfg,
    wrapped,
    async () => {},
    time,
  );
  assert.equal(details, 24);
  assert.equal(queries, 4);
  assert.equal(next.freight.failures, 0);
  assert.equal(
    (await restarted.freight.load())?.value.requestId,
    (await restarted.directory.load())?.value.requestId,
  );
  assert.deepEqual(await readFile(join(root, "current.json")), old);
  const first = (await restarted.freight.load())!;
  assert.equal(first.link?.round.sequence, 2);
  assert.equal(first.link?.round.interrupted, true); // lost the initial owner
  assert.equal(first.link?.directory, (await restarted.directory.load())?.key);
  assert.equal(restarted.roundActive(), false);
  const tick = () =>
    runNextTick(
      next,
      state,
      restarted,
      scope,
      cfg,
      wrapped,
      async () => {},
      time,
    );
  next.directory.due = scheduled;
  await tick();
  assert.equal((await restarted.freight.load())?.key, first.key);
  assert.equal(restarted.roundActive(), false);
  next.freight.due = scheduled;
  fail = true;
  await tick();
  assert.equal(restarted.roundActive(), true);
  assert.equal((await restarted.freight.load())?.key, first.key);
  next.freight.due = scheduled;
  fail = false;
  await tick();
  const recovered = (await restarted.freight.load())!;
  assert.equal(recovered.link?.round.previous, first.key);
  assert.equal(recovered.link?.round.sequence, 3);
  assert.equal(recovered.link?.round.interrupted, false);
  assert.equal(
    recovered.link?.directory,
    (await restarted.directory.load())?.key,
  );
  assert.equal(restarted.roundActive(), false);
  assert.equal(details, 24);
  const saved = await readFile(join(root, "next-schedule.json"), "utf8");
  await assert.rejects(
    materialFeed(root, "another", scope).loadSchedule(),
    /invalid_next_schedule/,
  );
  await writeFile(
    join(root, "next-schedule.json"),
    saved.replace(/"due":\d+/, '"due":1'),
  );
  await assert.rejects(feed.loadSchedule(), /invalid_next_schedule/);
});
test("persistent timeout backoff, safety stops and diagnostic limits", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "next-wait-"));
  t.after(() => rm(root, { recursive: true }));
  const feed = materialFeed(root, "test", scope);
  const plan = initialSchedule();
  let now = Date.now(),
    calls = 0,
    problem = "source_timeout";
  const owner = {
    collect: async () => {
      calls++;
      throw new SourceError(problem);
    },
    available: () => false,
    close: () => {},
  };
  const run = (pause = false) =>
    runNextTick(
      plan,
      undefined,
      feed,
      scope,
      cfg,
      owner,
      async () => {
        if (pause) throw Error("paused");
      },
      () => now,
    );
  for (const delay of [60000, 300000, 1800000]) {
    await run();
    now += delay;
    assert.equal(wakeAt((await feed.loadSchedule())!), now);
  }
  assert.equal(await feed.deferredUntil(), now);
  await assert.rejects(run(true), /paused/);
  assert.equal(calls, 3);
  for (problem of [
    "auth_expired",
    "catalog_identity_ambiguous",
    "source_scope_mismatch",
    "source_tls_untrusted",
    "unexpected",
  ]) {
    await assert.rejects(run(), { code: problem });
  }
  const pos = { phase: "primary" as const, page: 2, row: 1 };
  const err = new SourceError("catalog_identity_ambiguous", undefined, {
    cause: new DirectoryIssue("duplicate", pos),
  });
  const info = evidence("directory", err, 2);
  assert.deepEqual(info.position, pos);
  assert.equal(info.attempt, 2);
  assert.equal(
    evidence("directory", Error("secret"), 1).code,
    "worker_stopped",
  );
});
