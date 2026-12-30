import assert from "node:assert/strict";
import test from "node:test";
import { mergeDraft } from "../features/quote-center/model/draft-recovery.ts";
import { createQuoteDraft } from "../features/quote-center/model/quote-view-model.ts";
import {
  createEmptyFabricCostLine, createEmptyOtherCostLine, createEmptyTrimCostLine,
} from "../features/quote-center/model/quote-editor-state.ts";
import { quoteSnapshotFromBrowser } from "../server/quotes/decimal-projection.ts";

const revision = q => q.revisions[0];
const plan = q => revision(q).priceVersions[0];
const fabric = q => plan(q).fabrics[0];
function sample() {
  const base = createQuoteDraft("quote", "QT1", "2026-12-28", {
    laborCurrency: "USD", markupRate: 7, usdCnyRate: 6.835,
  });
  const p = plan(base);
  p.labor.value = 2.7;
  p.fabrics = [{ ...createEmptyFabricCostLine("f"), name: "主布", unitPrice: 11.06, gsm: 220 }];
  p.trims = [{ ...createEmptyTrimCostLine("t"), name: "拉链", usage: 1, unitPrice: 2 }];
  p.otherCosts = [{ ...createEmptyOtherCostLine("o"), name: "包装", usage: 1, unitPrice: 3, amount: 3 }];
  return { base, local: structuredClone(base), server: structuredClone(base) };
}
const choose = (items, side = "local") => Object.fromEntries(items.map(c => [c.id, side]));

test("最新服务器为底，只带入可编辑输入，精度、空值、零、附件及受限投影不丢失", () => {
  const { base, local, server } = sample();
  revision(local).baseInfo.quoteStyleNo = "XY-333";
  plan(local).quantity = 0;
  plan(local).labor.value = 2.700000000000001;
  fabric(local).gsm = null;
  fabric(local).lossRate = 0;
  plan(local).pricingParameters.usdCnyRate = 6.8123456789012;
  revision(local).note = "旧修订备注";
  revision(local).imageAttachmentIds = ["old"];
  plan(local).pricingParameters.fxOffset = "old";
  plan(local).confirmation = { note: "不采用" };
  plan(local).shortName = "旧方案";
  local.activeEstimateCost = { id: "old" };

  revision(server).baseInfo.styleName = "衬衫";
  revision(server).imageAttachmentIds = ["new"];
  revision(server).styleImageAttachmentId = "new";
  revision(server).fileAttachmentIds = ["server-file"];
  server.revisions.push({ ...structuredClone(revision(server)), revisionId: "old", readOnly: true });
  delete server.activeEstimateCost;
  delete server.estimateCostHistory;
  plan(server).pricingParameters.fxOffset = "-0.09";
  plan(server).pricingParameters.configuration = { schemaVersion: 1, status: "configured", sources: [] };
  plan(server).name = "新方案";
  plan(server).confirmation = { note: "服务器" };
  fabric(server).independentFields = ["name"];
  fabric(server).unitPrice = 12.7;

  const snapshots = structuredClone([base, local, server]);
  const { merged, conflicts, changed } = mergeDraft(base, local, server);
  assert.deepEqual(conflicts, []);
  assert.ok(changed);
  const expected = structuredClone(server);
  revision(expected).baseInfo.quoteStyleNo = "XY-333";
  plan(expected).quantity = 0;
  plan(expected).labor.value = plan(local).labor.value;
  plan(expected).pricingParameters.usdCnyRate = plan(local).pricingParameters.usdCnyRate;
  fabric(expected).gsm = null;
  fabric(expected).lossRate = 0;
  assert.deepEqual(merged, expected);
  assert.equal(plan(quoteSnapshotFromBrowser(merged)).labor.value, "2.700000000000001");
  assert.deepEqual([base, local, server], snapshots);
  assert.equal(mergeDraft(base, merged, merged).changed, false);
});

