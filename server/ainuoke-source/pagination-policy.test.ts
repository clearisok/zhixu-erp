import test from 'node:test';
import assert from 'node:assert/strict';
import {AINUOKE_PAGE_SIZE,LEGACY_AINUOKE_PAGE_SIZE,reportPageCount,reportPageRows,samePaginationGeneration} from '../../features/ainuoke-api/model/ainuoke-pagination.js';

test('versioned page arithmetic preserves exact rows and empty/out-of-range pages',()=>{
 for(const total of [0,50,51,499,500,501,1000,1001])for(const size of [LEGACY_AINUOKE_PAGE_SIZE,AINUOKE_PAGE_SIZE]){
  const count=reportPageCount(total,size);
  assert.equal(Array.from({length:count},(_,i)=>reportPageRows(total,i+1,size)).reduce((a,b)=>a+b,0),total);
  assert.equal(reportPageRows(total,count+1,size),0);
 }
 assert.equal(samePaginationGeneration(50,500),false);
 assert.throws(()=>reportPageCount(3,100));
 assert.throws(()=>reportPageCount(-1));
});
