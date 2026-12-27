import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { approvalFor, openModule, requestFor, requireModuleTree, verifyModule } from '../codex-console/module.mjs';
import { link,repo } from '../codex-console/model.mjs';

const options = (issue=123) => ({issue:String(issue),version:'v2',confirmed:true,title:'独立工作树测试',
  proof:link+'/issues/'+issue+'#issuecomment-55',work:'核实模块开发范围'});
const info=(n,base)=>({viewer:{login:'clearisok'},repository:{nameWithOwner:repo,
  defaultBranchRef:{name:'main',target:{oid:base}},issue:{number:n,url:link+'/issues/'+n,state:'OPEN',
    comments:{nodes:[{url:options(n).proof,author:{login:'clearisok'},lastEditedAt:null,
      body:'批准新模块开发 #'+n+' v2\nCodex 转录用户决定\n> 同意 v2 开发\n范围 测试模块\n来源 测试对话 2026-12-27'}]}}}});
function fixture(t) {
  const oldThread=process.env.CODEX_THREAD_ID;
  process.env.CODEX_THREAD_ID='fixture-session';
  t.after(()=>{if (oldThread===undefined) delete process.env.CODEX_THREAD_ID; else process.env.CODEX_THREAD_ID=oldThread;});
  const root=realpathSync(mkdtempSync(join(tmpdir(),'module-guard-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cwd=join(root,'old tree'), home=join(root,'private'), remote=join(root,'remote.git');
  const git=(directory,...args)=>execFileSync('git',args,{cwd:directory,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trimEnd();
  const local=(...args)=>git(cwd,...args);
  mkdirSync(home);
  git(root,'init','--bare','-b','main',remote);
  git(root,'init','-b','main',cwd);
  local('config','user.name','Isolated fixture');
  local('config','user.email','example@example.invalid');
  local('config','commit.gpgsign','false');
  writeFileSync(join(cwd,'source'),'approved base');
  local('add','source');
  local('commit','-m','baseline');
  const base=local('rev-parse','HEAD');
  local('remote','add','origin',remote);
  local('push','-u','origin','main');
  local('switch','-c','feat/other-in-progress');
  writeFileSync(join(cwd,'source'),'staged');
  local('add','source');
  writeFileSync(join(cwd,'source'),'unstaged');
  writeFileSync(join(cwd,'user-file'),'private');
  const common=realpathSync(join(cwd,'.git'));
  const ctx={cwd,home,parent:root,common,originCheck:url=>url===remote,
    authority:async n=>info(n,base),checkNew:async()=>()=>{}};
  const snapshot=()=>[local('branch','--show-current'),local('rev-parse','HEAD'),local('status','--porcelain'),
    local('diff'),local('diff','--cached'),readFileSync(join(cwd,'user-file'),'utf8')];
  return {root,cwd,home,remote,git,local,base,ctx,snapshot};
}

test('approval requires an explicit confirmation, correct open Issue, owner, current unedited decision and plan',()=>{
  const opts=options(),req=requestFor(opts), base='a'.repeat(40);
  for (const bad of [{confirmed:false},{issue:'../42'},{version:'v2 x'},{title:'token X'},{proof:options(33).proof},{proof:opts.proof+'?x=1'}]) {
    assert.throws(()=>requestFor({...opts,...bad}));
  }
  assert.equal(approvalFor(req,info(123,base)),base);
  for (const change of [
    d=>d.viewer.login='other',d=>d.repository.nameWithOwner='other/example',d=>d.repository.issue.state='CLOSED',
    d=>d.repository.issue.number=456,d=>d.repository.defaultBranchRef.name='test',d=>d.repository.defaultBranchRef.target.oid='abc',
    (d,c)=>c.lastEditedAt='edited',(d,c)=>c.author.login='other',(d,c)=>c.url=options(22).proof,
    (d,c)=>c.body='Ready',(d,c)=>c.body=c.body.replace('v2','v1'),(d,c)=>c.body=c.body.replace('> ',''),
    (d,c)=>c.body=c.body.replace('范围','不明'),(d,c)=>c.body=c.body.replace('来源','不明'),
    (d,c)=>d.repository.issue.comments.nodes.push({...c,url:opts.proof+'9',body:'撤回开发批准'}),
  ]) {
    const data=info(123,base);
    change(data,data.repository.issue.comments.nodes[0]);
    assert.throws(()=>approvalFor(req,data));
  }
});

test('no approval, wrong checkout, active Issue or stale main never creates a branch',async t=>{
  const f=fixture(t),before=f.snapshot(),opts=options();
  let reads=0;
  await assert.rejects(openModule(opts,{...f.ctx,authority:n=>{
    const data=info(n,f.base);
    if(++reads>1) data.repository.issue.comments.nodes[0].body='撤回开发';
    return data;
  }}),/decision-format/);
  await assert.rejects(openModule({...opts,confirmed:false},f.ctx),/approval-required/);
  await assert.rejects(openModule(opts,{...f.ctx,originCheck:()=>false}),/module-source/);
  await assert.rejects(openModule(opts,{...f.ctx,authority:()=>info(123,'b'.repeat(40))}),/remote-changed/);
  await assert.rejects(openModule(opts,{...f.ctx,checkNew:()=>{throw Error('active-issue');}}),/active-issue/);
  await assert.rejects(openModule(opts,{...f.ctx,authority:()=>info(124,f.base)}),/module-issue/);
  assert.equal(f.local('branch','--list','feat/module-*'),'');
  assert.deepEqual(f.snapshot(),before);
  assert.equal(readdirSync(f.root).filter(n=>n.includes('Module')).length,0);
});

test('approved module gets its own clean tree from verified main, without touching the calling tree or creating a remote branch',async t=>{
  const f=fixture(t),before=f.snapshot();
  writeFileSync(join(f.ctx.common,'FETCH_HEAD'),'keep this concurrent fetch');
  const a=await openModule(options(),f.ctx);
  assert.equal(a.created,true);assert.equal(a.dirty,false);assert.equal(a.base,f.base);
  assert.equal(a.branch,'feat/module-123');assert.equal(a.head,f.base);
  assert.equal(a.path,join(f.root,'Weaveops-Module-123'));
  assert.equal(readFileSync(join(a.path,'source'),'utf8'),'approved base');
  assert.equal(readFileSync(join(f.ctx.common,'FETCH_HEAD'),'utf8'),'keep this concurrent fetch');
  assert.equal(f.git(f.remote,'branch','--list','feat/*'),'');
  assert.deepEqual(f.snapshot(),before);
  assert.throws(()=>verifyModule(f.ctx,123),/wrong-worktree/);
  assert.equal(verifyModule({...f.ctx,cwd:a.path},123).branch,a.branch);
  assert.throws(()=>requireModuleTree(f.home,123,a,f.ctx.common,'another-session'),/other-conversation|wrong-worktree/);
  f.git(a.path,'switch','--detach');
  assert.throws(()=>verifyModule({...f.ctx,cwd:a.path},123),/wrong-worktree/);
  assert.deepEqual(f.snapshot(),before);
});

test('duplicate requests only report the original checkout and preserve new dirty work',async t=>{
  const f=fixture(t);
  const a=await openModule(options(),f.ctx);
  writeFileSync(join(a.path,'user-change'),'preserve');
  const replay=await openModule(options(),f.ctx);
  assert.equal(replay.created,false);assert.equal(replay.dirty,true);
  assert.equal(readFileSync(join(a.path,'user-change'),'utf8'),'preserve');
  await assert.rejects(openModule({...options(),version:'v3'},f.ctx),/binding-conflict/);
  assert.equal(f.local('for-each-ref','--format=%(refname:short)','refs/heads/feat/module-*'),a.branch);
  assert.throws(()=>requireModuleTree(f.home,456,a,f.ctx.common),/not-registered/);
  assert.equal(requireModuleTree(f.home,400,{branch:'feat/other-in-progress'},f.ctx.common),null);
});

test('two simultaneous approvals for one module have one winner, independent Issues have independent worktrees',async t=>{
  const f=fixture(t);
  const results=await Promise.allSettled([openModule(options(),f.ctx),openModule(options(),f.ctx)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.match(results.find(r=>r.status==='rejected').reason.message,/module-busy/);
  const b=await openModule(options(124),f.ctx);
  const a=results.find(r=>r.status==='fulfilled').value;
  assert.notEqual(a.path,b.path);assert.notEqual(a.branch,b.branch);
  assert.throws(()=>verifyModule({...f.ctx,cwd:a.path},124),/wrong-worktree/);
  assert.throws(()=>verifyModule({...f.ctx,cwd:b.path},123),/wrong-worktree/);
});

test('an occupied path, dangling symlink, local ref or remote ref is never adopted',async t=>{
  const f=fixture(t);
  const path=join(f.root,'Weaveops-Module-123');
  mkdirSync(path);
  writeFileSync(join(path,'important'),'keep');
  await assert.rejects(openModule(options(),f.ctx),/path-occupied/);
  assert.equal(readFileSync(join(path,'important'),'utf8'),'keep');
  symlinkSync(join(f.root,'missing'),join(f.root,'Weaveops-Module-124'));
  await assert.rejects(openModule(options(124),f.ctx),/path-occupied/);
  f.local('branch','feat/module-125');
  await assert.rejects(openModule(options(125),f.ctx),/branch-occupied/);
  f.git(f.remote,'branch','feat/module-126','main');
  await assert.rejects(openModule(options(126),f.ctx),/remote-changed/);
  assert.equal(f.local('worktree','list','--porcelain').split('worktree ').length,2);
});

test('an empty directory or another task arriving during approval recheck cancels startup',async t=>{
  const f=fixture(t), before=f.snapshot(), path=join(f.root,'Weaveops-Module-123');
  let reads=0;
  await assert.rejects(openModule(options(),{...f.ctx,authority:n=>{
    if (++reads===2) mkdirSync(path);
    return info(n,f.base);
  }}),/path-occupied/);
  assert.deepEqual(readdirSync(path),[]);
  await assert.rejects(openModule(options(124),{...f.ctx,checkNew:async()=>()=>{
    throw Error('console:module-existing-events');
  }}),/existing-events/);
  assert.deepEqual(readdirSync(join(f.home,'modules')),[]);
  assert.equal(f.local('branch','--list','feat/module-*'),'');
  assert.deepEqual(f.snapshot(),before);
});

test('never fill a missing workspace by silently creating another one after a partial failure',async t=>{
  const f=fixture(t);
  mkdirSync(join(f.home,'modules'));
  writeFileSync(join(f.home,'modules','123.json'),JSON.stringify({issue:123,branch:'feat/module-123',base:f.base,state:'reserved'}));
  await assert.rejects(openModule(options(),f.ctx),/module-incomplete/);
  assert.equal(f.local('branch','--list','feat/module-*'),'');
});

test('a base advanced on the remote is used even if another task and its tracking ref are behind',async t=>{
  const f=fixture(t);
  const second=join(f.root,'publisher');
  f.git(f.root,'clone',f.remote,second);
  f.git(second,'-c','user.name=Isolated','-c','user.email=synthetic@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','-m','newer base');
  f.git(second,'push','origin','main');
  const next=f.git(second,'rev-parse','HEAD');
  assert.notEqual(next,f.base);
  const a=await openModule(options(),{...f.ctx,authority:n=>info(n,next)});
  assert.equal(a.head,next);
  assert.equal(f.local('rev-parse','HEAD'),f.base);
  assert.equal(f.local('rev-parse','refs/remotes/origin/main'),f.base);
});

test('a registered module cannot be silently opened in another conversation or started anonymously',async t=>{
  const f=fixture(t);
  delete process.env.CODEX_THREAD_ID;
  await assert.rejects(openModule(options(),f.ctx),/conversation-required/);
  process.env.CODEX_THREAD_ID='first';
  const a=await openModule(options(),f.ctx);
  process.env.CODEX_THREAD_ID='second';
  await assert.rejects(openModule(options(),f.ctx),/other-conversation/);
  assert.throws(()=>verifyModule({...f.ctx,cwd:a.path},123),/other-conversation/);
});

// Real CLI, Git and on-disk events. Replace network, preview and repository identity
// adapters only inside the private test directory, never in the user's installation.
test('approved CLI starts once, syncs one card, and refuses development from the launching directory',t=>{
  const f=fixture(t);
  mkdirSync(join(f.root,'Documents'));
  const scripts=join(f.home,'scripts'), dir=join(scripts,'codex-console');
  mkdirSync(dir,{recursive:true}); mkdirSync(join(f.home,'events'));
  const cli=join(scripts,'codex-console.mjs');
  copyFileSync(new URL('../codex-console.mjs',import.meta.url),cli);
  for(const file of ['module','model','discovery','sync','local']) {
    copyFileSync(new URL('../codex-console/'+file+'.mjs',import.meta.url),join(dir,(file==='local'?'real-local':file)+'.mjs'));
  }
  writeFileSync(join(scripts,'git-delivery.mjs'),'export const trustedOrigin = url=>url==='+JSON.stringify(f.remote));
  writeFileSync(join(dir,'local.mjs'),`
    export {currentTree,gitDir,worktrees,previewURL} from './real-local.mjs';
    export const previews = trees => trees, runningVersion = () => null;
  `);
  writeFileSync(join(f.home,'binding.json'),JSON.stringify({common:f.ctx.common,schema:{project:'P',fields:{}}}));
  writeFileSync(join(dir,'github.mjs'),`
    import {writeFileSync,readFileSync} from 'node:fs';
    export const home=${JSON.stringify(f.home)};
    export const moduleAuthority=()=>${'('+JSON.stringify(info(123,f.base))+')'};
    export const readProject=()=>({issues:new Map([[123,{n:123,native:[],id:'I',values:JSON.parse(readFileSync(home+'/item.json'))}]])});
    export const pullRequests=()=>[];
    export function update(project,item,diff) {writeFileSync(home+'/item.json',JSON.stringify({...item.values,...diff}));}
    export function fail(){throw Error('unexpected operation');}
    export {fail as proofFor,fail as updateRuntime,fail as updateIndex,fail as pinnedIndex};
  `);
  const call=(cwd,...args)=>spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',
    env:{PATH:process.env.PATH,HOME:f.root,CODEX_THREAD_ID:'fixture-session'}});
  const open=['module','open','--issue','123','--proof',options().proof,'--plan','v2','--title','任务验证','--work','核查流程'];
  const item=join(f.home,'item.json');
  writeFileSync(item,JSON.stringify({Worktree:'running'}));
  assert.match(call(f.cwd,...open).stderr,/approval-required/);
  assert.match(call(f.cwd,...open,'--confirmed').stderr,/existing-task/);
  writeFileSync(item,'{}');
  const result=call(f.cwd,...open,'--confirmed');
  assert.equal(result.status,0,result.stderr);
  const path=JSON.parse(result.stdout.split('\n')[0]).path;
  assert.equal(call(path,'module','verify','--issue','123').status,0);
  assert.match(call(f.cwd,'module','verify','--issue','123').stderr,/wrong-worktree/);
  assert.match(call(f.cwd,'event','develop','--issue','123','--work','核查流程').stderr,/wrong-worktree/);
  assert.equal(JSON.parse(call(f.cwd,...open,'--confirmed').stdout).created,false);
  assert.equal(readdirSync(join(f.home,'events')).length,2);
  const data=JSON.parse(readFileSync(item));
  assert.equal(data.Worktree,'Weaveops-Module-123');
  assert.equal(data['Git 分支'],'feat/module-123');
  assert.match(data['开发状态'],/^开发中/);
  assert.equal(data['用户验收'],'未知');
  assert.equal(data['Next 部署'],'未知');
});
