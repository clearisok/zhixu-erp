import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {projectMaterialProgress,filterProgressRows} from '../features/ainuoke-material-progress/projection.ts';
import {adaptAinuokeMaterialApiSnapshots} from '../features/style-progress/source/ainuoke-material-api-adapter.ts';
import {buildAinuokeMaterialApiPreview} from '../features/style-progress/service/ainuoke-material-api-preview.ts';
import {toAinuokeMaterialImportPreview} from '../features/style-progress/service/ainuoke-material-api-commit.ts';
const at='2026-11-06T08:00:00.000Z';
const order={salesContractNo:'SYN-IT-1',styleNo:'NEW',insideOrderNo:'NEW-1'};
export const itRows=()=>[418.7,349.3,213].map((quantity,i)=>({id:35776,ExpContractNo:'SYN-IT-1',insideorderno:'OLD-1',styleno:'OLD',
  lx:'面料',GoodsNo:'SYN-FABRIC',CnName:'合成面料',CnColor:'紫',StyleColor:'紫',StyleNum:1000,TotalNum:937,
  cgid:6031,cgmxid:31711,cgdh:'SYN-PO',cgnum:952,cgprice:70.5,goodsamount:67116,CurrencyName:'RMB',
  rkid:8919,rkmxid:35631+i,rkdh:'SYN-IN',rknum:quantity,
  cyid:11471,cymxid:85212+i,cydh:'SYN-SHIP',CYNum:quantity,ckid:4909,ckmxid:38220+i,ckdh:'SYN-OUT',OutStoreNum:quantity}));
export function page(reportId,rows,queryContext={salesContractNo:'SYN-IT-1'}){
  return {schemaVersion:'ainuoke-direct-read.v2',reportId,fetchedAt:at,page:1,pageSize:50,total:rows.length,queryContext,
    snapshotHash:'synthetic',rows:rows.map(values=>({sourceRowIdentity:reportId+':sha256:'+createHash('sha256').update(JSON.stringify(values)).digest('hex'),values}))};
}
const main=(rows=itRows())=>page('6087051',rows);
test('self-purchase demand and factory records retain separate identities and transaction history',()=>{
  const original={...itRows()[0],SupplyType:'自购'};
  const revised={...original,id:35777,SupplyType:'厂供',TotalNum:740,
    cgmxid:31712,cgnum:50,rkmxid:35640,rknum:40,cymxid:85220,CYNum:30,ckmxid:38230,OutStoreNum:20};
  const view=projectMaterialProgress(order,[main([original,revised])]);
  assert.equal(view.sourceStatus,'ready');assert.equal(view.rows.length,2);assert.equal(view.factoryExcluded,0);
  assert.deepEqual(view.rows.map(r=>r.demand.requiredQuantity).sort((a,b)=>a-b),[740,937]);
  const factory=view.rows.find(r=>r.demand.supplyMethod==='厂供');
  assert.deepEqual(filterProgressRows(view,'厂供','all','all'),[factory]);
  assert.equal(view.summary.fabric.demands+view.summary.trim.demands,1);
  assert.equal(view.groups.length,1); // canonical material key and existing plans remain stable
  assert.equal(factory.purchases[0].quantity,50);assert.equal(factory.inbounds[0].quantity,40);
  assert.equal(factory.shipments[0].quantity,30);assert.equal(factory.outbounds[0].quantity,20);
  assert.ok(factory.issues.some(s=>s.includes('不参与自购')));
  assert.ok(view.rows.every(r=>r.purchaseShortfall===null&&r.purchaseExcess===null&&r.status===null));
  assert.deepEqual(projectMaterialProgress(order,[main([original,revised])]),view);
});
test('IT uses row facts only: one demand, one purchase, three different inbound details',()=>{
  const p=main();p.headerTotals={TotalNum:999999,cgnum:5780,rknum:999999};p.sum={goodsamount:416534};
  const result=buildAinuokeMaterialApiPreview({snapshots:[p]});
  assert.equal(result.pipeline.demands.length,1);assert.equal(result.pipeline.demands[0].requiredQuantity,937);
  assert.equal(result.pipeline.purchaseEvents.length,1);assert.equal(result.pipeline.purchaseEvents[0].quantity,952);
  assert.equal(result.pipeline.inboundEvents.length,3);assert.equal(result.pipeline.inboundEvents.reduce((n,e)=>n+e.quantity,0),981);
  assert.equal(JSON.stringify(result).includes('999999'),false);
  const view=projectMaterialProgress(order,[p]);assert.equal(view.sourceStatus,'ready');
  assert.equal(view.insideOrderDrift,false);assert.equal(view.rows[0].status,null);assert.equal(view.rows[0].purchased,null);
});
test('equal quantities with different detail IDs remain separate',()=>{
  const a=itRows()[0],b={...a,cgmxid:31714,rkmxid:35699};
  const result=buildAinuokeMaterialApiPreview({snapshots:[main([a,b])]});
  assert.equal(result.pipeline.purchaseEvents.length,2);assert.equal(result.pipeline.inboundEvents.length,2);
});
test('same demand/event identity with contradictory facts is not accepted',()=>{
  for(const change of [{rknum:999},{cgnum:999},{TotalNum:999},{CurrencyName:'USD'},{cgid:9},{SupplierName:'OTHER'}]) {
    const a=itRows()[0];assert.equal(projectMaterialProgress(order,[main([a,{...a,...change}])]).sourceStatus,'incomplete');
  }
});

