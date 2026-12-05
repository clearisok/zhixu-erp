import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import type {CollectorConfig} from '../ainuoke-source/collector.js';

export const selectedConfig:CollectorConfig={sourceKey:'synthetic-selected-once',baseUrl:'https://example.invalid',
  username:'synthetic',password:'synthetic-secret-value',operatorUsername:'synthetic.selected-once'};
export const selectedContracts=['SYN-SALES-1','SYN-SALES-2'];

/** Exercises the real SDK, common collector and worker stdout with a synthetic
 * in-memory HTTP transport. No host connections, credential files or DB access.
 */
export function selectedWorkerFixture(mode:'selected-bindings'|'selected-materials'|'bound-materials'|'catalog-discovery'|'catalog-contracts',mutation='',contracts=selectedContracts,total=Math.max(3,contracts.length),materialReport?:'6087051',recapturePages?:number[]) : unknown {
  const script=`
import sys
from unittest.mock import patch
sys.path.insert(0, 'tests')
from selected_source_fixture import FakeSelectedTransport, mutate_rows
from ainuoke_bridge.server_source import main
def change(report, page, payload):
    ${mutation||'pass'}
with patch('ainuoke_bridge.selected_source_once.ProtectedTransport', return_value=FakeSelectedTransport(change, total=${total})):
    ${recapturePages?'import json\n    from ainuoke_bridge.request_diagnostics import run_diagnostic\n    sys.stdout.write(json.dumps(run_diagnostic(json.load(sys.stdin)),ensure_ascii=False))':'sys.exit(main())'}
`;
  const {sourceKey:ignoredSource,operatorUsername:ignoredActor,...input}=selectedConfig;
  void ignoredSource;void ignoredActor;
  const child=spawnSync(process.platform==='win32'?'python':'python3',['-c',script],{
    cwd:resolve('tools/ainuoke-bridge'),windowsHide:true,encoding:'utf8',timeout:10000,maxBuffer:32*1024*1024,
    input:JSON.stringify({...input,mode,contracts,...(materialReport&&mode==='catalog-contracts'?{materialReport}:{}),...(recapturePages?{recapturePages}:{})}),
    env:{...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1'}});
  assert.ok(child.status===0||child.status===1,child.error?.message??child.stderr);
  return JSON.parse(child.stdout);
}

/** Modern protocol fixture: real SDK/reader, synthetic HTTP only. */
export function reliableWorkerFixture(mode:'catalog-discovery'|'catalog-contracts',mutation='',contracts=selectedContracts,total=Math.max(3,contracts.length),materialReport?:'6087051'):unknown {
 const script=`
import sys,json
sys.path.insert(0,'tests')
from selected_source_fixture import FakeSelectedTransport, mutate_rows
from ainuoke_bridge.reliable_capture import collect_reliable
def change(report,page,payload):
    ${mutation||'pass'}
events=[]
capture=collect_reliable(json.load(sys.stdin),transport=FakeSelectedTransport(change,total=${total}),diagnostics=events)
sys.stdout.write(json.dumps({'schemaVersion':'ainuoke-request-diagnostics.v1','capture':capture,'requests':events},ensure_ascii=False))
`;
 const {sourceKey:ignoredSource,operatorUsername:ignoredActor,...config}=selectedConfig;void ignoredSource;void ignoredActor;
 const child=spawnSync(process.platform==='win32'?'python':'python3',['-c',script],{cwd:resolve('tools/ainuoke-bridge'),windowsHide:true,encoding:'utf8',timeout:15000,maxBuffer:32*1024*1024,
  input:JSON.stringify({...config,mode,contracts,...(materialReport?{materialReport}:{})}),env:{...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(child.status,0,child.error?.message??child.stderr);return JSON.parse(child.stdout);
}
