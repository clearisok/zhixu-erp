import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, chmod, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { trackingEvidence } from "../ainuoke-source/material-units.js";
import { selectMaterials } from "../ainuoke-source/material-selection.js";
import { materialFeed } from "../local-edition/material-feed.js";
import {
  materialPage,
  materialIndex,
  type MaterialIndex,
  type LiveFilter,
} from "../cargo/next-materials.js";
import { loadMaterialTrial } from "../local-edition/material-trial.js";
import type { AinuokeReportSnapshot } from "../../features/ainuoke-api/model/ainuoke-api.js";
import { accountFingerprint } from "../ainuoke-source/collector.js";
import {
  checkMaterialTrial,
  matchesTrialEntry,
  projectTrialMaterials,
  runMaterialTrial,
  runMaterialSync,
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

const archive = (t: typeof first) => ({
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
});

test("native offline SDK rereads only the cohort, respects the next slot and isolates one failed contract", async () => {
  const archives = scope.contracts.map(archive);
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

test("any exact sales contract name qualifies once, with a delivery date strictly after December 1", () => {
  const fields = {
    userName: "other",
    FSingleName: "other",
    MSingleName: "other",
  };
  const entry = { ...makeEntry(), ...fields };
  const choose = (v: object) =>
    selectMaterials([{ ...entry, ...v }], "SYN", [], false).active;
  for (const k of Object.keys(fields))
    assert.deepEqual(choose({ [k]: " SYN " }), [first]);
  for (const date of [
    "2026-11-30",
    "2026-12-01",
    "2026-12-01 23:59:59",
    "2027-02-29",
    "2027-1-02",
    null,
    "2027-01-02bad",
  ]) {
    assert.deepEqual(choose({ FSingleName: "SYN", DeliveryDate: date }), []);
  }
  for (const day of ["2026-12-02", "2026-12-31", "2027-01-01", "2027-01-02"]) {
    assert.deepEqual(
      choose({
        MSingleName: "SYN",
        DeliveryDate: day + "T00:00:00+08:00",
        ContractDate: "2026-11-01",
      }),
      [{ ...first, due: day }],
    );
  }
  assert.equal(choose({ MSingleName: "SYN", userName: "SYN" }).length, 1);
  assert.equal(choose({ MSingleName: "X-SYN", CustomerName: "SYN" }).length, 0);
  assert.throws(
    () => selectMaterials([entry, entry], "SYN", [], false),
    /identity_changed/,
  );
  assert.throws(
    () => selectMaterials([{ ...entry, id: "333" }], "SYN", [first], false),
    /identity_changed/,
  );
});

test(
  "live feed admits new matches, preserves removed contracts privately, and resumes without duplicates",
  { skip: process.platform === "win32" },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "material-feed-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const feed = materialFeed(dir, "syn-install", scope);
    const archives = scope.contracts.map(archive);
    const owner = archiveOwner(archives);
    const before = await runMaterialSync(
      scope,
      replayConfig,
      owner,
      await feed.previous(),
    );
    assert.equal(before.active.length, 13);
    assert.equal(before.results.size, 13);
    await feed.publish(before);
    assert.equal(await feed.deferredUntil(), 0);
    const until = Date.now() + 1800000;
    await feed.defer(until, "material_factory_style_changed");
    const restarted = materialFeed(dir, "syn-install", scope);
    assert.equal(await restarted.deferredUntil(), until);
    assert.equal((await restarted.previous())?.checkedAt, before.checkedAt);
    assert.equal((await restarted.index()).paused, false);
    await assert.rejects(materialFeed(dir, "other", scope).deferredUntil(), /invalid_material_cooldown/);
    const a = archive({
      ...first,
      sourceId: "14",
      contract: "SYN-14",
      due: "2026-12-02",
    });
    a.entry.userName = a.entry.MSingleName = "different";
    archives.push(a);
    const old = await feed.previous();
    assert.ok(old);
    const next = await runMaterialSync(scope, replayConfig, owner, old);
    assert.equal(next.results.size, 14);
    assert.equal(next.results.get("1"), old.results.get("1"));
    await feed.publish(next);
    const view = await feed.index();
    const page = materialPage(view, [], null, "SYN-14", 0, 10);
    assert.equal(page.total, 1);
    assert.equal(page.rows[0].contract, "SYN-14");
    assert.equal(page.rows[0].due, "2026-12-02");
    assert.equal(page.rows[0].item.need, 100);
    assert.equal(view.tracking?.length, 14);
    assert.equal(view.tracking?.[13].lines?.[0].unit, null);
    assert.match(
      view.tracking?.[13].lines?.[0].reasons.join("") ?? "",
      /采购单位/,
    );
    assert.equal(materialPage(view, [], "no-match", "", 0, 25).total, 0);
    assert.equal(
      materialPage(
        view,
        [{ ...first, id: "a", sourceId: "999" }],
        null,
        "",
        0,
        25,
      ).total,
      13,
    );
    assert.equal(materialPage(view, [], null, "", 11, 2).rows.length, 2);
    assert.doesNotMatch(
      JSON.stringify(page),
      /sourceId|sourcePricing|accountFingerprint|password|userName|sourceDetailId/,
    );
    await assert.rejects(
      materialFeed(dir, "other", scope).index(),
      /material_pointer_invalid/,
    );
    a.entry.FSingleName = "changed";
    const after = await runMaterialSync(scope, replayConfig, owner, next);
    assert.equal(after.active.length, 13);
    assert.equal(
      after.results.get("14")?.lastGood,
      next.results.get("14")?.lastGood,
    );
    await feed.publish(after);
    assert.equal((await feed.index()).contracts.length, 13);
    assert.equal((await feed.previous())?.results.size, 14);
    await writeFile(join(dir, "paused"), "");
    assert.equal((await feed.index()).paused, true);
    await writeFile(join(dir, "current.json"), "{}");
    await assert.rejects(feed.previous());
    await assert.rejects(feed.index());
  },
);

const unitRows = (changes: object = {}, inbound = "米") => {
  const row = {
    ...material(),
    lx: "面料",
    QtyUnit: " 米 ",
    cgid: 100,
    cgmxid: 200,
    cgdh: "PO-SYN",
    cgnum: 100,
    rkid: 300,
    rkmxid: 400,
    rkdh: "RK-SYN",
    rknum: 89,
    cyid: 500,
    cymxid: 600,
    cydh: "CY-SYN",
    CYNum: 80,
    cyrq: "2026-12-24",
    ckid: 700,
    ckmxid: 800,
    ckdh: "CK-SYN",
    OutStoreNum: 80,
    ...changes,
  };
  const extra = (id: string, record: object) => ({
    ...page(first.contract, [record], id),
    queryContext: { insideOrderNo: "IN-1" },
  });
  const pages = [
    page(first.contract, [row, row]),
    extra("6086405", {
      id: 200,
      PurContractID: 100,
      PurContractNo: "PO-SYN",
      OrderNum: 100,
      QtyUnit: "米",
    }),
    extra("6086875", {
      id: 400,
      MainID: 300,
      FInStoreNo: "RK-SYN",
      Num: 89,
      QtyUnit: inbound,
    }),
  ] as AinuokeReportSnapshot[];
  const view = projectTrialMaterials(
    first,
    { styleNo: "SYN", insideOrderNo: "IN-1" },
    pages,
  );
  const check = () => trackingEvidence(view, pages, "2026-12-23T15:59:59Z")[0];
  return { view, pages, check };
};
test("tracker corroborates QtyUnit using matched purchases, without changing source facts or double counting joins", () => {
  const { view, pages, check } = unitRows();
  assert.deepEqual(check(), {
    unit: "米",
    reasons: [],
    issued: 80,
    sent: 0,
    reserved: 80,
    shipments: 1,
  });
  assert.equal(
    trackingEvidence(view, pages, "2026-12-23T16:00:00Z")[0].sent,
    80,
  );
  assert.equal(view.rows[0].unit, null);
  assert.equal(view.rows[0].business?.flows.outbound.state, "unit_unknown");
  assert.equal(view.rows[0].business?.purchaseGap.quantity, null);
  Object.assign(pages[0].rows[1].values, { QtyUnit: "码" });
  assert.equal(check().unit, null);
  assert.match(check().reasons.join(""), /单位冲突/);
});
test("no unit guesses or reminders from mismatched, orphan, future or unverified movements", () => {
  assert.equal(unitRows({ QtyUnit: "千克" }).check().unit, null);
  assert.equal(unitRows({ QtyUnit: null }).check().unit, null);
  assert.match(unitRows({}, "千克").check().reasons.join(""), /入库单位冲突/);
  const { view, check } = unitRows();
  const r = view.rows[0];
  r.shipments[0].eventDate = null;
  assert.equal(check().sent, null);
  assert.match(check().reasons.join(""), /出运日期/);
  r.inbounds[0].relation!.status = "shared";
  assert.match(check().reasons.join(""), /分摊/);
  r.purchases[0].relation!.problems.push("颜色差异");
  assert.match(check().reasons.join(""), /规格或颜色/);
});

test("tracking filters operate before pagination, with self-only gaps and a strict purchase threshold", () => {
  const day = "2026-12-23T10:00:00+08:00";
  const now = Date.parse(day);
  const { view, pages } = unitRows();
  const index = materialIndex({
    scope: "fixture",
    checkedAt: day,
    known: [first],
    active: [first],
    results: new Map([
      [first.sourceId, { lastGood: { view, at: day }, attemptedAt: day }],
    ]),
    review: 0,
  });
  const t = index.contracts[0],
    r = t.lines[0];
  const proof = trackingEvidence(view, pages, day)[0];
  const input = { ...index, tracking: [{ pending: null, lines: [proof] }] };
  const read = (
    plus: Partial<MaterialIndex> = {},
    filter: LiveFilter = "all",
    at = now,
  ) => materialPage({ ...input, ...plus }, [], null, "", 0, 1, filter, at);
  const progress = () => read().rows[0].progress;
  r.need = 108;
  assert.equal(progress().rate, 89);
  assert.equal(progress().purchaseGap, 11);
  assert.equal(progress().demandGap, 19);
  assert.ok(progress().chase);
  r.inbound.quantity = 99;
  assert.equal(progress().status, "follow");
  assert.equal(read({}, "chase").total, 0);
  r.purchase.quantity = 0.3;
  r.inbound.quantity = 0.297;
  assert.equal(progress().status, "follow");
  r.purchase.quantity = 100;
  r.inbound.quantity = 98.999;
  assert.equal(progress().status, "chase");
  proof.sent = 108;
  assert.equal(progress().status, "covered");
  proof.sent = 0;
  r.inbound.quantity = 112;
  assert.equal(progress().demandGap, 0);
  assert.equal(progress().purchaseGap, 0);
  r.inbound = { state: "empty", quantity: null, unit: null };
  r.outbound = { state: "empty", quantity: null, unit: null };
  r.shipment = { state: "empty", quantity: null, unit: null };
  Object.assign(proof, {
    sent: null,
    issued: null,
    reserved: null,
    shipments: 0,
  });
  assert.equal(progress().noReceipt, true);
  assert.equal(progress().chase, true);
  assert.equal(r.inbound.quantity, null);
  for (const supply of ["厂供", "客供"]) {
    r.supply = supply;
    assert.equal(progress().status, "other");
    assert.equal(progress().demandGap, null);
    assert.equal(progress().chase, false);
  }
  r.supply = "自购";
  for (const p of [
    read({ paused: true }),
    read({ tracking: undefined }),
    read({}, "all", now + 3600001),
  ]) {
    assert.equal(p.counts.check, 1);
    assert.equal(p.rows[0].progress.demandGap, null);
    assert.equal(p.counts.chase, 0);
  }
  t.pending = true;
  assert.equal(progress().status, "check");
  t.pending = false;
  t.at = "2026-12-23T08:00:00+08:00";
  assert.equal(progress().status, "check");
  t.at = day;
  r.inbound = { state: "known", unit: "码", quantity: 0 };
  assert.equal(progress().status, "check");
  assert.equal(progress().rate, null);
});
test("tracking keeps unit evidence with its own contract through sorting, ownership checks and filters", () => {
  const at = new Date().toISOString();
  const { view, pages } = unitRows();
  const other = {
    ...first,
    sourceId: "17",
    contract: "SYN-17",
    due: "2026-12-20",
  };
  const state = {
    scope: "test",
    checkedAt: at,
    known: [first, other],
    active: [first, other],
    review: 0,
    results: new Map(
      [first, other].map((t) => [
        t.sourceId,
        { lastGood: { view, at }, attemptedAt: at },
      ]),
    ),
  };
  const proof = trackingEvidence(view, pages, at)[0];
  const index = {
    ...materialIndex(state),
    tracking: [
      { pending: null, lines: [proof] },
      { pending: null, lines: [{ ...proof, reasons: ["单位冲突"] }] },
    ],
  };
  const a = materialPage(index, [], null, "", 1, 1);
  assert.equal(a.total, 2);
  assert.equal(a.counts.chase, 1);
  assert.equal(a.counts.check, 1);
  assert.equal(a.rows[0].contract, other.contract);
  assert.equal(a.rows[0].progress.status, "check");
  assert.equal(
    materialPage(
      index,
      [{ ...first, sourceId: "bad", id: "wrong" }],
      null,
      "",
      0,
      10,
    ).counts.chase,
    0,
  );
  assert.equal(
    materialPage(index, [], null, "SYN-17 合成线", 0, 1, "check").total,
    1,
  );
  index.tracking[1].lines[0].reasons = [];
  assert.equal(
    materialPage(index, [], null, "", 0, 1).rows[0].contract,
    other.contract,
  );
});