test('an unverified main-table unit cannot certify demand or transaction totals',()=>{
  const view=projectMaterialProgress(order,[main(itRows().map(row=>({...row,QtyUnit:'米'})))]);
  assert.equal(view.sourceStatus,'ready');assert.equal(view.rows[0].unit,null);
  assert.equal(view.rows[0].purchased,null);assert.equal(view.rows[0].status,null);
});
test('distinct demands with otherwise identical facts do not collapse; shared transactions are unallocated',()=>{
  const a=itRows()[0],b={...a,id:35777};
  const result=adaptAinuokeMaterialApiSnapshots([main([a,b])]);assert.equal(result.rows.length,2);
  assert.ok(result.rows.every(row=>row.unallocatedFlows.includes('purchase')));
  const view=projectMaterialProgress(order,[main([a,b])]);assert.equal(view.rows.length,2);
  assert.ok(view.rows.every(row=>row.purchased===null&&row.issues.some(i=>i.includes('共享'))));
});
test('unit matches require independent entity, main ID, document and quantity',()=>{
  const units=page('6086405',[{id:31711,PurContractID:6031,PurContractNo:'SYN-PO',OrderNum:952,QtyUnit:'千克'}],{insideOrderNo:'OLD-1'});
  const view=projectMaterialProgress(order,[main(),units]);
  assert.equal(view.sourceStatus,'ready');assert.equal(view.rows[0].purchases[0].unit,'千克');
  assert.equal(view.rows[0].unit,null);assert.equal(view.rows[0].status,null); // never infer demand/other flow units
  for(const change of [{PurContractID:1},{OrderNum:951},{PurContractNo:'OTHER'}]) {
    const bad=page('6086405',[{...units.rows[0].values,...change}],{insideOrderNo:'OLD-1'});
    assert.equal(projectMaterialProgress(order,[main(),bad]).rows[0].purchases[0].unitMatchStatus,'conflict');
  }
});
test('unit conflicts and missing unit stay unknown; no material-name guessing',()=>{
  const unit={id:31711,PurContractID:6031,PurContractNo:'SYN-PO',OrderNum:952,QtyUnit:'千克'};
  for(const rows of [[unit,{...unit,QtyUnit:'米'}],[{...unit,QtyUnit:null}],[{...unit,QtyUnit:123}],[{...unit,QtyUnit:'x'.repeat(17)}],[{...unit,id:88888}]]) {
    const view=projectMaterialProgress(order,[main(),page('6086405',rows,{insideOrderNo:'OLD-1'})]);
    assert.equal(view.rows[0].purchases[0].unit,null);
  }
});
test('outdated, unrelated or incomplete supplementary evidence cannot enter the read model',()=>{
  const unit=page('6086405',[],{insideOrderNo:'OLD-1'});
  for(const change of [{fetchedAt:'2026-11-01T00:00:00Z'},{queryContext:{insideOrderNo:'OTHER'}},{total:2}]) {
    assert.equal(projectMaterialProgress(order,[main(),{...unit,...change}]).sourceStatus,'incomplete');
  }
});
test('mixed contracts and mixed source versions fail closed',()=>{
  assert.equal(projectMaterialProgress(order,[main([{...itRows()[0],ExpContractNo:'SYN-IT-10'}])]).sourceStatus,'identity_mismatch');
  assert.equal(projectMaterialProgress(order,[main(),page('6087050',itRows(),{insideOrderNo:'OLD-1'})]).sourceStatus,'incomplete');
});
test('missing transaction identity retains readable observation but no reliable sum',()=>{
  const row={...itRows()[0]};delete row.cgmxid;
  const view=projectMaterialProgress(order,[main([row])]);assert.equal(view.sourceStatus,'ready');
  assert.equal(view.rows[0].purchases[0].quantity,952);assert.equal(view.rows[0].purchased,null);
});
test('new Server source cannot be committed through old Browser import',()=>{
  assert.throws(()=>toAinuokeMaterialImportPreview(buildAinuokeMaterialApiPreview({snapshots:[main()]}),'synthetic'),/不受支持/);
});

