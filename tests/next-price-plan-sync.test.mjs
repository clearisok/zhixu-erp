import assert from "node:assert/strict";
import test from "node:test";
import { applyNextCostSyncDecisions, createNextCostSyncCandidates } from "../features/quote-center/model/next-price-plan-sync.ts";
import { copyPriceVersion } from "../features/quote-center/model/quote-calculations.ts";
import { createEmptyFabricCostLine, createEmptyOtherCostLine, createEmptyTrimCostLine } from "../features/quote-center/model/quote-editor-state.ts";
import { createQuoteDraft, getDefaultRevision } from "../features/quote-center/model/quote-view-model.ts";

function fixture(prices = [66, 66], prepare = () => {}) {
  const saved = getDefaultRevision(createQuoteDraft("quote", "Q-1", "2026-12-27"));
  const source = saved.priceVersions[0];
  source.id = "stripe";
  source.name = "彩条";
  source.fabrics = [{ ...createEmptyFabricCostLine("fabric"), name: "面料甲", unitPrice: prices[0] }];
  source.trims = [{ ...createEmptyTrimCostLine("trim"), name: "包装", unit: "套", usage: 1, unitPrice: 3.6 }];
  prices.slice(1).forEach((price, index) => {
    const copy = copyPriceVersion(source, { id: "p" + index, name: "素色", quantity: 10, description: "" });
    copy.fabrics[0].unitPrice = price;
    saved.priceVersions.push(copy);
  });
  prepare(saved.priceVersions);
  const draft = structuredClone(saved);
  draft.priceVersions[0].fabrics.at(-1).unitPrice = 72;
  return { saved, draft, preview: () => createNextCostSyncCandidates(saved, draft, source.id) };
}

const prices = result => result.revision.priceVersions.map(plan => plan.fabrics[0].unitPrice);
const select = (...selectedVersionIds) => ({ scope: "selected", selectedVersionIds });

test("同价方案也不默认复制，不勾选保留全单手填和独立标记", () => {
  const { draft, preview } = fixture();
  draft.baseInfo.note = "共用备注";
  draft.priceVersions[1].labor.value = 8;
  draft.priceVersions[0].fabrics[0].independentFields = ["gsm"];
  const candidates = preview();
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].recommendedScope, "current");
  const key = candidates[0].id;
  for (const decisions of [{}, { [key]: select() }, { [key]: { scope: "current", selectedVersionIds: ["stripe"] } },
    { [key]: { scope: "all", selectedVersionIds: [] } }, { [key]: { scope: "matching", selectedVersionIds: ["p0"] } }]) {
    const result = applyNextCostSyncDecisions(draft, candidates, decisions);
    assert.deepEqual(result.revision, draft);
    assert.deepEqual(result.affectedPriceVersionIds, ["stripe"]);
  }
  const result = applyNextCostSyncDecisions(draft, candidates, { [key]: select("p0") });
  assert.deepEqual(prices(result), [72, 72]);
  assert.deepEqual(result.affectedPriceVersionIds, ["stripe", "p0"]);
  assert.equal(draft.priceVersions[1].fabrics[0].unitPrice, 66);
  assert.deepEqual(result.revision.priceVersions[0], draft.priceVersions[0]);
});

test("重名方案按 ID 选择，面辅料分别勾选，原价不同须明确选择", () => {
  const { draft, preview } = fixture([66, 66, 70]);
  draft.priceVersions[0].trims[0].unitPrice = 4;
  const candidates = preview();
  assert.deepEqual(candidates.map(c => c.category), ["fabrics", "trims"]);
  const [fabric, trim] = candidates;
  const result = applyNextCostSyncDecisions(draft, candidates, {
    [fabric.id]: select("p0"), [trim.id]: select("p1"),
  });
  assert.deepEqual(prices(result), [72, 72, 70]);
  assert.deepEqual(result.revision.priceVersions.map(plan => plan.trims[0].unitPrice), [4, 3.6, 4]);
  assert.deepEqual(prices(applyNextCostSyncDecisions(draft, candidates, { [fabric.id]: select("p1") })), [72, 66, 72]);
});

test("来源重复组保留编辑的第二行，缺组、单方案、只读及跨修订均不复制", () => {
  const { draft, preview } = fixture([66, 69], ([source]) => {
    source.fabrics.push({ ...source.fabrics[0], id: "duplicate", unitPrice: 77 });
  });
  assert.deepEqual(preview(), []);
  assert.deepEqual(draft.priceVersions[0].fabrics.map(line => line.unitPrice), [66, 72]);
  assert.deepEqual(fixture([66]).preview(), []);
  assert.deepEqual(fixture([66, 66], ([source]) => { delete source.fabrics[0].lineGroupId; }).preview(), []);
  const single = fixture();
  assert.deepEqual(createNextCostSyncCandidates(null, single.draft, "stripe"), []);
  assert.deepEqual(createNextCostSyncCandidates({ ...single.saved, revisionId: "old" }, single.draft, "stripe"), []);
  single.draft.readOnly = true;
  assert.deepEqual(single.preview(), []);
});

