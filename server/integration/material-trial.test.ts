import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, chmod, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadMaterialTrial } from "../local-edition/material-trial.js";
import type { AinuokeReportSnapshot } from "../../features/ainuoke-api/model/ainuoke-api.js";
import { accountFingerprint } from "../ainuoke-source/collector.js";
import {
  checkMaterialTrial,
  matchesTrialEntry,
  projectTrialMaterials,
  runMaterialTrial,
  trialUpdate,
} from "../ainuoke-source/material-trial.js";
import { selectedConfig } from "./selected-source-fixture.js";
import { archiveOwner, replayConfig } from "./material-trial-replay.js";
import { compareTrialFacts } from "./material-trial-audit.js";

const scope = {
  owner: "SYN",
  sourceKey: replayConfig.sourceKey,
  accountFingerprint: accountFingerprint(replayConfig),
  contracts: Array.from({ length: 13 }, (_, i) => ({
    sourceId: String(i + 1),
    contract: "SYN-" + (i + 1),
    due: "2027-01-02",
  })),
};
const [first] = scope.contracts;
const makeEntry = (t = first) => ({
  id: t.sourceId,
  BillNo: t.contract,
  InsideOrderNo: "IN-" + t.sourceId,
  GoodsDesc: "SYN",
  Num: 10,
  Status: "生效",
  CustomerName: "合成客户",
  CompanyName: "合成公司",
  Brand: "测试",
  ContractDate: "2026-12-01",
  DeliveryDate: t.due,
  userName: " SYN ",
  FSingleName: "SYN",
  MSingleName: "SYN",
});
const material = (t = first) => ({
  id: t.sourceId,
  ExpContractID: t.sourceId,
  ExpContractDetailID: t.sourceId,
  ExpContractNo: t.contract,
  styleno: "SYN",
  insideorderno: "IN-" + t.sourceId,
  lx: "辅料",
  GoodsNo: "SYN-LINE",
  CnName: "合成线",
  CnColor: "蓝",
  TotalNum: 100,
  SupplyType: "自购",
});
const page = (contract: string, values: object[], reportId = "6087051") =>
  ({
    schemaVersion: "ainuoke-direct-read.v2",
    reportId,
    queryContext: { salesContractNo: contract },
    snapshotHash: "synthetic",
    fetchedAt: new Date().toISOString(),
    page: 1,
    pageSize: 500,
    total: values.length,
    rows: values.map((v, i) => ({
      values: v,
      sourceRowIdentity:
        reportId + ":sha256:" + String(i + 1).padStart(64, "0"),
    })),
  }) as unknown as AinuokeReportSnapshot;
const project = (...rows: object[]) =>
  projectTrialMaterials(first, { styleNo: "SYN", insideOrderNo: "IN-1" }, [
    page(first.contract, rows),
  ]);

test("trial locks exactly 13 unique contract and source IDs, strict date boundary and all three historical labels", () => {
  const check = (contracts: typeof scope.contracts) =>
    checkMaterialTrial(
      { ...scope, contracts },
      scope.sourceKey,
      scope.accountFingerprint,
    );
  assert.equal(check(scope.contracts).contracts.length, 13);
  for (const invalid of [
    scope.contracts.slice(1),
    [...scope.contracts, first],
    ...[
      { due: "2027-01-01" },
      { due: "2027-02-29" },
      { sourceId: "2" },
      { contract: "SYN-2" },
    ].map((change) => [{ ...first, ...change }, ...scope.contracts.slice(1)]),
  ])
    assert.throws(() => check(invalid), /trial_scope_invalid/);
  assert.throws(
    () => checkMaterialTrial(scope, "other", scope.accountFingerprint),
    /trial_scope_invalid/,
  );
  assert.throws(
    () => checkMaterialTrial(scope, scope.sourceKey, "a".repeat(64)),
    /trial_scope_invalid/,
  );
  assert.ok(matchesTrialEntry(first, scope.owner, makeEntry()));
  for (const k of [
    "id",
    "BillNo",
    "DeliveryDate",
    "userName",
    "FSingleName",
    "MSingleName",
  ])
    assert.ok(
      !matchesTrialEntry(first, scope.owner, {
        ...makeEntry(),
        [k]: "SYN-other",
      }),
    );
});

test("empty or foreign material results cannot replace a successful trial view", () => {
  assert.throws(() => project(), /trial_empty_report/);
  for (const change of [
    { ExpContractID: "2" },
    { ExpContractNo: "SYN-2" },
    { ExpContractDetailID: null },
  ]) {
    assert.throws(
      () => project({ ...material(), ...change }),
      /trial_material_identity/,
    );
  }
  const before = project(material(), { ...material(), id: "99" });
  const at = new Date().toISOString(),
    prior = { attemptedAt: at, lastGood: { at, view: before } };
  const after = trialUpdate(prior, project(material()), at, at);
  assert.equal(after.problem, "trial_missing_demand");
  assert.equal(after.lastGood, prior.lastGood);
});

