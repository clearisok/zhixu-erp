import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparisonGroups,comparisonMaterials,comparisonRows} from '../features/quote-center/model/quote-comparison.ts';

test('对比按采购单位计算含损单耗，并分别列出同名辅料的实际费用',()=>{
 const {fabrics,trims}=comparisonMaterials({
   fabrics:[{name:'格布',purchaseUnit:'meter',segmentLengthCm:80,lossRate:5,unitPrice:10},
     {name:'汗布',purchaseUnit:'kg',segmentLengthCm:100,netWidthCm:145,gsm:200,lossRate:10,unitPrice:20}],
   trims:[{name:'纽扣',specification:'小',usage:4,unit:'颗',lossRate:5,unitPrice:0.2},
     {name:'纽扣',specification:'大',usage:null,unit:'颗',lossRate:0,unitPrice:1}]
 });
 assert.deepEqual(fabrics.map(x=>[x.usage,x.unit,x.amount.toFixed(2)]),[[0.84,'米','8.40'],[0.33,'kg','6.60']]);
 assert.equal(trims[0].amount.toFixed(2),'0.84');
 assert.equal(trims[1].amount,null);
 assert.deepEqual(comparisonMaterials(null),{fabrics:null,trims:null});
});

test("对比只按同一来源与相同规格对齐，不依赖行序，重复候选均保留", () => {
  const group = comparisonGroups();
  const fabric = {name:"格布",sourceLibraryItemId:"f1",purchaseUnit:"meter",supplier:"甲",composition:"棉",
    segmentLengthCm:80,netWidthCm:150,gsm:210,lossRate:5,unitPrice:10};
  const lining = {...fabric, name:"里布", sourceLibraryItemId:"f2"};
  const make = (id, fabrics, trims = []) => comparisonMaterials({fabrics, trims}, group, id);
  const a = make("A", [fabric, lining]);
  const b = make("B", [lining, {...fabric,unitPrice:15}]);
  const rows = comparisonRows([a,b], "fabrics");
  assert.deepEqual(rows.map(row=>[...row.values()].map(v=>v.name)), [["格布","格布"],["里布","里布"]]);
  assert.equal(rows[0].get(1).price, 15);
  assert.equal(JSON.stringify(a).includes("f1"), false);
  assert.equal(JSON.stringify(a).includes("甲"), false);
  for (const change of [{sourceLibraryItemId:"x"},{supplier:"乙"},{name:"新布"},{composition:"麻"},
    {purchaseUnit:"kg"},{gsm:220},{netWidthCm:155}]) {
    assert.equal(comparisonRows([a,make("B",[{...fabric,...change}])],"fabrics").length,3);
  }
  assert.deepEqual(comparisonRows([a,make("B",[fabric,fabric])],"fabrics").map(row=>row.size),[1,1,1,1]);
  const trim = {name:"扣",lineGroupId:"local",specification:"大",unit:"粒",usage:1,unitPrice:2};
  const t = (scope, patch={}) => make(scope,[],[{...trim,...patch}]);
  assert.deepEqual(comparisonRows([t("A"),t("A"),t("B"),t("A",{specification:"小"})],"trims").map(r=>r.size),[2,1,1]);
  const legacy = comparisonMaterials({fabrics:[fabric],trims:[]});
  assert.deepEqual(comparisonRows([legacy,legacy],"fabrics").map(row=>row.size),[1,1]);
});
