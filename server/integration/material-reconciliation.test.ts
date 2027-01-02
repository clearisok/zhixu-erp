import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hash } from "../ainuoke-source/contract.js";
import { projectTrialMaterials, type LastGood, type LiveState } from "../ainuoke-source/material-trial.js";
import { reconcile, visibleLines } from "../ainuoke-source/material-reconciliation.js";
import { materialIndex, materialPage, trackingIndex } from "../cargo/next-materials.js";
import { validateMaterialState } from "../edge/accept.js";
import { materialFeed } from "../local-edition/material-feed.js";
import type { Directory } from "../local-edition/direct-sync.js";
import type { AinuokeReportSnapshot } from "../../features/ainuoke-api/model/ainuoke-api.js";

const t = { sourceId: "1", contract: "SYN-1", due: "2027-01-04" };
const scope = { contracts: [t], owner: "SYN", sourceKey: "synthetic", accountFingerprint: "a".repeat(64) };
const directory = { bundle: { discoveryAfter: [{ rows: [{ values: {
  id: t.sourceId, BillNo: t.contract, userName: scope.owner, DeliveryDate: t.due,
} }] }] } } as unknown as Directory;
const at = (i: number) => new Date(Date.now() - 60000 + i * 1000).toISOString();
const raw = (id: string, n: number, name = "合成标签") => ({
  id, ExpContractID: "1", ExpContractDetailID: "1", ExpContractNo: t.contract,
  styleno: "SYN", insideorderno: "IN-1", lx: "辅料", GoodsNo: "SYN-CODE",
  CnName: name, CnColor: "", CnComposition: "SYN-A",
  TotalNum: n, SupplyType: "自购", QtyUnit: "个",
});
function read(i: number, ...inputs: ReturnType<typeof raw>[]): LastGood {
  const time = at(i);
  const page = { schemaVersion: "ainuoke-direct-read.v2", reportId: "6087051",
    queryContext: { salesContractNo: t.contract }, snapshotHash: "synthetic", fetchedAt: time,
    page: 1, pageSize: 500, total: inputs.length,
    rows: inputs.map((values, index) => ({ values, sourceRowIdentity: "6087051:sha256:" + String(index + 1).padStart(64, "0") })),
  } as unknown as AinuokeReportSnapshot;
  const view = projectTrialMaterials(t, { styleNo: "SYN", insideOrderNo: "IN-1" }, [page], true);
  return { view, at: time, tracking: view.rows.map(() => ({
    reasons: [], unit: "个", demand: { unit: "个", problem: null }, sent: 0,
    issued: 0, shipments: 0, reserved: 0,
  })) };
}
function advance(prior: LastGood, fresh: LastGood) {
  const change = reconcile(prior, fresh);
  if (change) fresh.reconciliation = change;
  return fresh;
}
function state(good: LastGood): LiveState {
  return { scope: hash(["next-material.v1", scope]), active: [t], known: [t], review: 0,
    checkedAt: good.at, results: new Map([[t.sourceId, { attemptedAt: good.at, lastGood: good }]]) };
}
const peer = (n: number) => raw("3", n, "合成贴纸");
const single = () => read(0, raw("1", 10), peer(3));
const parts = () => read(1, raw("4", 6), raw("5", 4), peer(5));
const keys = (g: LastGood) => visibleLines(g).map((x) => x.row.demand.sourceDetailId).sort();

test("same code with two names: split and merge each color independently, with exact quantities", () => {
  const a = single();
  const b = read(1, raw("4", 6), raw("5", 4), raw("6", 1, "合成贴纸"), raw("7", 2, "合成贴纸"));
  for (const { demand } of a.view.rows) demand.garmentColors = ["10黄-A", "20蓝-B"];
  for (const { demand } of b.view.rows) {
    const yellow = ["4", "6"].includes(demand.sourceDetailId!);
    demand.materialColor = yellow ? "10黄" : "20蓝";
    demand.garmentColors = [yellow ? "10黄-A" : "20蓝-B"];
  }
  const split = advance(a, b);
  assert.deepEqual(keys(split), ["4", "5", "6", "7"]);
  assert.equal(split.reconciliation?.replacements.length, 2);
  validateMaterialState(state(split), state(a), scope, directory);
  const merged = advance(split, { ...a, at: at(2) });
  assert.deepEqual(keys(merged), ["1", "3"]);
  assert.equal(merged.reconciliation?.replacements.length, 2);
  validateMaterialState(state(merged), state(split), scope, directory);
  assert.equal(reconcile(merged, { ...a, at: at(3) }), undefined);
});

