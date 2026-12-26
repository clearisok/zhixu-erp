// Metadata only. Never read messages, prompts, tool arguments, item_json or logs.
import { join } from 'node:path';
import { homedir } from 'node:os';
import { activeFor, check, hash, label, list, related, time, unknown } from './model.mjs';

export const indexTitle = 'Codex · 待关联对话';
export const indexKeys = ['开发状态','当前工作','Codex 对话','Worktree','Git 分支','Git SHA','本机预览','进度更新'];
export const identity = id => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
  ? hash('weaveops-thread:' + id.toLowerCase()) : undefined;

// A new name is not an approved public label. Only allow short phrases made
// entirely of ordinary engineering vocabulary. Use a stable alias otherwise.
const vocabulary = /^(?:优化|完善|实现|调整|核对|核查|修复|增加|新增|改进|管理|开发|检查|排查|配置|创建|建立|设计|更新|支持|验证|测试|整理|同步|对比|分析|调研|处理|重构|清理|和|与|及|的|功能|问题|显示|样式|逻辑|接口|权限|页面|列表|表格|导入|导出|表单|字段|工作台|控制台|对话|状态|任务|预览|进度|部署|版本|分支|合并|冲突|关联|订单|生产|动态|排单|出运|物料|跟进|报价|交期|成本|核算|物流|合同|面料|仓库|库存|采购|财务|客户|报表|发票|数据|运维|发布|自动|后台|规则|工具|Codex|GitHub|PR|Issue|Next|WeaveOps|ERP|UI|API| )+$/iu;
export function alias(key, name, approved) {
  const fallback = '对话 ' + key.slice(0,8);
  try {
    if (approved) return label(approved);
    if (typeof name === 'string' && name.length <= 36 && vocabulary.test(name)) return label(name);
  } catch { /* reject unsafe and prompt-like titles */ }
  return fallback;
}

export async function metadata(trees, root = join(homedir(),'.codex')) {
  const { DatabaseSync } = await import('node:sqlite');
  const open = name => new DatabaseSync(join(root,name), {readOnly:true,timeout:150});
  const state = open('state_5.sqlite');
  let history;
  try {
    state.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF');
    history = open('thread_history_1.sqlite');
    history.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF');
    // Only the exact verified worktree roots or their subdirectories qualify.
    const roots = trees.map(t => t.path);
    check(roots.length && roots.length < 1000,'tree-count');
    const query = state.prepare(`WITH roots(path) AS (VALUES ${roots.map(()=>'(?)').join(',')})
      SELECT id, cwd, name, git_branch, created_at FROM threads
      WHERE archived=0 AND source IN ('cli','vscode','exec','appServer')
      AND (thread_source='user' OR thread_source IS NULL) AND agent_role IS NULL AND attached_thread_parent_id IS NULL
      AND EXISTS(SELECT 1 FROM roots WHERE cwd=path OR substr(cwd,1,length(path)+1)=path||'/')
      ORDER BY id`);
    const turn = history.prepare('SELECT turn_id,status,started_at,completed_at FROM thread_turns WHERE thread_id=? ORDER BY rollout_ordinal DESC LIMIT 1');
    const latest = history.prepare('SELECT created_at_ms,item_type FROM thread_items WHERE thread_id=? AND turn_id=? ORDER BY rollout_ordinal DESC LIMIT 1');
    const seen = [];
    for (const row of query.all(...roots)) {
      const key = identity(row.id);
      const t = trees.filter(t => row.cwd === t.path || row.cwd.startsWith(t.path+'/')).sort((a,b)=>b.path.length-a.path.length)[0];
      if (!key || !t || row.cwd.split('/').includes('..')) continue;
      const last = turn.get(row.id);
      const item = last && latest.get(row.id,last.turn_id);
      seen.push({key,tree:t.id,name:row.name,branch:row.git_branch,created:row.created_at*1000,
        turn:last?.started_at*1000, turnKey:last && hash(last.turn_id),
        end:last?.completed_at ? last.completed_at*1000+999 : undefined,
        at:item?.created_at_ms, open:last?.status==='inProgress' && item?.item_type!=='sleep'});
    }
    return seen;
  } finally { history?.close(); state.close(); }
}

const bounded = (items, limit=950) => {
  const values = [...new Set(items)];
  let end = values.length;
  while (end && list(values.slice(0,end)).length > limit) end--;
  return end === values.length ? list(values) : values.slice(0,end).join(' · ')+' 等共 '+values.length+' 项';
};