test("只列唯一、同单位、非独立且无手填冲突的可选目标，不能通过提交额外 ID 覆盖", () => {
  const { draft, preview } = fixture([66, 66, 66, 66, 66, 66, 66, 72, 66], ([, independent, confirmed, meter, duplicate]) => {
    independent.fabrics[0].independentFields = ["unitPrice"];
    confirmed.confirmation = { confirmedGarmentPrice: 20 };
    meter.fabrics[0].purchaseUnit = "meter";
    duplicate.fabrics.push({ ...duplicate.fabrics[0], id: "second" });
  });
  draft.priceVersions[5].fabrics[0].unitPrice = 88;
  draft.priceVersions[6].fabrics[0].id = "replaced";
  const candidates = preview();
  assert.deepEqual(candidates[0].versions.map(v => v.priceVersionId), ["stripe", "p7"]);
  const result = applyNextCostSyncDecisions(draft, candidates, {
    [candidates[0].id]: select(...draft.priceVersions.map(plan => plan.id)),
  });
  const expected = structuredClone(draft);
  expected.priceVersions.at(-1).fabrics[0].unitPrice = 72;
  assert.deepEqual(result.revision, expected);
});

test("来源或目标换单位时不跨方案传递数字或单位，即使改完后单位一致", () => {
  for (const index of [0, 1]) {
    const { draft, preview } = fixture([66, 66], plans => { plans[index].fabrics[0].purchaseUnit = "meter"; });
    draft.priceVersions[index].fabrics[0].purchaseUnit = "kg";
    assert.deepEqual(preview(), []);
  }
});

test("提交复核预览身份、行组、单位和手填值，旧勾选不能传播到变化后的目标", () => {
  const { draft, preview } = fixture();
  const candidates = preview();
  const decisions = { [candidates[0].id]: select("p0") };
  for (const change of [
    r => { r.readOnly = true; },
    r => { r.revisionId = "copy"; },
    r => { r.priceVersions[0].fabrics[0].unitPrice = 75; },
    r => { r.priceVersions[1].fabrics[0].unitPrice = 88; },
    r => { r.priceVersions[1].fabrics[0].independentFields = ["unitPrice"]; },
    r => { r.priceVersions[1].confirmation = { confirmedGarmentPrice: 20 }; },
    r => { r.priceVersions.forEach(p => { p.fabrics[0].purchaseUnit = "meter"; }); },
    r => { r.priceVersions[1].fabrics = []; },
    r => { r.priceVersions[1].fabrics[0].id = "replacement"; },
    r => { r.priceVersions[1].fabrics.push({ ...r.priceVersions[1].fabrics[0], id: "second" }); },
  ]) {
    const changed = structuredClone(draft);
    change(changed);
    assert.deepEqual(applyNextCostSyncDecisions(changed, candidates, decisions).revision, changed);
  }
});

test("以目标自己的用量计算其他费用，制作预设运费不参与", () => {
  const { draft, preview } = fixture([66, 66], plans => {
    plans.forEach((plan, index) => {
      plan.otherCosts = [
        { ...createEmptyOtherCostLine("a" + index), lineGroupId: "cost", unit: "个", unitPrice: 1, usage: index + 1, amount: index + 1 },
        { ...createEmptyOtherCostLine("b" + index), lineGroupId: "freight", unit: "件", unitPrice: 1, usage: 1, amount: 1,
          source: "global", globalSettingId: "manufacturing-preset:cn:freight" },
      ];
    });
  });
  draft.priceVersions[0].otherCosts.forEach(line => { line.unitPrice = line.amount = 3; });
  const candidates = preview().filter(c => c.category === "otherCosts");
  assert.deepEqual(candidates.map(c => c.lineGroupId), ["cost"]);
  const result = applyNextCostSyncDecisions(draft, candidates, { [candidates[0].id]: select("p0") });
  assert.deepEqual(result.revision.priceVersions[1].otherCosts.map(line => line.amount), [6, 1]);
});

test("0、空值与小数不混淆，调价偏移值不等于冻结标记", () => {
  const { draft, preview } = fixture([0.011, null, 0], plans => { plans[1].pricingParameters.fxOffset = "0.3"; });
  draft.priceVersions[0].fabrics[0].unitPrice = 0.012;
  const candidates = preview();
  assert.deepEqual(candidates[0].versions.map(v => v.value), [0.011, null, 0]);
  const result = applyNextCostSyncDecisions(draft, candidates, { [candidates[0].id]: select("p0") });
  assert.deepEqual(prices(result), [0.012, 0.012, 0]);
  assert.equal(result.revision.priceVersions[1].pricingParameters.fxOffset, "0.3");
});
