import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {activeFor,changes,columns,fold} from '../codex-console/model.mjs';
import {alias,checklist,classify,enrich,identity,indexKeys,metadata} from '../codex-console/discovery.mjs';
import {indexBatch,pinnedIndex} from '../codex-console/github.mjs';
import {plan,eventData} from '../codex-console/sync.mjs';

const now=1800000000000, key=identity(randomUUID());
const tree={id:'abcd',path:'/users/test/.codex/worktrees/abcd/Weaveops',branch:'feat/tasks',sha:'a'.repeat(40),committed:now-1000,refs:[],previews:[]};
const session={key,turnKey:'turn-a',tree:tree.id,name:'优化订单页面',branch:tree.branch,created:now-100000,turn:now-50000,at:now-2000,open:true};
const config={project:'P',item:'I',draft:'D',since:now-30000,known:{}};
const project={issues:new Map([11,22,33].map(n=>[n,{n,native:[],values:{},created:n===33?now-50:now-86400000}]))};
const base={sessions:[session],config,project,prs:[],log:[],trees:[tree],now};
const read=opts=>classify({...base,...opts});
const planned=(result,opts={})=>plan({...base,discovery:result,history:{},streams:new Map(),...opts});

test('metadata in a read-only fixture finds existing and new conversations, never text, other projects or attached copies',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'codex-metadata-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const state=join(dir,'state_5.sqlite'),hist=join(dir,'thread_history_1.sqlite');
  const db=new DatabaseSync(state), h=new DatabaseSync(hist);
  t.after(()=>{db.close(); h.close();});
  db.exec(`CREATE TABLE threads(id,cwd,name,git_branch,created_at,archived,source,thread_source,agent_role,attached_thread_parent_id,first_user_message)`);
  h.exec('CREATE TABLE thread_turns(thread_id,turn_id,rollout_ordinal,status,started_at,completed_at);CREATE TABLE thread_items(thread_id,turn_id,rollout_ordinal,created_at_ms,item_type,item_json)');
  const insert=(cwd,archived=0,source='vscode',parent=null)=>{
    const id=randomUUID();
    db.prepare("INSERT INTO threads VALUES(?,?,?,?,?,?,?,'user',NULL,?,'must-never-appear')").run(id,cwd,session.name,tree.branch,(now-100000)/1000,archived,source,parent);
    h.prepare("INSERT INTO thread_turns VALUES(?,'turn',1,'inProgress',?,NULL)").run(id,session.turn/1000);
    h.prepare("INSERT INTO thread_items VALUES(?,'turn',1,?,'fileChange','must-never-appear')").run(id,session.at);
    return id;
  };
  const id=insert(tree.path);
  insert(tree.path+'-other'); insert(tree.path,1); insert(tree.path,0,'subagent'); insert(tree.path,0,'vscode',id);
  const before=readFileSync(state), beforeHistory=readFileSync(hist);
  const a=await metadata([tree],dir);
  assert.equal(a.length,1);
  assert.equal(a[0].key,identity(id));
  assert.equal(a[0].open,true);
  assert.ok(!JSON.stringify(a).includes('must-never-appear'));
  assert.deepEqual(readFileSync(state),before); assert.deepEqual(readFileSync(hist),beforeHistory);
  insert(tree.path+'/docs',0,'cli');
  const b=await metadata([tree],dir);
  assert.equal(b.length,2);
  assert.equal(read({sessions:b}).pending.length,2);
  assert.equal(new Set(read({sessions:b}).pending.map(p=>p.name)).size,2);
  h.prepare("UPDATE thread_turns SET status='completed' WHERE thread_id=?").run(id);
  assert.equal((await metadata([tree],dir)).find(s=>s.key===identity(id)).open,false);
  await assert.rejects(metadata([tree],join(dir,'not-present')));
});