test("merge retaining an ID and decimal conservation, no rounding tolerance", () => {
  const before = read(0, raw("4", .1), raw("5", .2), raw("6", 8));
  const after = advance(before, read(1, raw("4", .3), raw("6", 8)));
  assert.equal(after.reconciliation?.replacements.length, 1);
  assert.deepEqual(keys(after), ["4", "6"]);
  const short = advance(before, read(1, raw("4", .29999999), raw("6", 8)));
  assert.deepEqual(keys(short), ["4", "5", "6"]);
  assert.equal(short.reconciliation?.held.length, 2);
});

test("partial reads retain only ambiguous material and its time, never count candidates twice, recover after restart", async (ctx) => {
  const root = await mkdtemp(join(tmpdir(), "next-holds-"));
  ctx.after(() => rm(root, { recursive: true }));
  const feed = materialFeed(root, "test", scope);
  const prior = single();
  const first = advance(prior, read(1, raw("4", 6), peer(7)));
  validateMaterialState(state(first), state(prior), scope, directory);
  await feed.publish(state(first));
  const persisted = (await feed.previous())!.results.get("1")!.lastGood!;
  const second = advance(persisted, read(2, peer(9), raw("4", 6), raw("5", 3)));
  assert.deepEqual(keys(second), ["1", "3"]);
  validateMaterialState(state(second), state(persisted), scope, directory);
  const s = state(second);
  const index = { ...materialIndex(s), tracking: trackingIndex(s) };
  const page = materialPage(index, [], null, "", 0, 25);
  const frozen = page.rows.find((r) => r.pending)!;
  assert.equal(frozen.at, prior.at);
  assert.equal(frozen.item.need, 10);
  assert.match(frozen.progress.reasons.join(""), /历史需求/);
  assert.equal(frozen.progress.status, "check");
  const updated = page.rows.find((r) => !r.pending)!;
  assert.equal(updated.item.need, 9);
  assert.equal(updated.at, second.at);
  assert.equal(materialPage(index, [], null, "贴纸", 0, 25).pendingDetails.length, 0);
  assert.equal(page.total, 2);
  assert.equal(page.pendingDetails.length, 1);
  assert.deepEqual(keys(advance(second, parts())), ["3", "4", "5"]);
  assert.equal(reconcile(second, single()), undefined);
});

test("a missing line with no successor stays held and cannot be forgotten or relabeled in transit", () => {
  const prior = single(), b = advance(prior, read(1, peer(6)));
  assert.deepEqual(keys(b), ["1", "3"]);
  for (const edit of [
    (g: LastGood) => { delete g.reconciliation; },
    (g: LastGood) => { g.reconciliation!.held[0].at = g.at; },
    (g: LastGood) => { g.reconciliation!.held[0].row.demand.requiredQuantity++; },
    (g: LastGood) => { g.reconciliation!.hidden.push("3"); },
  ]) {
    const fake = structuredClone(b);
    edit(fake);
    assert.throws(() => validateMaterialState(state(fake), state(prior), scope, directory), /edge_missing_demand/);
  }
  const failed = state(b);
  failed.results.set("1", { attemptedAt: at(2), lastGood: b, problem: "trial_empty_report" });
  validateMaterialState(failed, state(b), scope, directory);
  assert(materialPage({ ...materialIndex(failed), tracking: trackingIndex(failed) }, [], null, "", 0, 25)
    .rows.every((r) => r.pending));
});

test("reject cross-spec, unit, color, missing proof, many-to-many and cross-contract coincidences", () => {
  for (const breakMatch of [
    (g: LastGood) => { g.view.rows[0].demand.specification = "different"; },
    (g: LastGood) => { g.view.rows[0].demand.materialColor = "红"; },
    (g: LastGood) => { g.view.rows[0].demand.materialCode = "different"; },
    (g: LastGood) => { g.view.rows[0].demand.salesContractNo = "other"; },
    (g: LastGood) => { g.tracking![0].unit = "米"; },
    (g: LastGood) => { g.tracking![0].demand = { unit: null, problem: "待核" }; },
    (g: LastGood) => { g.view.rows[0].demand.requiredQuantity = 0; },
  ]) {
    const b = parts();
    breakMatch(b);
    assert.equal(reconcile(single(), b)?.held.length, 1);
  }
  assert.equal(reconcile(read(0, raw("1", 4), raw("2", 6)), parts())?.held.length, 2);
  const duplicate = parts();
  duplicate.view.rows.push(duplicate.view.rows[0]);
  assert.throws(() => reconcile(single(), duplicate), /trial_material_identity/);
});