test('self-purchase demand without a purchase remains; unknown supply is not self-purchase',()=>{
 const base=itRows()[0];
 const demand={...base,SupplyType:'自购',cgid:null,cgmxid:null,cgdh:null,cgnum:null,rkid:null,rkmxid:null,rkdh:null,rknum:null,cyid:null,cymxid:null,cydh:null,CYNum:null,ckid:null,ckmxid:null,ckdh:null,OutStoreNum:null};
 const view=projectMaterialProgress(order,[main([demand,{...demand,id:35778,SupplyType:'待核对'}])]);
 assert.equal(view.sourceStatus,'ready');assert.equal(view.rows.length,2);
 assert.equal(view.summary.fabric.demands+view.summary.trim.demands,1);
 assert.ok(view.rows.every(row=>row.purchases.length===0&&row.purchaseShortfall===null));
});

// Reconstructed shapes from the 2026-11-07 and 2026-11-12 field checks.
// All identifiers and links here are synthetic. No historical raw file is required.
test('historical demand counts: repeated movements do not multiply needs or offset factory supply', () => {
  for (const [count, self, expanded] of [[38,30,38],[15,10,17]]) {
    const rows = Array.from({length:count}, (_,i)=>({
      id:1000+i, ExpContractNo:order.salesContractNo, insideorderno:order.insideOrderNo,
      styleno:order.styleNo, lx:'面料', SupplyType:i<self?'自购':'厂供',
      GoodsNo:'SYN-'+i,CnName:'合成主布',CnColor:'蓝',StyleColor:'蓝',StyleNum:100,TotalNum:100,
    }));
    for (let i=count; i<expanded; i++) rows.push({...rows[0],rkid:i,rkmxid:500+i,rkdh:'SYN-'+i,rknum:10});
    const view=projectMaterialProgress(order,[main(rows)]);
    assert.equal(view.sourceStatus,'ready');
    assert.equal(view.rows.length,count);
    assert.equal(view.summary.fabric.demands,self);
    assert.equal(filterProgressRows(view,'厂供','all','all').length,count-self);
    assert.equal(view.rows.flatMap(row=>row.inbounds).length,expanded-count);
    assert.equal(view.summary.quantitiesAggregatedAcrossDemands,false);
  }
});

test('historical purchase units never certify demand units or a numerical purchasing gap',()=>{
  for (const [kind,report,quantity,unit] of [
    ['面料','6086405',1463,'千克'],['面料','6086405',1220,'千克'],
    ['辅料','6086408',12600,'个'],['辅料','6086408',10500,'个'],
  ]) {
    const item={...itRows()[0],lx:kind,SupplyType:'自购',cgnum:quantity};
    const detail={id:item.cgmxid,PurContractID:item.cgid,PurContractNo:item.cgdh,OrderNum:quantity,QtyUnit:unit};
    const purchase=page(report,[detail],{insideOrderNo:item.insideorderno});
    const view=projectMaterialProgress(order,[main([item]),purchase]);
    assert.equal(view.sourceStatus,'ready');
    const [row]=view.rows;
    assert.equal(row.purchases[0].unit,unit);
    assert.equal(row.purchases[0].quantity,quantity);
    assert.equal(row.unit,null);
    assert.equal(row.purchaseShortfall,null);
    assert.equal(row.purchaseExcess,null);
    assert.equal(row.status,null);
  }
});

test('historical inbound and excess warehouse pairs retain separate quantities',()=>{
  for(const [inbound,extra] of [[22,3],[340,29],[14063,37]]){
    const view=projectMaterialProgress(order,[main([{...itRows()[0],SupplyType:'自购',rknum:inbound,num_dyc:extra}])]);
    assert.equal(view.sourceStatus,'ready');
    const [row]=view.rows;
    const [receipt]=row.inbounds;
    assert.equal(receipt.quantity,inbound);
    assert.equal(receipt.excessWarehouse.quantity,extra);
    assert.equal(receipt.excessWarehouse.includedInInbound,false);
    assert.equal(receipt.excessWarehouse.unit,null);
    assert.equal(row.status,null);
  }
});
