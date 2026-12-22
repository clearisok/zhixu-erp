import test from 'node:test';
import assert from 'node:assert/strict';
import {captureFailure,redactFailureValue} from './capture-failure.js';
import {SourceError} from './contract.js';

test('unknown errors retain their chain and requested scope without global pause',()=>{
 const error=new TypeError('invalid report row',{cause:new RangeError('row index outside page')});
 const result=captureFailure(error,{scope:'CONTRACT',ruleId:'REPORT.ROWS',reportId:'6087051',page:2,pageSize:500,actual:49,expected:500});
 assert.equal(result.originalType,'TypeError');assert.equal(result.exceptionChain[1].type,'RangeError');
 assert.equal(result.scope,'CONTRACT');assert.equal(result.ruleId,'REPORT.ROWS');assert.equal(result.actual,49);
 assert.equal(result.pageSize,500);
});
test('identity/auth scope cannot be downgraded and sensitive values do not enter errors',()=>{
 const secret='private-a/&"雪';
 const error=new SourceError('source_account_mismatch');
 const result=captureFailure(error,{scope:'CONTRACT',ruleId:'SOURCE.ACCOUNT',retryable:true});
 assert.equal(result.scope,'SOURCE');assert.equal(result.retryable,false);
 const raw={password:secret,headers:{Authorization:'Bearer hidden'},business:{id:'100',reason:secret+' '+encodeURIComponent(secret)+' '+Buffer.from(secret).toString('base64')}};
 const safe=JSON.stringify(redactFailureValue(raw,[secret]));
 for(const form of [secret,encodeURIComponent(secret),Buffer.from(secret).toString('base64'),'hidden','Authorization'])assert.equal(safe.includes(form),false);
 assert.match(safe,/100/);
});