test('unmatched goes to one private index, no automatic business rows, new real Issue appears with honest unknowns',()=>{
  const d=read({});
  assert.equal(d.pending.length,1);
  assert.match(d.index['Codex 对话'],/优化订单页面/);
  const p=planned(d);
  assert.deepEqual(p.missing,[11,22]);
  assert.deepEqual(p.rows.map(x=>x.item.n),[33]);
  assert.equal(p.rows[0].row['开发状态'],'未知');
  assert.deepEqual(changes({values:{...d.index,进度更新:'old'}},d.index,now),{});
});

test('fresh exact HEAD, native/Refs evidence and event identities bind without user prompts',()=>{
  const prs=[{n:44,issues:[11,22],branch:tree.branch,sha:tree.sha,state:'OPEN'}];
  for(const opts of [{prs},{trees:[{...tree,refs:[11,22]}]},
    {log:[11,22].map(issue=>({thread:key,issue,branch:tree.branch,at:now-10}))}]) {
    const result=read(opts);
    assert.deepEqual(result.records[0].current,[11,22]);
    assert.equal(result.pending.length,0);
    const rows=planned(result,opts).rows;
    assert.equal(rows.length,3);
    const r=rows[0].row;
    assert.equal(r['Codex 对话'],session.name);
    assert.match(r['当前工作'],/对话活动于/);
    for(const k of ['开发状态','用户验收','Next 部署']) assert.equal(r[k],'未知');
    assert.ok(!checklist(result,'now').includes(key));
  }
});

test('a shared tree, stale or different SHA, detached checkout, main and number in a branch cannot assign a chat',()=>{
  const prs=[{issues:[11],n:44,branch:tree.branch,sha:tree.sha,state:'OPEN'}];
  for(const t of [{...tree,sha:'b'.repeat(40)},{...tree,committed:session.created-1},{...tree,branch:null},{...tree,branch:'main'},{...tree,branch:'feat/11-task'}]) {
    assert.equal(read({prs,trees:[t]}).pending.length,1);
  }
  assert.equal(read({prs,sessions:[session,{...session,key:identity(randomUUID())}]}).pending.length,2);
  assert.equal(read({prs,trees:[{...tree,path:'/users/elsewhere/Weaveops'}]}).pending.length,1);
});

test('activity expires and does not renew development or override explicit work, decisions or earlier review',()=>{
  const t={...tree,refs:[11]};
  const d=read({trees:[t]});
  for(const s of [{...session,open:false},{...session,at:now+1},{...session,at:now-activeFor,turn:now-activeFor-1}]) {
    const r=read({sessions:[s],trees:[t]});
    assert.ok(!r.records[0].active);
  }
  const work=eventData({action:'develop',issue:11,work:'处理订单'},t,now-5);
  const streams=fold([work]);
  const row=planned(d,{streams}).rows[0].row;
  assert.equal(row['当前工作'],'处理订单');
  assert.match(row['开发状态'],/^开发中/);
  const stale=planned(d,{streams,now:now+activeFor}).rows[0].row;
  assert.equal(stale['开发状态'],'进度过期');
  const done=planned(d,{streams:fold([work,{...work,action:'complete',work:undefined,at:now}])}).rows[0].row;
  assert.equal(done['开发状态'],'开发完成');
});

test('a resumed conversation keeps the historical link but waits for its new assignment',()=>{
  const first=read({trees:[{...tree,refs:[11]}]});
  const cached=read({cache:first.cache});
  assert.equal(cached.pending.length,0);
  const next=read({cache:first.cache,sessions:[{...session,turn:now-3000}]});
  assert.equal(next.pending.length,1);
  assert.deepEqual(next.pending[0].current,[]);
  assert.equal(next.linked.get(11)[0].at,null);
});

