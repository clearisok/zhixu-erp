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
const start = (total: number, variant = "") =>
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
        def alter(rows):
            variant = ${JSON.stringify(variant)}
            if variant == "renumber": rows[-1]['BillNo'] = "SYN-CHANGED"
            if variant == "reassign": rows[-1]['id'] = "4850"
            if variant == "tenant":
                for r in rows: r["TenantID"]="TWO"
        mutate_rows(data,alter)
    if report==6087051:
        def amend(rows):
            for r in rows:
                sid=r["ExpContractNo"].split("-")[-1]
                r.update(id=sid,ExpContractID=sid,ExpContractDetailID=sid)
                if sid=="3" or ${variant === "empty" ? "True" : "False"}:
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
  nextHealthy,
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
  assert.equal(plan.material.observation?.attempted, 24);
  assert.equal(plan.material.observation?.succeeded, 23);
  assert.ok(plan.material.observation?.lastSuccessAt);
  assert.equal(nextHealthy(plan, Date.now()), false);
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
  assert.deepEqual(next.material, plan.material);
  assert.equal(nextHealthy(next, Date.now()), true);
  assert.equal(nextHealthy(next, Date.now() + 3600000), false);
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
  assert.equal(next.freight.observation?.lastSuccessAt, first.value.at);
  assert.equal(next.freight.observation?.succeeded, 0);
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
test("temporary absence survives restarts, cannot rebind, and requires a valid directory pointer", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "next-missing-"));
  t.after(() => rm(root, { recursive: true }));
  const restart = () => materialFeed(root, "test", scope);
  const tick = async (total: number, variant = "", details = false) => {
    const feed = restart();
    const plan = (await feed.loadSchedule()) ?? initialSchedule();
    plan.directory.due = 0;
    plan.material.due = details ? 0 : Date.now() + 3600000;
    plan.freight.due = Date.now() + 3600000;
    const owner = start(total, variant);
    try {
      return await runNextTick(
        plan,
        await feed.previous(),
        feed,
        scope,
        cfg,
        owner,
        async () => {},
      );
    } finally {
      owner.close();
    }
  };
  const prior = await tick(24, "", true);
  const old = prior?.results.get("24")?.lastGood;
  assert(old);
  for (let i = 0; i < 2; i++) {
    const state = await tick(23, "", true);
    assert.equal(state?.review, 1);
    assert.equal(state?.active.length, 23);
    assert.deepEqual(
      JSON.parse(JSON.stringify(state?.results.get("24")?.lastGood)),
      JSON.parse(JSON.stringify(old)),
    );
    assert.equal(
      (await restart().loadSchedule())?.directory.observation?.review,
      1,
    );
  }
  const pending = await restart().directory.load();
  assert.equal(pending?.value.pending?.length, 1);
  assert(!JSON.stringify(pending?.value.pending).includes("SYN-SALES"));
  for (const collision of ["reassign", "renumber", "tenant"]) {
    await assert.rejects(
      tick(24, collision),
      /catalog_identity_changed|source_scope_mismatch/,
    );
    assert.equal((await restart().directory.load())?.key, pending?.key);
  }
  const returned = await tick(24, "", true);
  assert.equal(returned?.active.length, 24);
  assert.equal(returned?.review, 0);
  assert.equal(returned?.results.get("24")?.lastGood?.at, old.at);
  assert.deepEqual((await restart().directory.load())?.value.pending, []);
  await rm(join(root, "next-directory.json"));
  await assert.rejects(tick(23), /next_directory_missing/);
});

test("an entire due batch without valid detail cannot renew success or pass health", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "next-health-"));
  t.after(() => rm(root, { recursive: true }));
  const feed = materialFeed(root, "test", scope),
    plan = initialSchedule();
  plan.freight.due = Date.now() + 3600000;
  const good = start(14),
    empty = start(14, "empty");
  t.after(() => {
    good.close();
    empty.close();
  });
  const previous = await runNextTick(
    plan,
    undefined,
    feed,
    scope,
    cfg,
    good,
    async () => {},
  );
  assert(previous);
  const at = plan.material.observation?.lastSuccessAt;
  assert(at);
  const stale = new Date(Date.now() - 3700000).toISOString();
  previous.checkedAt = stale;
  for (const row of previous.results.values()) {
    row.attemptedAt = stale;
    if (row.lastGood) row.lastGood.at = stale;
  }
  plan.material.observation!.lastSuccessAt = stale;
  plan.material.due = 0;
  plan.freight.observation = {
    lastSuccessAt: at,
    lastAttemptAt: at,
    attempted: 1,
    succeeded: 1,
    review: 0,
  };
  const failed = await runNextTick(
    plan,
    previous,
    feed,
    scope,
    cfg,
    empty,
    async () => {},
  );
  assert.equal(failed?.checkedAt, stale);
  const saved = (await feed.loadSchedule())!;
  assert.equal(saved.material.observation?.attempted, 14);
  assert.equal(saved.material.observation?.succeeded, 0);
  assert.equal(saved.material.observation?.lastSuccessAt, stale);
  assert.equal(failed?.results.get("1")?.lastGood?.at, stale);
  assert.equal(nextHealthy(saved, Date.now()), false);
  assert.equal((await feed.index()).paused, false);
  saved.material.due = 0;
  await runNextTick(saved, failed, feed, scope, cfg, good, async () => {});
  assert.equal(nextHealthy(saved, Date.now()), false);
  // Move only the synthetic attempts to a past slot. A new success must heal the probe.
  const retry = (await feed.previous())!;
  for (const row of retry.results.values()) row.attemptedAt = stale;
  saved.material.due = 0;
  await runNextTick(saved, retry, feed, scope, cfg, good, async () => {});
  assert.equal(saved.material.observation?.succeeded, 13);
  assert.equal(nextHealthy(saved, Date.now()), true);
});