test("shipment must reconcile with distinct outbound IDs and reference comparison checks amounts", () => {
  const item = {
    ...material(),
    ckmxid: 40,
    ckdh: "OUT",
    OutStoreNum: 10,
    cymxid: 50,
    cydh: "SHIP",
    CYNum: 10,
  };
  const view = project(item, item);
  const reference = {
    demands: {
      D1: {
        need: 100,
        type: "辅料",
        provide: "自购",
        unit: "米",
        blocked: false,
      },
    },
    entities: { AP: {}, BF: {}, BU: { "ACC:BU:40": { d: "D1", q: 10 } } },
    shipments: [{ bm: "BM50", d: "D1", q: 10 }],
  };
  assert.equal(compareTrialFacts(view, reference).differences, 0);
  assert.equal(compareTrialFacts(view, reference).unconfirmedDemandUnits, 1);
  reference.entities.BU["ACC:BU:40"].q = 11;
  assert.equal(compareTrialFacts(view, reference).differences, 1);
  assert.throws(
    () => project({ ...item, CYNum: 20 }, { ...item, CYNum: 20 }),
    /trial_shipment_mismatch/,
  );
  assert.throws(
    () => project(item, { ...item, cymxid: 52 }),
    /trial_issue_conflict/,
  );
  assert.throws(
    () => project({ ...item, OutStoreNum: null }),
    /trial_shipment_unverified/,
  );
});

test("native offline SDK rereads only the cohort, respects the next slot and isolates one failed contract", async () => {
  const archives = scope.contracts.map((t) => ({
    entry: makeEntry(t),
    pages: [
      page(
        t.contract,
        [
          {
            id: t.sourceId,
            BillNo: t.contract,
            insideorderno: "IN-" + t.sourceId,
            GoodsNo: "SYN",
            CnColor: "蓝",
            SizeNum: 10,
            DeliveryDate: t.due,
            SizeRule: "M",
            Size1: 10,
          },
        ],
        "6087105",
      ),
      page(t.contract, [material(t)]),
    ],
  }));
  archives.push({
    entry: makeEntry({ ...first, contract: "SYN-99", sourceId: "99" }),
    pages: [],
  });
  const owner = archiveOwner(archives);
  const result = await runMaterialTrial(scope, replayConfig, owner);
  assert.equal(result.results.size, 13);
  for (const row of result.results.values()) {
    assert.equal(row.problem, undefined);
    assert.equal(row.lastGood?.view.rows.length, 1);
  }
  const skipped = await runMaterialTrial(scope, replayConfig, owner, result);
  for (const [id, row] of skipped.results)
    assert.equal(row, result.results.get(id));
  const previous = { ...result, results: new Map(result.results) };
  const before = previous.results.get("1")!,
    older = new Date(Date.now() - 3600000).toISOString();
  previous.results.set("1", {
    attemptedAt: older,
    lastGood: { at: older, view: before.lastGood!.view },
  });
  archives[0].pages[1] = page(first.contract, []);
  const next = await runMaterialTrial(scope, replayConfig, owner, previous);
  assert.ok(next.results.get("1")?.problem);
  assert.equal(next.results.get("1")?.lastGood?.view, before.lastGood!.view);
  assert.equal(next.results.get("2"), previous.results.get("2"));
  archives[0].pages[1] = page(first.contract, [
    { ...material(first), id: "2" },
    material(first),
  ]);
  await assert.rejects(
    runMaterialTrial(scope, replayConfig, owner, previous),
    /trial_cross_contract_collision/,
  );
  archives[0].entry.userName = "OTHER";
  await assert.rejects(
    runMaterialTrial(scope, replayConfig, owner),
    /trial_directory_changed/,
  );
  await assert.rejects(
    runMaterialTrial(scope, selectedConfig, owner),
    /trial_scope_invalid/,
  );
});

test(
  "private trial configuration is bound to the observed directory and never returned to the client",
  { skip: process.platform === "win32" },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "material-trial-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "material-trial.private.json");
    await writeFile(path, JSON.stringify(scope), { mode: 0o600 });
    const rows = scope.contracts.map((t) => ({ entry: makeEntry(t) }));
    const database = {
      query: async (_sql: string, params: unknown[]) => {
        assert.deepEqual(params, [
          scope.sourceKey,
          scope.accountFingerprint,
          scope.contracts.map((t) => t.sourceId),
        ]);
        return { rows };
      },
    };
    const load = () =>
      loadMaterialTrial(
        dir,
        database as unknown as Parameters<typeof loadMaterialTrial>[1],
        scope.sourceKey,
        scope.accountFingerprint,
      );
    assert.deepEqual(await load(), scope.contracts);
    rows[0].entry.MSingleName = "different";
    await assert.rejects(load(), /trial_directory_changed/);
    rows.shift();
    await assert.rejects(load(), /trial_directory_changed/);
    await chmod(path, 0o644);
    await assert.rejects(load(), /invalid_trial_file/);
  },
);