test('unreviewed names, private paths and credentials are not published, oversize pending list remains bounded',()=>{
  for(const name of ['token abc','客户王某费用','ghp_123','foo@example.com','/Users/me','客户 API secret','https://example.com','由此得到密码','',null]) {
    assert.equal(alias(key,name),'对话 '+key.slice(0,8));
  }
  const result=read({sessions:Array.from({length:180},()=>({...session,key:identity(randomUUID())}))});
  for(const text of Object.values(result.index)) assert.ok(text.length<=1024);
  assert.equal(result.pending.length,180);
  assert.match(result.index['Codex 对话'],/共 180 项/);
  const r={'Codex 对话':'未知'};
  enrich(r,null,true,{'Codex 对话':'处理订单'});
  assert.equal(r['Codex 对话'],'处理订单');
});

test('draft updates require both pinned identities and allow only the index columns',()=>{
  const fields=Object.fromEntries(columns.map((name,i)=>[name,{name,id:'F'+i,dataType:'TEXT'}]));
  const schema={project:'P',fields:Object.fromEntries(columns.map(k=>[k,fields[k].id]))};
  const index={id:'I',draft:'D',values:{}};
  const p={fields,schema,indexes:[index]};
  const diff=changes(index,read({}).index,now);
  const batch=indexBatch(p,config,diff);
  assert.equal(Object.keys(batch.variables).length,indexKeys.length);
  assert.equal(batch.variables.i0.itemId,'I');
  for(const override of [{item:'fake'},{project:'fake'},{draft:'fake'}]) assert.throws(()=>indexBatch(p,{...config,...override},diff));
  for(const k of ['Status','用户验收','Next 部署']) assert.throws(()=>indexBatch(p,config,{[k]:'test'}));
  assert.ok(!pinnedIndex({...p,indexes:[index,index]},config));
  assert.ok(!pinnedIndex({...p,indexes:[]},config));
});

test('archiving preserves established links, later PR references add to the same turn',()=>{
  const d=read({trees:[{...tree,refs:[11]}]});
  const updated=read({trees:[{...tree,refs:[22]}],cache:d.cache});
  assert.deepEqual(updated.records[0].current,[11,22]);
  const archived=read({sessions:[],cache:updated.cache});
  assert.equal(archived.pending.length,0);
  assert.equal(archived.linked.get(11)[0].name,session.name);
  assert.equal(archived.linked.get(22)[0].at,null);
});

test('pending shared checkouts never disclose a branch, HEAD or preview as a particular conversation',()=>{
  const checked={...tree,previews:['http://127.0.0.1:8000/']};
  const a=read({trees:[checked]});
  assert.match(a.index['本机预览'],/127.0.0.1/);
  const b=read({trees:[checked],sessions:[session,{...session,key:identity(randomUUID())}]});
  for (const name of ['Git 分支','Git SHA','本机预览']) assert.equal(b.index[name],'未知');
});

test('a commit made before or after a turn cannot give an idle conversation a new assignment',()=>{
  const closed={...session,open:false,end:now-5000};
  const refs=[11];
  const result=committed=>read({sessions:[closed],trees:[{...tree,refs,committed}]});
  assert.equal(result(now-4000).linked.size,0);
  assert.equal(read({sessions:[{...session,at:now-activeFor}],trees:[{...tree,refs}]}).linked.size,0);
  assert.equal(result(closed.turn-1000).linked.size,0);
  const within=result(now-6000);
  assert.deepEqual(within.records[0].current,[11]);
  const later=read({cache:within.cache,sessions:[{...session,turnKey:'turn-b'}]});
  assert.equal(later.pending.length,1);
  assert.deepEqual(later.records[0].current,[]);
  assert.deepEqual(later.records[0].issues,[11]);
});

test('the local checklist can resolve a safe unfamiliar name without publishing it in the index',()=>{
  const name='整理现有流程';
  const result=read({sessions:[{...session,name}]});
  assert.ok(!JSON.stringify(result.index).includes(name));
  assert.ok(checklist(result,'test').includes(name));
  const denied=read({sessions:[{...session,name:'token secret'}]});
  assert.ok(!checklist(denied,'test').includes('token secret'));
});
