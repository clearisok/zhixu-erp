// New, explicitly approved modules only. No discovery loop calls this entry point.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { homedir } from 'node:os';
import { check, hash, isSha, label, link, number, repo } from './model.mjs';

const branchFor = n => 'feat/module-' + n;
const directoryFor = (parent,n) => join(parent,'Weaveops-Module-'+n);
const receiptFor = (home,n) => join(home,'modules',n+'.json');
const exists = path => !!lstatSync(path,{throwIfNoEntry:false});
const threadKey = () => process.env.CODEX_THREAD_ID ? hash('module:'+process.env.CODEX_THREAD_ID) : null;

function git(cwd,...args) {
  try {
    return execFileSync('git',args,{cwd,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024,
      stdio:['ignore','pipe','pipe'],env:{HOME:homedir(),PATH:process.env.PATH,
        GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0'}}).trimEnd();
  } catch { throw new Error('console:module-git-'+args[0]); }
}

export function requestFor(opts) {
  const {issue,proof,version,title,work,confirmed}=opts;
  check(number(issue) && confirmed===true && /^v[1-9]\d{0,3}(?:\.\d{1,3}){0,2}$/.test(version),'module-approval-required');
  const prefix=link+'/issues/'+issue+'#issuecomment-';
  check(proof?.startsWith(prefix) && /^[1-9]\d{0,17}$/.test(proof.slice(prefix.length)),'module-proof-url');
  return {issue:+issue,proof,version,title:label(title),work:label(work)};
}

// This checks an audit receipt. Only the acting Codex can check the user's
// actual approval and that it has not been withdrawn. No text triggers work.
export function approvalFor(request,data) {
  const {issue,proof,version}=request;
  const r=data.repository, ticket=r?.issue, main=r?.defaultBranchRef;
  check(data.viewer?.login==='clearisok' && r?.nameWithOwner===repo && main?.name==='main'
    && isSha(main.target?.oid),'module-account');
  check(ticket?.number===issue && ticket.url===link+'/issues/'+issue && ticket.state==='OPEN','module-issue');
  const decision=ticket.comments.nodes.findLast(c=>c.author?.login==='clearisok');
  check(decision?.url===proof && decision.lastEditedAt===null,'module-latest-decision');
  const lines=decision.body.trim().split(/\r?\n/);
  check(lines[0]==='批准新模块开发 #'+issue+' '+version
    && lines[1]==='Codex 转录用户决定' && lines.some(l=>/^>\s*\S/.test(l))
    && lines.some(l=>/^范围\s+\S/.test(l)) && lines.some(l=>/^来源\s+\S/.test(l)),'module-decision-format');
  return main.target.oid;
}

function binding(home,issue) {
  check(number(issue),'module-issue');
  const path=receiptFor(home,issue);
  if (!exists(path)) return null;
  check(lstatSync(path).isFile(),'module-invalid-receipt');
  const saved=JSON.parse(readFileSync(path,'utf8'));
  check(saved.issue===+issue && saved.branch===branchFor(issue) && isSha(saved.base)
    && saved.state==='ready','module-incomplete');
  return saved;
}

// The ordinary console path is unchanged for every pre-existing issue and branch.
export function requireModuleTree(home,issue,tree,common,thread=threadKey()) {
  const saved=binding(home,issue);
  if (!saved) {
    check(!/^feat\/module-[1-9]\d*$/.test(tree.branch),'module-not-registered');
    return null;
  }
  check(saved.common===common && saved.branch===tree.branch && saved.path===tree.path
    && saved.path===realpathSync(tree.path) && saved.gitdir===realpathSync(git(tree.path,'rev-parse','--absolute-git-dir')),
  'module-wrong-worktree');
  check(saved.owner && saved.owner===thread,'module-other-conversation');
  check(git(tree.path,'branch','--show-current')===saved.branch,'module-wrong-branch');
  git(tree.path,'merge-base','--is-ancestor',saved.base,'HEAD');
  return saved;
}

function source(cwd,common,originCheck) {
  const actual=realpathSync(git(cwd,'rev-parse','--path-format=absolute','--git-common-dir'));
  const url=git(cwd,'remote','get-url','--all','origin');
  check(actual===common && originCheck(url) && git(cwd,'remote','get-url','--push','--all','origin')===url,
    'module-source');
}

// Fetch objects only. Leave FETCH_HEAD, tracking refs, checked-out branches,
// user changes and other worktrees untouched.
function prepare(cwd,parent,issue,branch,path,base) {
  check(!exists(path),'module-path-occupied');
  const entries=git(cwd,'worktree','list','--porcelain','-z').split('\0\0').filter(Boolean);
  for(const row of entries) {
    const [entry,...options]=row.split('\0');
    const dir=entry.slice('worktree '.length);
    check(dir!==path && !dir.startsWith(path+sep) && !path.startsWith(dir+sep)
      && !options.includes('branch refs/heads/'+branch),'module-tree-occupied');
  }
  check(!git(cwd,'for-each-ref','--format=%(refname)','refs/heads/'+branch,'refs/remotes/origin/'+branch),
    'module-branch-occupied');
  git(cwd,'fetch','--no-tags','--no-write-fetch-head','--no-auto-maintenance','--no-recurse-submodules',
    '--refmap=','origin','refs/heads/main');
  const refs=git(cwd,'ls-remote','--refs','origin','refs/heads/main','refs/heads/'+branch);
  check(refs===base+'\trefs/heads/main','module-remote-changed-or-occupied');
  check(git(cwd,'cat-file','-t',base)==='commit','module-main-unverified');
  git(cwd,'merge-base','--is-ancestor','refs/remotes/origin/main',base);
  check(realpathSync(parent)===parent && directoryFor(parent,issue)===path && !exists(path),'module-path-occupied');
}

function save(path,record) {
  const tmp=path+'.'+randomUUID();
  writeFileSync(tmp,JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
  renameSync(tmp,path);
}

export function verifyModule(ctx,issue) {
  const {home,cwd,common,originCheck}=ctx;
  source(cwd,common,originCheck);
  const path=realpathSync(git(cwd,'rev-parse','--show-toplevel'));
  const branch=git(path,'branch','--show-current');
  const receipt=requireModuleTree(home,issue,{branch,path},common);
  check(receipt,'module-not-registered');
  return {path,branch,issue:+issue,base:receipt.base,head:git(path,'rev-parse','HEAD'),
    dirty:!!git(path,'status','--porcelain=v1','--untracked-files=all')};
}

export async function openModule(opts,ctx) {
  const req=requestFor(opts);
  check(threadKey(),'module-conversation-required');
  const {issue,proof,version}=req;
  const {home,cwd,common,originCheck}=ctx;
  source(cwd,common,originCheck);
  const parent=realpathSync(ctx.parent), path=directoryFor(parent,issue), branch=branchFor(issue);
  const dir=join(home,'modules'), lock=join(dir,issue+'.lock'), file=receiptFor(home,issue);
  mkdirSync(dir,{recursive:true,mode:0o700});
  check(realpathSync(dir)===dir,'module-registry-path');
  try {mkdirSync(lock,{mode:0o700});} catch {throw new Error('console:module-busy');}
  try {
    const saved=binding(home,issue);
    if (saved) {
      check(saved.proof===proof && saved.version===version && saved.path===path,'module-binding-conflict');
      // A replay only returns local facts. It cannot restart work or create an event.
      return {...verifyModule({...ctx,cwd:path},issue),created:false};
    }
    const base=approvalFor(req,await ctx.authority(issue));
    const checkIdle=await ctx.checkNew(issue);
    prepare(cwd,parent,issue,branch,path,base);
    // Revalidate after fetching. A changed decision or base cancels the start.
    check(approvalFor(req,await ctx.authority(issue))===base,'module-main-changed');
    // An ordinary task or an empty directory may have appeared during the network reads.
    checkIdle();
    check(realpathSync(parent)===parent && !exists(path),'module-path-occupied');
    const entry={issue,proof,version,common,branch,path,base,owner:threadKey(),state:'reserved'};
    // Keep a reservation on uncertain failure. Never auto-delete, replace or reset.
    writeFileSync(file,JSON.stringify(entry)+'\n',{flag:'wx',mode:0o600});
    // Git also accepts existing empty directories. Claim this path exclusively first.
    try {mkdirSync(path,{mode:0o700});} catch {throw new Error('console:module-path-unavailable');}
    git(cwd,'worktree','add','--no-track','-b',branch,path,base);
    check(realpathSync(path)===path && realpathSync(git(path,'rev-parse','--show-toplevel'))===path
      && realpathSync(git(path,'rev-parse','--path-format=absolute','--git-common-dir'))===common
      && git(path,'branch','--show-current')===branch && git(path,'rev-parse','HEAD')===base
      && !git(path,'status','--porcelain=v1','--untracked-files=all'),'module-baseline');
    save(file,{...entry,state:'ready',gitdir:realpathSync(git(path,'rev-parse','--absolute-git-dir'))});
    const result=verifyModule({...ctx,cwd:path},issue);
    return {...result,created:true};
  } finally {rmdirSync(lock);}
}