test("重叠按字段选择，已在服务器生效的修改不再提示，不覆盖同一行其他字段", () => {
  const { base, local, server } = sample();
  revision(local).baseInfo.note = "本地备注";
  revision(server).baseInfo.note = "最新备注";
  revision(local).baseInfo.styleName = revision(server).baseInfo.styleName = "一致";
  fabric(local).unitPrice = 22.0037;
  fabric(server).unitPrice = 21.98;
  fabric(local).segmentLengthCm = 188;
  fabric(server).gsm = 212;
  const pending = mergeDraft(base, local, server);
  assert.equal(pending.conflicts.length, 2);
  assert.equal(revision(pending.merged).baseInfo.note, "最新备注");
  assert.equal(fabric(pending.merged).unitPrice, 21.98);
  assert.equal(fabric(pending.merged).segmentLengthCm, 188);
  const price = pending.conflicts.find(c => c.local === "22.0037");
  assert.deepEqual([price.base, price.server], ["11.06", "21.98"]);
  const done = mergeDraft(base, local, server, { ...choose(pending.conflicts, "server"), [price.id]: "local" });
  assert.deepEqual(done.conflicts, pending.conflicts);
  assert.equal(revision(done.merged).baseInfo.note, "最新备注");
  assert.equal(fabric(done.merged).unitPrice, 22.0037);
  assert.equal(fabric(done.merged).gsm, 212);
});

test("方案、行顺序和名称变化仍按稳定身份恢复，新增方案不被隐式同步", () => {
  const { base, local, server } = sample();
  for (const q of [base, local, server]) {
    plan(q).fabrics.push({ ...fabric(q), id: "f/2", lineGroupId: "g/2" });
    revision(q).priceVersions.push({ ...structuredClone(plan(q)), id: "p/2" });
  }
  fabric(local).unitPrice = 12;
  fabric(server).unitPrice = 13;
  const [issue] = mergeDraft(base, local, server).conflicts;
  plan(server).fabrics.reverse();
  plan(server).name = "素色";
  revision(server).priceVersions.reverse();
  revision(server).priceVersions.push({ ...structuredClone(plan(server)), id: "p/3" });
  const result = mergeDraft(base, local, server, { [issue.id]: "local" });
  assert.deepEqual(result.conflicts.map(c => c.id), [issue.id]);
  assert.deepEqual(revision(result.merged).priceVersions.map(p => p.fabrics.map(f => f.unitPrice)), [
    [11.06, 11.06], [11.06, 12], [11.06, 11.06],
  ]);
});

test("删除或重建同名行、替换来源、删除方案后只读保留我的输入，不能强行复活", () => {
  for (const remove of [
    q => plan(q).fabrics.splice(0, 1),
    q => { fabric(q).id = "different-row"; },
    q => { fabric(q).lineGroupId = "another-group"; },
    q => { fabric(q).sourceLibraryItemId = "different-fabric"; },
    q => { plan(q).id = "different-plan"; },
    q => { plan(q).fabrics.push(structuredClone(fabric(q))); },
  ]) {
    const { base, local, server } = sample();
    fabric(local).unitPrice = 25.87654;
    remove(server);
    const { conflicts } = mergeDraft(base, local, server);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].serverOnly, true);
    assert.match(conflicts[0].local, /25\.87654/);
    const result = mergeDraft(base, local, server, choose(conflicts));
    assert.deepEqual(result.merged, server);
    assert.equal(result.changed, false);
  }
});

test("新增行保留并发新增，删除与服务端修改冲突需要显式选择，双方删除不重复提示", () => {
  const { base, local, server } = sample();
  plan(local).fabrics = [{ ...createEmptyFabricCostLine("f2"), name: "里布" }];
  plan(server).fabrics.push({ ...createEmptyFabricCostLine("f3"), name: "领布" });
  plan(local).trims = [];
  const simple = mergeDraft(base, local, server);
  assert.deepEqual(simple.conflicts, []);
  assert.deepEqual(plan(simple.merged).fabrics.map(f => f.id), ["f3", "f2"]);
  assert.deepEqual(plan(simple.merged).trims, []);
  fabric(server).gsm = 150;
  plan(server).trims = [];
  const { conflicts, merged } = mergeDraft(base, local, server);
  assert.equal(conflicts.length, 1);
  assert.equal(fabric(merged).gsm, 150);
  assert.deepEqual(plan(mergeDraft(base, local, server, choose(conflicts)).merged).fabrics.map(f => f.id), ["f3", "f2"]);
  plan(server).fabrics.push({ ...createEmptyFabricCostLine("f2"), name: "另一行" });
  const collision = mergeDraft(base, local, server);
  assert.ok(collision.conflicts.some(c => c.serverOnly));
});

