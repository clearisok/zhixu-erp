import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparisonMaterials} from '../features/quote-center/model/quote-comparison.ts';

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