export function classify({sessions,config,project,prs,log,trees,now,cache={}}) {
  const linked = new Map(), records = [], pending = [], visible = new Set(sessions.map(s=>s.key));
  const byTree = new Map();
  for (const s of sessions) byTree.set(s.tree,(byTree.get(s.tree)??0)+1);
  const labels = sessions.map(s => {
    const opted = log.findLast(e=>e.thread===s.key && e.action==='start' && e.title);
    return alias(s.key,s.name,opted?.title ?? config.known[s.key]?.label);
  });
  for (const [i,s] of sessions.entries()) {
    const t = trees.find(t=>t.id===s.tree);
    const known = config.known[s.key];
    const name = labels.indexOf(labels[i])===labels.lastIndexOf(labels[i]) ? labels[i] : labels[i]+' '+s.key.slice(0,6);
    const active = !!(s.open && s.at >= s.turn && s.at <= now && now-s.at < activeFor);
    const stored = cache[s.key];
    const current = new Set(), prior = new Set([...(known?.issues ?? []),...(stored?.issues ?? [])]);
    // Old caches without the exact turn identity are historical only.
    for (const proof of [known,s.turnKey && stored?.turnKey===s.turnKey ? stored : null]) {
      if (s.turn && proof?.turn===s.turn) for (const n of proof.current) {
        if (project.issues.has(n)) current.add(n);
      }
    }
    for (const e of log) {
      if (e.thread !== s.key || !project.issues.has(e.issue)) continue;
      prior.add(e.issue);
      if (e.at >= s.turn && e.at <= Math.min(s.end ?? now,now) && trees.some(tree=>tree.branch === e.branch)) current.add(e.issue);
    }
    // A checkout shared by two conversations or a detached/reused head
    // cannot establish ownership. Never parse task numbers from branch names.
    if (t?.branch && t.branch !== 'main' && s.branch === t.branch && byTree.get(t.id) === 1
      && t.committed >= s.created && t.committed >= s.turn && t.committed <= now
      && (active || t.committed <= s.end) && t.path.includes('/.codex/worktrees/')) {
      for (const [n,item] of project.issues) {
        const direct = t.refs.includes(n) || related(item,prs).some(p=>p.branch===t.branch && p.sha===t.sha);
        if (direct) current.add(n);
      }
    }
    const issues = [...new Set([...prior,...current])].filter(n=>project.issues.has(n)).sort((a,b)=>a-b);
    if (issues.length) cache[s.key] = {issues,turn:s.turn || null,turnKey:s.turnKey,current:[...current],label:labels[i]};
    const record = {id:s.key.slice(0,8),name,tree:s.tree,issues,current:[...current],active,
      last:active ? time(s.at) : null};
    // An unfamiliar but safe title is useful locally even when GitHub
    // receives only an alias. No first-message or preview fallback.
    try { record.local = label(s.name); } catch { record.local = name; }
    records.push(record);
    for (const n of issues) {
      if (!linked.has(n)) linked.set(n,[]);
      linked.get(n).push({name,replace:known?.priorLabel,at:active && current.has(n) ? s.at : null});
    }
    // A previous task is not evidence for a new turn in the same conversation.
    if (!issues.length || (!current.size && (active || s.turn > config.since))) pending.push(record);
  }
  // Archiving a conversation must not erase a previously verified label.
  for (const [key,record] of Object.entries({...config.known,...cache})) {
    if (visible.has(key) || !record.label) continue;
    const name = alias(key,null,record.label);
    for (const n of record.issues) {
      if (!project.issues.has(n)) continue;
      if (!linked.has(n)) linked.set(n,[]);
      linked.get(n).push({name,at:null,replace:config.known[key]?.priorLabel});
    }
  }
  pending.sort((a,b)=>Number(b.active)-Number(a.active) || a.id.localeCompare(b.id));
  const dedicated = trees.filter(t=>pending.some(p=>p.tree===t.id) && byTree.get(t.id)===1 && t.path.includes('/.codex/worktrees/'));
  const index = {
    '开发状态':pending.length ? '待关联 '+pending.length+' 个对话' : '暂无待关联对话',
    '当前工作':pending.some(p=>p.active) ? bounded(pending.filter(p=>p.active).map(p=>p.name+' 最近活动 '+p.last)) : '暂无近期对话活动',
    'Codex 对话':pending.length ? bounded(pending.map(p=>p.name+'（'+p.tree+'）')) : '无',
    Worktree:pending.length ? bounded(pending.map(p=>p.tree)) : '待核索引',
    'Git 分支':bounded(dedicated.filter(t=>t.branch).map(t=>t.id+' '+t.branch)),
    'Git SHA':bounded(dedicated.map(t=>t.id+' '+t.sha)),
    '本机预览':bounded(dedicated.flatMap(t=>t.previews.map(url=>t.id+' '+url))),
  };
  return {linked,records,pending,index,cache,since:config.since};
}

export function enrich(row, matches, unavailable, previous) {
  if (unavailable) {
    // Do not remove known associations because the local app is upgrading or locked.
    if (previous['Codex 对话'] && previous['Codex 对话'] !== unknown) {
      row['Codex 对话'] = bounded([...previous['Codex 对话'].split(' · '),...(row['Codex 对话']===unknown?[]:row['Codex 对话'].split(' · '))]);
    }
    return;
  }
  if (!matches?.length) return;
  const titles = row['Codex 对话']===unknown ? [] : row['Codex 对话'].split(' · ');
  row['Codex 对话'] = bounded([...titles.filter(t=>!matches.some(x=>x.replace===t)),...matches.map(x=>x.name)]);
  if (row['当前工作']===unknown && matches.some(x=>x.at)) {
    row['当前工作'] = bounded(matches.filter(x=>x.at).map(x=>x.name+' 对话活动于 '+time(x.at)));
  }
}

export function checklist(result, at) {
  const pending = new Set(result.pending.map(p=>p.id));
  return ['# Codex 对话接入清单','', '[打开控制台](https://github.com/users/clearisok/projects/1/views/7) · '+at+' 上海时间','',
    '仅列本机已发现的未归档对话。历史关联不代表本轮任务。对话活动不代表正在开发。未核实的名称使用短代号。','',
    '| 对话 | 代号 | 工作树 | 本轮关联 | 已核实关联（含历史） | 最近活动 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...result.records.map(r=>'| '+[r.local===r.name?r.name:r.local+'（表内 '+r.name+'）',r.id,r.tree,pending.has(r.id)?'待核':r.current.map(n=>'#'+n).join('、')||'未知',
      r.issues.map(n=>'[#'+n+'](https://github.com/clearisok/zhixu-erp/issues/'+n+')').join('、')||'未知',r.last??'未确认'].join(' | ')+' |'),''].join('\n');
}