test("品牌和业务员、工价和币种、采购单位和单价不可交叉拼接", () => {
  const { base, local, server } = sample();
  Object.assign(revision(local).baseInfo, { salespersonId: "1", salespersonName: "张三" });
  Object.assign(revision(server).baseInfo, { brandId: "2", brandName: "新品牌" });
  plan(local).labor.value = 3.064;
  plan(server).pricingParameters.laborCurrency = "CNY";
  fabric(local).unitPrice = 31;
  fabric(server).purchaseUnit = "meter";
  const pending = mergeDraft(base, local, server);
  assert.equal(pending.conflicts.length, 3);
  assert.deepEqual(pending.merged, server);
  assert.equal(pending.changed, false);
  const { merged } = mergeDraft(base, local, server, choose(pending.conflicts));
  assert.deepEqual(merged, local);
});

test("其他费用合并因子后重算，拒绝把旧计算金额套在新用量上", () => {
  const { base, local, server } = sample();
  Object.assign(plan(local).otherCosts[0], { usage: 2, amount: 6 });
  Object.assign(plan(server).otherCosts[0], { unitPrice: 5, amount: 5 });
  const { merged, conflicts } = mergeDraft(base, local, server);
  assert.equal(conflicts.length, 0);
  assert.equal(plan(merged).otherCosts[0].amount, 10);
});

test("已失去成本或设置权限时不能恢复受限字段，加工报价不带入经销成本", () => {
  const { base, local, server } = sample();
  revision(local).baseInfo.note = "我的改动";
  plan(local).labor.value = 2.22;
  plan(local).pricingParameters.usdCnyRate = 7;
  fabric(local).name = "修改主布";
  const restricted = { costs: false, settings: false };
  const result = mergeDraft(base, local, server, {}, restricted);
  assert.equal(result.conflicts.length, 3);
  assert.ok(result.conflicts.every(c => c.serverOnly));
  const forced = mergeDraft(base, local, server, choose(result.conflicts), restricted);
  assert.deepEqual(plan(forced.merged), plan(server));
  assert.equal(revision(forced.merged).baseInfo.note, "我的改动");
  for (const q of [base, local, server]) revision(q).baseInfo.quoteType = "processing";
  const processing = mergeDraft(base, local, server);
  assert.equal(plan(processing.merged).labor.value, 2.22);
  assert.equal(plan(processing.merged).pricingParameters.usdCnyRate, 6.835);
  assert.equal(fabric(processing.merged).name, "主布");
});

test("修订身份不一致、历史、删除或其他报价均不应用任何草稿", () => {
  for (const change of [
    q => { q.defaultRevisionId = "new"; },
    q => { revision(q).readOnly = true; },
    q => { q.deletedAt = "2026-12-29"; },
    q => { q.id = "another"; },
  ]) {
    const { base, local, server } = sample();
    revision(local).baseInfo.note = "待恢复";
    change(server);
    const result = mergeDraft(base, local, server);
    assert.ok(result.conflicts[0].serverOnly);
    assert.equal(result.changed, false);
    assert.deepEqual(result.merged, server);
  }
});

test("服务器改运费时原费用行顺序保持，选择本地时同时采用运费和对应费用行", () => {
  const { base, local, server } = sample();
  for (const q of [base, local, server]) {
    Object.assign(plan(q).pricingParameters, { includeFreight: true, freightAmount: 1 });
    plan(q).otherCosts.unshift({
      ...createEmptyOtherCostLine("freight"), globalSettingId: "manufacturing-preset:default",
      source: "global", usage: 1, unitPrice: 1, amount: 1, name: "运费", overridden: false,
    });
  }
  plan(server).pricingParameters.freightAmount = 3.6;
  Object.assign(plan(server).otherCosts[0], { unitPrice: 3.6, amount: 3.6 });
  const idle = mergeDraft(base, local, server);
  assert.deepEqual(idle.merged, server);
  assert.equal(idle.changed, false);
  plan(local).pricingParameters.freightAmount = 2.88;
  Object.assign(plan(local).otherCosts[0], { unitPrice: 2.88, amount: 2.88 });
  const pending = mergeDraft(base, local, server);
  assert.equal(pending.conflicts.length, 1);
  assert.deepEqual(pending.merged, server);
  const done = mergeDraft(base, local, server, choose(pending.conflicts));
  assert.equal(plan(done.merged).pricingParameters.freightAmount, 2.88);
  assert.deepEqual(plan(done.merged).otherCosts.filter(o => o.id === "freight"), [plan(local).otherCosts[0]]);
});
