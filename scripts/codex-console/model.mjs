import { createHash } from 'node:crypto';

export const repo = 'clearisok/zhixu-erp';
export const link = 'https://github.com/' + repo;
export const viewName = '06 · Codex 开发控制台';
export const columns = ["开发状态","当前工作","Codex 对话","用户验收","本机预览","阻塞原因","关联 PR","PR 合并","CI 结果","合并冲突","Next 部署","Next 运行版本","Worktree","Git 分支","Git SHA","进度更新"];
export const unknown = '未知';
export const activeFor = 10 * 60_000;
export const hash = value => createHash('sha256').update(value).digest('hex');
export const isSha = value => /^[0-9a-f]{40}$/.test(value);
export const number = n => /^[1-9][0-9]{0,8}$/.test(String(n));
export const time = ms => new Date(ms + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');

export function check(value, reason) {
  if (!value) throw new Error('console:' + reason);
}

// Only deliberately supplied, short public labels. No raw command output, URLs or paths.
export function label(value) {
  check(typeof value === 'string' && /^[\p{Script=Han}A-Za-z0-9 #·，。、“”《》（）()：与-]{1,72}$/u.test(value)
    && value.trim() && !/(?:密[钥码]|口令|凭据|令牌|密码|cookie|token|bearer|authorization|passw|private|secret|api[ -]?key|gh[pousr]|github[ -]pat|sk-|AKIA|[a-z0-9]{16}|\d{8})/i.test(value), 'unsafe-label');
  return value.trim();
}

export function branchName(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9._/-]{0,110}$/i.test(value)
    && !/(?:token|password|secret|gh[pousr]_|github_pat|sk-|[a-z0-9]{28})/i.test(value) ? value : null;
}

// A plain "#123", a branch suffix, a discussion of another PR or a quoted example is not a link.
export function references(body = '') {
  const text = body.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/^ *(?:```|~~~)[\s\S]*?(?:^ *(?:```|~~~)|$(?![\s\S]))/gm, '')
    .replace(/^\s*>.*$/gm, '').replace(/`[^`\n]*`/g, '');
  const out = new Set();
  for (const m of text.matchAll(/(?<![a-zA-Z0-9_/])(?:refs?\b|关联需求)\s*[:：]?\s*((?:(?:clearisok\/zhixu-erp)?#\d+(?![\w-])(?:[ \t,，、/&]+(?=(?:clearisok\/zhixu-erp)?#))?)+)/gi)) {
    for (const [, n] of m[1].matchAll(/#(\d+)/g)) if (number(n)) out.add(+n);
  }
  return [...out];
}

export function compactPR(p) {
  const head = p.commits.nodes[0]?.commit;
  const rollup = head?.oid === p.headRefOid ? head.statusCheckRollup : null;
  return {
    n: p.number, branch: p.headRepository?.nameWithOwner === repo ? branchName(p.headRefName) : null,
    sha: isSha(p.headRefOid) ? p.headRefOid : null, state: p.state, mergeable: p.mergeable,
    merge: p.mergeCommit?.oid, ci: rollup?.contexts.totalCount > 0 ? rollup.state : null,
    issues: [...new Set([...references(p.body ?? ''), ...p.closingIssuesReferences.nodes
      .filter(i => i.repository.nameWithOwner === repo).map(i => i.number)])],
  };
}

export function related(item, prs, explicit = []) {
  const ids = new Set([...item.native, ...explicit]);
  return prs.filter(p => p.issues.includes(item.n) || ids.has(p.n)).sort((a,b) => b.n - a.n);
}

export const stages = {
  start: '已登记', develop: '开发中', complete: '开发完成', pause: '已暂停', block: '阻塞',
};
export const actions = [...Object.keys(stages), 'heartbeat', 'preview', 'review', 'accept', 'pr', 'merged',
  'deploy-start', 'deploy-success', 'deploy-failed'];

// Separate event streams on the same Issue must not be able to finish each other.
export function fold(events) {
  const byIssue = new Map();
  for (const event of [...events].sort((a,b) => a.at - b.at)) {
    const { issue, action, at, key, branch, title, work, reason, pr, url, version, proof } = event;
    check(number(issue) && actions.includes(action) && Number.isSafeInteger(at) && at > 0
      && /^[a-f0-9]{64}$/.test(key) && branchName(branch), 'invalid-event');
    if (!byIssue.has(issue)) byIssue.set(issue, new Map());
    const streams = byIssue.get(issue);
    const s = streams.get(key) ?? { prs: [], branch };
    if (title) s.title = label(title);
    if (Object.hasOwn(stages, action)) {
      s.stage = action;
      s.at = at;
      s.work = work && label(work);
      s.reason = action === 'block' ? label(reason) : undefined;
    }
    if (action === 'heartbeat') {
      check(s.stage === 'develop', 'heartbeat-without-development');
      s.at = at;
      if (work) s.work = label(work);
    }
    if (action === 'review' || action === 'accept') {
      s.review = { at, accepted: action === 'accept', proof, version };
    }
    if (action === 'preview') s.preview = url;
    if (action.startsWith('deploy-')) s.deployment = { at, action, version, proof };
    if (pr && number(pr)) s.prs.push(pr);
    streams.set(key, s);
  }
  return byIssue;
}

export const list = values => [...new Set(values.filter(Boolean))].join(' · ') || unknown;
const ci = { SUCCESS:'通过', FAILURE:'失败', ERROR:'错误', PENDING:'等待中', EXPECTED:'未上报' };
const merge = { MERGED:'已合并', CLOSED:'关闭未合并', OPEN:'未合并' };
const conflicts = { MERGEABLE:'无', CONFLICTING:'有' };
const perPR = (prs, value) => list(prs.map(p => '#' + p.n + ' ' + (value(p) || unknown)));
const fresh = (at, now, ttl) => at <= now && now - at < ttl;

export function deploymentText(d, running, now) {
  if (!d || !isSha(d.version) || !d.proof || d.at > now) return unknown;
  const ref = d.version.slice(0, 8);
  if (d.action === 'deploy-failed') return '部署失败 ' + ref;
  if (d.action === 'deploy-start') return fresh(d.at, now, 3600_000) ? '部署中 ' + ref + '（' + time(d.at) + ' 开始）' : '结果未知 ' + ref;
  if (d.action !== 'deploy-success') return unknown;
  return (running === ref ? '已部署 ' : '历史已部署 ') + ref;
}

function progress(s, bound, now) {
  if (['start','develop'].includes(s.stage) && (!bound || !fresh(s.at, now, activeFor))) {
    return { state: '进度过期', work: unknown };
  }
  const state = s.stage === 'develop' ? '开发中（有效至 ' + time(s.at + activeFor) + '）' : stages[s.stage];
  return { state, work: s.work, reason: s.reason };
}

export function projectRow({ item, prs, streams = [], history = {}, trees, running, now }) {
  const links = related(item, prs, streams.flatMap(s => s.prs));
  const branches = new Set([...streams.map(s => s.branch), ...links.map(p => p.branch)].filter(Boolean));
  // Old closed PRs may have reused branch names. Require the exact head for historical joins.
  const local = trees.filter(t => t.branch && (t.refs?.includes(item.n) || history.heads?.includes(t.sha)
    || (branches.has(t.branch) && (streams.some(s => s.branch === t.branch)
    || links.some(p => p.branch === t.branch && (p.state === 'OPEN' || p.sha === t.sha))))));
  const active = streams.filter(s => s.stage).map(s => ({branch:s.branch,...progress(s, local.some(t => t.branch === s.branch), now)}));
  const perStream = (entries, get) => list(entries.map(s => {
    const text = get(s);
    return text && entries.length > 1 ? s.branch + ' ' + text : text;
  }));
  const reviews = streams.filter(s => s.review);
  if (!reviews.length && history.review) reviews.push({review:history.review});
  const deployment = [...streams.map(s => s.deployment), history.deployment].filter(Boolean).sort((a,b) => b.at - a.at)[0];
  const previews = local.flatMap(t => t.previews);
  const localHeads = local.map(t => t.id + ' ' + t.sha);
  const values = {
    '开发状态': perStream(active,s => s.state), '当前工作': perStream(active,s => s.work),
    'Codex 对话': list([...streams.map(s => s.title), ...(history.titles ?? []).map(label)]),
    '用户验收': perStream(reviews,({review}) => review.accepted && review.proof ? '通过 · ' + time(review.at).slice(0,10)
      + (review.version && isSha(review.version) ? ' · ' + review.version.slice(0,8) : '') : !review.accepted ? '待验收' : unknown),
    '本机预览': list(previews), '阻塞原因': perStream(active,s => s.reason),
    '关联 PR': list(links.map(p => link + '/pull/' + p.n)),
    'PR 合并': perPR(links,p => merge[p.state]), 'CI 结果': perPR(links,p => ci[p.ci]),
    '合并冲突': perPR(links,p => p.state === 'OPEN' ? conflicts[p.mergeable] : '不适用'),
    'Next 部署': deploymentText(deployment, running, now),
    'Next 运行版本': running ? '全站 ' + running : unknown,
    'Worktree': list(local.map(t => t.id)),
    'Git 分支': list([...local.map(t => t.branch).filter(b => !links.some(p => p.branch === b)),
      ...links.map(p => p.branch && '#' + p.n + ' ' + p.branch)]),
    'Git SHA': list([...localHeads,...links.filter(p => p.sha && !local.some(t => t.branch === p.branch && t.sha === p.sha))
      .map(p => '#' + p.n + ' ' + p.sha)]),
  };
  check(Object.values(values).every(v => v.length <= 1024), 'field-too-long-' + item.n);
  return values;
}

export function changes(item, row, now) {
  const diff = Object.entries(row).filter(([name,v]) => {
    check(columns.includes(name) && typeof v === 'string' && v.length > 0, 'invalid-column');
    return item.values[name] !== v;
  });
  // A site-wide version change alone is not progress on every individual ticket.
  if (diff.some(([key]) => key !== 'Next 运行版本') || !item.values['进度更新']) {
    diff.push(['进度更新', time(now) + ' 上海']);
  }
  return Object.fromEntries(diff);
}
