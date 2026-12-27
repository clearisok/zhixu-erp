import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { basename } from 'node:path';
import { trustedOrigin } from '../git-delivery.mjs';
import { branchName, check, hash, isSha, references } from './model.mjs';

const exec = (bin,args) => execFileSync(bin, args, {
  encoding:'utf8', timeout:8000, stdio:['ignore','pipe','ignore'], maxBuffer:4*1024*1024,
  env: { HOME:process.env.HOME, PATH:'/usr/bin:/bin', GIT_OPTIONAL_LOCKS:'0', GIT_TERMINAL_PROMPT:'0' },
});
const git = (...args) => exec('/usr/bin/git', args).trimEnd();
export const gitDir = () => realpathSync(git('rev-parse','--path-format=absolute','--git-common-dir'));

export function treeID(path) {
  const id = path.match(/\/\.codex\/worktrees\/([a-f0-9]{4,12})\/Weaveops$/i)?.[1];
  if (id) return id;
  if (/\/Documents\/Weaveops(?:-[A-Za-z0-9-]{1,38})?$/i.test(path) && branchName(basename(path))) return basename(path);
  return 'wt-' + hash(path).slice(0,10);
}

export function worktrees(common) {
  const prefix = '--git-dir=' + common;
  check(trustedOrigin(git(prefix,'remote','get-url','origin')), 'wrong-origin');
  const trees = git(prefix,'worktree','list','--porcelain','-z').split('\0\0').filter(Boolean).flatMap(group => {
    const parts = group.split('\0');
    const path = parts[0].slice('worktree '.length);
    if (!existsSync(path) || parts.some(v => v.startsWith('prunable'))) return [];
    const sha = parts.find(v => v.startsWith('HEAD '))?.slice(5);
    const branch = branchName(parts.find(v => v.startsWith('branch refs/heads/'))?.slice(18));
    if (!isSha(sha)) return [];
    return [{ path, sha, branch, id:treeID(path), previews:[], refs:[] }];
  });
  const heads = trees.filter(t => t.branch && t.branch !== 'main');
  if (heads.length) {
    const subjects = git(prefix,'log','--no-walk','--format=%H %ct %s',...heads.map(t => t.sha));
    for (const line of subjects.split('\n')) {
      const [oid, timestamp, ...title] = line.split(' ');
      for (const tree of heads.filter(t => t.sha === oid)) {
        tree.committed = Number(timestamp)*1000;
        tree.refs = references(title.join(' '));
      }
    }
  }
  return trees;
}

export function currentTree(common) {
  check(gitDir() === common, 'different-clone');
  const path = realpathSync(git('rev-parse','--show-toplevel'));
  const t = worktrees(common).find(tree => tree.path === path);
  check(t?.branch && t.branch !== 'main', 'task-branch-required');
  return t;
}

export function previewURL(value) {
  const match = /^http:\/\/(?:localhost|127\.0\.0\.1):([1-9]\d{3,4})(\/[a-zA-Z0-9/_-]{0,90})?$/.exec(value);
  check(match && +match[1] >= 1024 && +match[1] <= 65535 && !/\/\/|(?:token|secret|key|passw|auth|logout|delete|[0-9a-z]{24})/i.test(match[2] ?? ''), 'preview-url');
  return 'http://127.0.0.1:' + match[1] + (match[2] ?? '/');
}

const lsof = (...args) => exec('/usr/sbin/lsof', ['-nP','-a',...args]);
function cwd(pid) {
  return lsof('-p', pid, '-d','cwd','-Fn').split('\n').find(line => line.startsWith('n/'))?.slice(1);
}

export function listeners(trees) {
  const out = [];
  let sockets;
  try { sockets = lsof('-iTCP','-sTCP:LISTEN','-c','node','-Fpcn'); }
  catch { return []; }
  let pid, node;
  for (const line of sockets.split('\n')) {
    if (/^p\d+$/.test(line)) pid = line.slice(1);
    if (line.startsWith('c')) node = line === 'cnode';
    const port = line.match(/^n127\.0\.0\.1:(\d{4,5})$/)?.[1];
    if (!pid || !node || !port) continue;
    try {
      const path = cwd(pid);
      const tree = trees.find(t => t.path === path && t.branch);
      if (tree) out.push({tree, pid, port});
    } catch { /* process exited */ }
  }
  return out;
}

async function appPage(url) {
  try {
    const res = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(2200)});
    try {
      if (res.status !== 200 || !res.headers.get('content-type')?.startsWith('text/html')) return false;
      const reader = res.body.getReader();
      try {
        const {value} = await reader.read();
        return /<title>[^<]*(?:织序|WeaveOps|ZHIXU)[^<]*<\/title>/i.test(new TextDecoder().decode(value?.slice(0,16384)));
      } finally { await reader.cancel(); }
    } finally { if (!res.bodyUsed && !res.body?.locked) await res.body?.cancel(); }
  } catch { return false; }
}

export async function previews(trees, requests) {
  await Promise.all(listeners(trees).map(async ({tree, pid, port}) => {
    const base = 'http://127.0.0.1:' + port + '/';
    const urls = requests.filter(s => s.branch === tree.branch && s.preview?.startsWith(base))
      .map(s => previewURL(s.preview));
    for (const url of new Set([...urls,base])) {
      if (!await appPage(url)) continue;
      try {
        if (cwd(pid) === tree.path && lsof('-p',pid,'-iTCP:' + port,'-sTCP:LISTEN','-Fn').split('\n').includes('n127.0.0.1:' + port)) {
          tree.previews.push(url);
        }
      } catch { /* no longer owned by the same server */ }
      break;
    }
  }));
  for (const tree of trees) tree.previews.sort();
  return trees;
}

export function runtime(data) {
  return data.buildId === 'weaveops-next-junto-v5' && data.environment === 'production'
    && data.identityMode === 'session' && data.quoteAuthority === 'server' && data.orderRead === 'snapshot'
    && data.quoteWriterMode === 'writable' && data.masterSettingsAuthority === 'server'
    && /^[0-9a-f]{8}$/.test(data.gitCommit) && Number.isFinite(Date.parse(data.buildTime)) ? data.gitCommit : null;
}

export async function runningVersion() {
  try {
    const res = await fetch('https://next.weaveops.top/build-info.json', {
      signal:AbortSignal.timeout(9000), cache:'no-store', redirect:'error',
    });
    return res.ok && res.headers.get('content-type')?.includes('application/json') ? runtime(await res.json()) : null;
  } catch { return null; }
}
