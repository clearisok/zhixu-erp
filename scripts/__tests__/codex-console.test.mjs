import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeFor, branchName, changes, columns, compactPR, deploymentText, fold, label, projectRow, references, related, repo, viewName } from '../codex-console/model.mjs';
import { pages, payload, runtimeBatch, verifyProject } from '../codex-console/github.mjs';
import { previewURL, runtime, treeID } from '../codex-console/local.mjs';
import { errorCode, eventData, plan } from '../codex-console/sync.mjs';

const sha = 'a'.repeat(40), now = 1_800_000_000_000;
const tree = {id:'abcd', sha, branch:'feat/one',previews:[]};
const item = {n:11, native:[], values:{}};
const pr = {n:12, sha, issues:[11,15], state:'MERGED', ci:'SUCCESS', branch:tree.branch};
const row = data => projectRow({item,prs:[pr],trees:[tree],running:sha.slice(0,8),now,...data});
const event = (action,options={},t=tree,at=now) => eventData({action, issue:'11',...options},t,at);
const streams = (...log) => [...fold(log).get(11).values()];
const start = event('start',{title:'开发控制台'});
const dev = event('develop',{work:'核对预览'});
const proof = 'https://github.com/' + repo + '/issues/11#issuecomment-123';

// Run the real lock, event reader and atomic saves with no access to the user's
// event directory, GitHub or the Next site.
async function isolatedSync(t) {
  const dir = mkdtempSync(join(tmpdir(), 'console-sync-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  for (const name of ['sync.mjs','model.mjs','discovery.mjs','module.mjs']) {
    copyFileSync(new URL('../codex-console/' + name, import.meta.url), join(dir,name));
  }
  writeFileSync(join(dir,'github.mjs'), `
    export const home = ${JSON.stringify(dir)};
    export const api = { reads:0 };
    export function readProject() {
      api.reads++;
      api.onRead?.();
      return {issues:new Map()};
    }
    export const pullRequests = () => [];
    export function update() { throw new Error('unexpected write'); }
    export { update as updateRuntime, update as proofFor, update as updateIndex, update as pinnedIndex };
  `);
  writeFileSync(join(dir,'local.mjs'), `
    export const worktrees = () => [], currentTree = () => ({branch:'feat/one'});
    export const previews = trees => trees, runningVersion = () => null;
    export const gitDir = () => '', previewURL = url => url;
  `);
  mkdirSync(join(dir,'events'));
  const save = (name,value) => writeFileSync(join(dir,name),JSON.stringify(value));
  save('binding.json',{schema:{project:'P',fields:{}}});
  const {api} = await import(pathToFileURL(join(dir,'github.mjs')));
  const {sync,record} = await import(pathToFileURL(join(dir,'sync.mjs')));
  return {sync,record,api,save,remove:name => rmSync(join(dir,name)),
    status:() => JSON.parse(readFileSync(join(dir,'status.json'),'utf8'))};
}

test('missing events block repeated sync attempts until restored', async t => {
  const f = await isolatedSync(t);
  f.save('events/1.json',start);
  f.save('events/2.json',dev);
  assert.equal((await f.sync(true)).events,2);
  f.remove('events/2.json');
  for (const apply of [true,true,false]) {
    await assert.rejects(f.sync(apply), /console:missing-events/);
  }
  assert.equal(f.api.reads,1);
  assert.equal(f.status().events,2);
  assert.equal(f.status().error,'console:missing-events');
  await assert.rejects(f.record({action:'complete',issue:'11'}), /console:missing-events/);
  f.save('events/2.json',dev);
  assert.equal((await f.sync(true)).events,2);
  assert.equal(f.status().error,undefined);
  assert.equal(f.api.reads,2);
});

test('an error on the catch-up pass retains the first successful count and backoff', async t => {
  const f = await isolatedSync(t);
  f.save('events/1.json',start);
  f.api.onRead = () => {
    if (f.api.reads === 1) f.save('events/2.json',dev);
    else throw new Error('console:rate-limit');
  };
  await assert.rejects(f.sync(true), /console:rate-limit/);
  const saved = f.status();
  assert.equal(saved.events,1);
  assert.ok(saved.retryAfter > Date.now());
  assert.equal((await f.sync(true)).backoff,true);
  assert.deepEqual(f.status(),saved);
  assert.equal(f.api.reads,2);
});

test('a bad count cannot be overwritten by error handling or a dry run', async t => {
  const f = await isolatedSync(t);
  const invalid = {events:-1};
  f.save('status.json',invalid);
  for (const apply of [true,false]) {
    await assert.rejects(f.sync(apply), /console:invalid-event-count/);
    assert.deepEqual(f.status(),invalid);
  }
  assert.equal(f.api.reads,0);
  f.save('status.json',{events:0});
  f.save('events/1.json',start);
  assert.equal((await f.sync(false)).events,1);
  assert.deepEqual(f.status(),{events:0});
});

test('only explicit links, with Chinese separators, multiple refs and protected examples', () => {
  assert.deepEqual(references('Refs #11，Refs #13 · 关联需求 #15, #14；Refs clearisok/zhixu-erp#11'),[11,13,15,14]);
  assert.deepEqual(references('other/repo#11 #12 feat/11\n> Refs #13\nRefs other/repo#15\n<!-- Refs #23 -->'),[]);
  assert.deepEqual(references('\x60Refs #22\x60\n~~~md\nRefs #31\n~~~\nRefs #25'),[25]);
});

test('joins many PRs to many issues and deduplicates native and explicit evidence', () => {
  const prs = [pr,{...pr,n:14,issues:[11]},{...pr,n:17,issues:[]}];
  assert.deepEqual(related({...item,native:[12,17]},prs,[12]).map(p=>p.n),[17,14,12]);
  assert.deepEqual(related({...item,n:15},prs),[pr]);
  assert.equal(row({prs})['PR 合并'],'#14 已合并 · #12 已合并');
  assert.match(row({prs})['关联 PR'], /pull\/14 .*pull\/12/);
});

test('CI only follows the exact head and an actual rollup with contexts', () => {
  const input = { number:12, headRefName:tree.branch, headRefOid:sha, headRepository:{nameWithOwner:'fork/repo'},
    commits:{nodes:[{commit:{oid:sha,statusCheckRollup:{state:'FAILURE',contexts:{totalCount:3}}}}]},
    closingIssuesReferences:{nodes:[{number:1,repository:{nameWithOwner:'fork/repo'}},{number:11,repository:{nameWithOwner:repo}}]} };
  assert.deepEqual(compactPR(input).issues,[11]);
  assert.equal(compactPR(input).ci,'FAILURE');
  assert.equal(compactPR(input).branch,null);
  assert.equal(compactPR({...input,headRefOid:'b'.repeat(40)}).ci,null);
  input.commits.nodes[0].commit.statusCheckRollup.contexts.totalCount=0;
  assert.equal(compactPR(input).ci,null);
});

test('no inference across development, acceptance, merge, CI, site version and deployment', () => {
  const r = row({});
  for (const field of ['开发状态','用户验收','Next 部署','当前工作']) assert.equal(r[field],'未知');
  assert.equal(r['PR 合并'],'#12 已合并');
  assert.equal(r['Next 运行版本'],'全站 aaaaaaaa');
  const done = row({prs:[],streams:streams(start,event('complete'))});
  assert.equal(done['开发状态'],'开发完成');
  for (const field of ['PR 合并','CI 结果','用户验收','Next 部署']) assert.equal(done[field],'未知');
  const accepted = row({prs:[],streams:streams(event('accept',{version:sha,proof,confirmed:true}))});
  assert.match(accepted['用户验收'],/^通过/);
  assert.equal(accepted['开发状态'],'未知');
  assert.equal(accepted['Next 部署'],'未知');
});

test('per-PR conflict and CI preserve mixed, unknown and closed answers', () => {
  const r = row({prs:[pr,{...pr,n:19,state:'OPEN',mergeable:'CONFLICTING',ci:'FAILURE'},
    {...pr,n:18,state:'OPEN',mergeable:'UNKNOWN',ci:null},{...pr,n:20,state:'CLOSED'}]});
  assert.equal(r['合并冲突'],'#20 不适用 · #19 有 · #18 未知 · #12 不适用');
  assert.match(r['CI 结果'], /#19 失败 · #18 未知/);
  assert.match(r['PR 合并'], /#20 关闭未合并/);
});

test('expired, future and missing worktrees never advertise live development or stale work', () => {
  const s = streams(start,dev);
  assert.match(row({streams:s})['开发状态'],/^开发中.*有效至/);
  for (const data of [{now:now+activeFor},{now:now-1},{trees:[]}]) {
    const r = row({streams:s,...data});
    assert.equal(r['开发状态'],'进度过期');
    assert.equal(r['当前工作'],'未知');
  }
  const renewed = streams(dev,event('heartbeat',{work:'验证回读'},tree,now+activeFor-1));
  assert.equal(row({streams:renewed,now:now+activeFor})['当前工作'],'验证回读');
  assert.throws(()=>streams(event('complete'),event('heartbeat')));
});

test('independent workstreams remain on one card, duplicate work and previews collapse', () => {
  const second = {...tree,branch:'feat/two', id:'eeee'};
  const s = streams(start,dev,dev,event('block',{reason:'等待访问权限'},second));
  assert.equal(s.length,2);
  const r = row({streams:s,trees:[tree,second]});
  assert.match(r['开发状态'],/开发中.+阻塞/);
  assert.equal(r['阻塞原因'],'feat/two 等待访问权限');
  assert.equal(r['当前工作'],'feat/one 核对预览');
  assert.equal(r.Worktree,'abcd · eeee');
});

test('closed PRs do not associate a new checkout reusing an old branch', () => {
  const other = {...tree,sha:'b'.repeat(40),previews:['http://127.0.0.1:8888/']};
  assert.equal(row({trees:[other]})['本机预览'],'未知');
  assert.equal(row({trees:[{...other,refs:[11]}]}).Worktree,'abcd');
  assert.equal(row({trees:[{...other,branch:null,refs:[11]}]}).Worktree,'未知');
  assert.equal(row({trees:[{...other,branch:'feat/11-topic'}]}).Worktree,'未知');
});

test('review progress needs its own event and user decision needs explicit proof', () => {
  const parallel = streams(event('review'),event('accept',{proof,version:sha,confirmed:true},{...tree,branch:'feat/two'}));
  assert.match(row({streams:parallel})['用户验收'],/feat\/one 待验收 · feat\/two 通过/);
  assert.equal(row({streams:streams(start,event('review'))})['用户验收'],'待验收');
  assert.throws(()=>event('accept',{proof,version:sha}));
  assert.throws(()=>event('accept',{confirmed:true,version:sha}));
  assert.throws(()=>event('deploy-success',{proof,version:'aaaaaaa'}));
  assert.equal(row({history:{review:{accepted:true,at:now}}})['用户验收'],'未知');
});

test('release and runtime are distinct, failures and expired starts remain independent', () => {
  const d = {at:now,proof,version:sha,action:'deploy-success'};
  assert.equal(deploymentText(d,'aaaaaaaa',now),'已部署 aaaaaaaa');
  assert.match(deploymentText(d,'bbbbbbbb',now),/^历史已部署/);
  assert.match(deploymentText(d,null,now),/^历史已部署/);
  assert.match(deploymentText({...d,action:'deploy-failed'},'aaaaaaaa',now),/^部署失败/);
  assert.match(deploymentText({...d,action:'deploy-start'},'aaaaaaaa',now+3600_000),/^结果未知/);
  assert.equal(deploymentText({...d,proof:null},'aaaaaaaa',now),'未知');
});

test('only accept expected Next build metadata, never invent a full SHA', () => {
  const b = {buildId:'weaveops-next-junto-v5',gitCommit:'abcd1234',environment:'production',buildTime:'2026-12-26T12:00:00Z',
    identityMode:'session',quoteAuthority:'server',quoteWriterMode:'writable',masterSettingsAuthority:'server',orderRead:'snapshot'};
  assert.equal(runtime(b),'abcd1234');
  for (const key of Object.keys(b)) assert.equal(runtime({...b,[key]:null}),null);
});

test('only sanitized labels, branch names, worktree IDs and loopback previews', () => {
  for (const v of ['token X','密码','ghp_abc','foo=bar','/Users/name','Cookie abc','secret','0123456789012345','\\n','https://other/']) assert.throws(()=>label(v));
  assert.equal(branchName('feat/ghp_abc'),null);
  assert.equal(treeID('/Users/test/.codex/worktrees/1234/Weaveops'),'1234');
  assert.match(treeID('/private/tmp/secret/xxx'),/^wt-[0-9a-f]{10}$/);
  assert.equal(previewURL('http://localhost:3217/home'),'http://127.0.0.1:3217/home');
  for (const v of ['http://localhost:9876/?session=abc','http://localhost:9876/#a','http://me@127.0.0.1:9876/',
    'http://localhost:444/','http://localhost:65536','http://localhost:3217//evil','https://example.com:6000/']) assert.throws(()=>previewURL(v));
  assert.equal(errorCode(new Error('unfiltered stderr')),'console:local-error');
});

test('existing Issue only, no duplicate records, steady state is zero writes', () => {
  const project = {issues:new Map([[11,item],[27,{...item,n:27}]])};
  const input = {project,prs:[pr],streams:fold([start,dev,{...start,issue:91}]),history:{},trees:[tree],now};
  const first = plan(input);
  assert.equal(first.rows.length,1);
  assert.deepEqual(first.missing,[27]);
  assert.deepEqual(first.unmatched,[91]);
  assert.deepEqual(Object.keys(first.rows[0].diff).sort(),[...columns].sort());
  const existing = {...item,values:first.rows[0].diff};
  assert.deepEqual(changes(existing,first.rows[0].row,now+60000),{});
  assert.deepEqual(Object.keys(changes(existing,{'CI 结果':'#12 失败'},now)),['CI 结果','进度更新']);
  assert.throws(()=>changes(item,{Status:'Done'},now));
});

const conn = nodes => ({nodes,totalCount:nodes.length,pageInfo:{hasNextPage:false}});
test('reject private-project drift, replaced fields, changed limits and business writes', () => {
  const p = {id:'project',title:'WeaveOps 产品需求与开发管理',viewerCanUpdate:true,public:false,closed:false,
    views:conn([{id:'view',name:viewName,number:7,layout:'TABLE_LAYOUT'}]),
    fields:conn(columns.map((name,i)=>({name,id:'field'+i,databaseId:100+i,dataType:'TEXT'})))};
  const {schema,fields} = verifyProject(p);
  assert.throws(()=>verifyProject({...p,public:true},schema));
  assert.throws(()=>verifyProject({...p,viewerCanUpdate:false},schema));
  assert.throws(()=>verifyProject({...p,id:'other'},schema));
  assert.throws(()=>verifyProject({...p,views:conn([...p.views.nodes,...p.views.nodes])},schema));
  assert.throws(()=>payload(fields,{Status:'Done'}));
  assert.deepEqual(payload(fields,{'开发状态':'开发完成'}),[{id:100,value:'开发完成'}]);
  p.fields.nodes[0].id = 'new-id';
  assert.throws(()=>verifyProject(p,schema));
});

test('paginate and reject incomplete or unstable API reads', async () => {
  const first = {nodes:[{id:'a'}],totalCount:2,pageInfo:{hasNextPage:true,endCursor:'go'}};
  const last = {nodes:[{id:'b'}],totalCount:2,pageInfo:{hasNextPage:false}};
  const key = n=>n.id;
  assert.deepEqual(await pages(c=>c?last:first,key),[{id:'a'},{id:'b'}]);
  await assert.rejects(pages(()=>first,key));
  await assert.rejects(pages(()=>last,key));
  await assert.rejects(pages(c=>c?{...last,totalCount:3}:first,key));
});

test('site-only updates cannot modify another column, item or progress time', () => {
  const name = 'Next 运行版本';
  const project = {schema:{project:'P',fields:{[name]:'F'}}, fields:{[name]:{id:'F',name,dataType:'TEXT'}},
    issues:new Map([[11,{...item,id:'I'}]])};
  const target = project.issues.get(11);
  const diff = changes({...target,values:{'进度更新':'old'}},{[name]:'全站 aaaaaaaa'},now);
  const entries = [{item:target,diff}];
  const result = runtimeBatch(project,entries);
  assert.deepEqual(result.variables.i0,{projectId:'P',itemId:'I',fieldId:'F',value:{text:'全站 aaaaaaaa'}});
  assert.throws(()=>runtimeBatch(project,[{item:target,diff:{...diff,Status:'Done'}}]));
  assert.throws(()=>runtimeBatch(project,[{item:{...target,id:'other'},diff}]));
  assert.throws(()=>runtimeBatch(project,[{item:target,diff:{[name]:'private material'}}]));
  assert.throws(()=>runtimeBatch(project,Array(11).fill(entries[0])));
});
