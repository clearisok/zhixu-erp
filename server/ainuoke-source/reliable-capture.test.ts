import test from 'node:test';
import assert from 'node:assert/strict';
import {reliableWorkerFixture,selectedConfig} from '../integration/selected-source-fixture.js';
import {validateCatalogDiagnostic} from './sync-diagnostics.js';
import {SourceError} from './contract.js';
import type {ReliableRead} from './reliable-capture.js';

const contracts=['SYN-SALES-1','SYN-SALES-2','SYN-SALES-3','SYN-SALES-4','SYN-SALES-5'];
const request={mode:'catalog-contracts' as const,contracts};
type Fixture={capture:{reads:ReliableRead[];metrics:{httpAttempts:number};contractFailures:Record<string,unknown>};requests:unknown[]};
const raw=reliableWorkerFixture('catalog-contracts','',contracts) as Fixture;
test('v2 real synthetic SDK protocol validates; every detail report is double-read at 500',async()=>{
 const checked=await validateCatalogDiagnostic(raw,selectedConfig,request,Date.now());
 assert.equal(checked.capture.result,'complete');
 assert.ok('integrity'in checked.capture&&checked.capture.integrity);
 assert.equal(checked.diagnostics.length,raw.capture.metrics.httpAttempts);
 assert.ok(raw.capture.reads.every(r=>r.pages.every(p=>p.pageSize===500)));
 if(checked.capture.mode!=='catalog-contracts')assert.fail();
 assert.equal(Object.values(checked.capture.contracts).filter(c=>!('code'in c)).length,5);
});
test('invalid complete detail evidence isolates one contract and preserves four valid contracts',async()=>{
 const value=structuredClone(raw),read=value.capture.reads.find(r=>r.contract===contracts[0])!;
 read.pages[0].pageSize=50;
 const checked=await validateCatalogDiagnostic(value,selectedConfig,request,Date.now());
 if(checked.capture.mode!=='catalog-contracts')assert.fail();
 assert.equal(Object.values(checked.capture.contracts).filter(c=>!('code'in c)).length,4);
 const bad=checked.capture.contracts[contracts[0]];assert.ok('code'in bad);
 assert.equal((bad as {failure:{ruleId:string}}).failure.ruleId,'REPORT.EXACT_PAGE');
});
test('unchanged multiset with different order passes; replaced record with same total fails one contract',async()=>{
 for(const replacement of [false,true]){
  const value=structuredClone(raw),read=value.capture.reads.find(r=>r.contract===contracts[0]&&r.reportId==='6087105'&&r.phase==='verification')!;
  read.pages[0].rows.reverse();if(replacement)read.pages[0].rows[0].values.Price=999;
  const checked=await validateCatalogDiagnostic(value,selectedConfig,request,Date.now());
  if(checked.capture.mode!=='catalog-contracts')assert.fail();
  assert.equal('code'in checked.capture.contracts[contracts[0]],replacement);
 }
});
test('source account/scope mismatch stays a strong SOURCE fault with original diagnostic cause',async()=>{
 const value=structuredClone(raw) as Fixture&{capture:{sourceFingerprint:string}};value.capture.sourceFingerprint='0'.repeat(64);
 await assert.rejects(validateCatalogDiagnostic(value,selectedConfig,request,Date.now()),e=>{
  assert.ok(e instanceof SourceError);assert.equal(e.failure?.scope,'SOURCE');assert.equal(e.failure?.ruleId,'CAPTURE.BOUND_SCOPE');assert.ok(e.cause);return true;
 });
});
