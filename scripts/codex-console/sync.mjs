import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync, readdirSync, unlinkSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { actions, changes, check, fold, hash, isSha, label, number, projectRow, related, time } from './model.mjs';
import { checklist, classify, enrich, identity, metadata } from './discovery.mjs';
import { home, pinnedIndex, updateIndex, proofFor, pullRequests, readProject, update, updateRuntime } from './github.mjs';
import { requireModuleTree } from './module.mjs';
import { currentTree, gitDir, previews, previewURL, runningVersion, worktrees } from './local.mjs';

const file = name => join(home, name);
const read = name => JSON.parse(readFileSync(file(name),'utf8'));
const eventsDir = 'events';
function save(name, data) {
  publish(name, JSON.stringify(data, null, 2) + '\n');
}
function publish(name, text) {
  const temporary = file('.' + randomUUID());
  writeFileSync(temporary, text, { flag:'wx', mode:0o600 });
  renameSync(temporary, file(name));
}

function status() {
  const saved = existsSync(file('status.json')) ? read('status.json') : {};
  // Earlier error records did not include a count. Never replace a corrupt
  // count with zero when handling the error.
  const count = saved.events === undefined ? 0 : saved.events;
  check(Number.isSafeInteger(count) && count >= 0, 'invalid-event-count');
  return {count, retryAfter:saved.retryAfter};
}

function events(minimum) {
  const names = readdirSync(file(eventsDir)).filter(n => n.endsWith('.json'));
  check(names.length >= minimum, 'missing-events');
  return names.sort().map(n => read(join(eventsDir, n)));
}

export async function bind() {
  mkdirSync(file(eventsDir), { recursive:true, mode:0o700 });
  const prior = existsSync(file('binding.json')) && read('binding.json');
  const common = gitDir();
  check(!prior || prior.common === common, 'different-clone');
  check(worktrees(common).length, 'no-worktrees');
  const {schema,issues} = await readProject(prior?.schema);
  // A second Mac with no event history must not replace known evidence with unknown.
  check(prior || ![...issues.values()].some(i => Object.keys(i.values).length), 'restore-local-binding-first');
  check(!prior?.hasHistory || existsSync(file('history.json')), 'missing-history');
  save('binding.json', {common, schema, hasHistory:existsSync(file('history.json'))});
  return { view:schema.number, issues:issues.size };
}

export async function checkNewModule(issue) {
  const {schema}=read('binding.json');
  check(number(issue) && schema?.project,'missing-binding');
  const checkIdle=()=>check(!events(status().count).some(e=>e.issue===issue),'module-existing-events');
  checkIdle();
  const {issues}=await readProject(schema);
  const item=issues.get(issue);
  check(item,'module-project-issue-required');
  check(!item.native.length && ['Worktree','Git 分支','关联 PR','开发状态'].every(k=>!item.values[k] || item.values[k]==='未知'),
    'module-existing-task');
  return checkIdle;
}

export function eventData(opts, tree, now = Date.now()) {
  const { action, issue, title, work, reason, url, proof, version, pr } = opts;
  check(number(issue) && actions.includes(action), 'event-arguments');
  const event = { action, issue:+issue, branch:tree.branch, at:now, key:hash(issue + '\n' + tree.branch) };
  if (title) event.title = label(title);
  if (work) event.work = label(work);
  if (action === 'block') event.reason = label(reason);
  if (action === 'preview') event.url = previewURL(url);
  if (action === 'start') check(event.title, 'title-required');
  if (action === 'develop') check(event.work, 'work-required');
  if (['pr','merged'].includes(action)) {
    check(number(pr), 'pr-required');
    event.pr = +pr;
  }
  if (action === 'accept' || action.startsWith('deploy-')) {
    check(isSha(version) && proof && (action !== 'accept' || opts.confirmed === true), 'evidence-required');
    Object.assign(event, {proof,version});
  }
  return event;
}

export async function record(opts) {
  const { common, schema } = read('binding.json');
  check(schema?.project, 'missing-binding');
  const tree = currentTree(common);
  const event = eventData(opts, tree);
  if (['start','develop','heartbeat','pause','block','complete','preview'].includes(event.action)) {
    requireModuleTree(home,event.issue,tree,common);
  }
  const thread = identity(process.env.CODEX_THREAD_ID);
  if (thread) event.thread = thread;
  if (event.pr) {
    const pr = (await pullRequests()).find(p => p.n === event.pr);
    check(pr?.issues.includes(event.issue) && (event.action !== 'merged' || pr.state === 'MERGED'), 'unverified-pr');
  }
  if (event.proof) {
    const at = Date.parse(await proofFor(event));
    check(at <= Date.now() && Date.now() - at < 24 * 3600_000, 'stale-evidence');
    if (event.action === 'deploy-success') check(await runningVersion() === event.version.slice(0,8), 'runtime-mismatch');
    event.at = at;
  }
  if (event.url) {
    await previews([tree], [{branch:tree.branch,preview:event.url}]);
    check(tree.previews.includes(event.url), 'preview-not-verified');
  }
  // An unrelated new event must not fill a gap in the prior log.
  const all = events(status().count);
  const known = fold(all).get(event.issue)?.get(event.key);
  if (event.action === 'heartbeat') check(known?.stage === 'develop', 'heartbeat-without-development');
  if (event.action === 'start' && known?.stage && known.title === event.title) {
    const last = all.findLast(e=>e.key===event.key && e.action==='start');
    if (!thread || last?.thread===thread && Date.now()-last.at<60000) return {duplicate:true,issue:event.issue};
  }
  if (event.proof && all.some(e => e.proof === event.proof && e.action === event.action)) return {duplicate:true, issue:event.issue};
  save(join(eventsDir, event.at + '-' + randomUUID() + '.json'), event);
  return { queued:true, issue:event.issue, action:event.action };
}

export function plan({project, prs, streams, history, trees, running, now, discovery}) {
  const rows = [], missing = [];
  for (const [n,item] of project.issues) {
    const current = [...(streams.get(n)?.values() ?? [])];
    const links = related(item, prs, current.flatMap(s => s.prs));
    const matches = discovery?.linked?.get(n);
    const joined = Number.isFinite(discovery?.since) && item.created >= discovery.since;
    if (!joined && !matches?.length && !links.length && !current.length && !history[n] && !trees.some(t => t.refs?.includes(n)) && !Object.keys(item.values).length) {
      missing.push(n);
      continue;
    }
    const row = projectRow({item, prs, streams:current, history:history[n], trees, running, now});
    enrich(row,matches,discovery?.error,item.values);
    rows.push({ item, row, diff:changes(item,row,now), links:links.map(p => p.n) });
  }
  const unmatched = [...streams.keys()].filter(n => !project.issues.has(n));
  return { rows, missing, unmatched };
}

async function discover(input,apply) {
  if (!existsSync(file('discovery.json'))) return {};
  try {
    const config = read('discovery.json');
    check(config.project === input.project.schema.project && config.known && Number.isSafeInteger(config.since) && config.since>0, 'discovery-config');
    const cache = existsSync(file('links.json')) ? read('links.json') : {};
    const sessions = await metadata(input.trees);
    const data = classify({...input,sessions,config,cache});
    if (apply) {
      save('links.json',data.cache);
      publish('对话接入清单.md',checklist(data,time(input.now)));
    }
    return {...data,config};
  } catch {
    // An unavailable optional local index must not take down PR/CI refresh.
    return {error:'metadata-unavailable'};
  }
}

async function cycle(apply, minimum) {
  const { common, schema, hasHistory } = read('binding.json');
  check(schema?.project && schema.fields, 'missing-binding');
  check(!hasHistory || existsSync(file('history.json')), 'missing-history');
  const log = events(minimum);
  const streams = fold(log);
  const history = existsSync(file('history.json')) ? read('history.json') : {};
  const [project, prs, running] = await Promise.all([readProject(schema), pullRequests(), runningVersion()]);
  const trees = await previews(worktrees(common), [...streams.values()].flatMap(m => [...m.values()]));
  const now = Date.now();
  const discovery = await discover({project,prs,log,trees,now},apply);
  const { rows, missing, unmatched } = plan({project, prs, streams, history, trees, running, now,discovery});
  const index = discovery.config && pinnedIndex(project,discovery.config);
  const indexDiff = index ? changes(index,discovery.index,now) : {};
  const indexWrite = Object.keys(indexDiff).length > 0;
  const writes = rows.filter(r => Object.keys(r.diff).length);
  const summary = {
    at:time(now), apply, issues:project.issues.size, prs:prs.length, trees:trees.length, running,
    rows:rows.length, missing, unmatched, changed:writes.map(r => r.item.n), verified:0, events:log.length,
  };
  if (discovery.error) summary.discovery = {error:discovery.error};
  if (discovery.config) summary.discovery = {sessions:discovery.records.length, pending:discovery.pending.length,
    index:index ? (indexWrite?'changed':'current') : 'not-bound'};
  save('report.json', { ...summary, rows:rows.map(r => ({ issue:r.item.n, prs:r.links, ...r.row })),
    trees:trees.map(({id,branch,sha,previews}) => ({id,branch,sha,previews})),
    unlinkedPRs:prs.filter(p => !rows.some(r => r.links.includes(p.n))).map(p => p.n) });
  if (apply && (writes.length || indexWrite)) {
    // Refresh IDs and current values at the write boundary. Never create missing items.
    const fresh = await readProject(schema);
    const siteOnly = [];
    // Give explicit events priority over routine refreshes, especially after a site change.
    writes.sort((a,b) => Number(streams.has(b.item.n)) - Number(streams.has(a.item.n)));
    for (const entry of writes) {
      const {item,diff} = entry;
      const target = fresh.issues.get(item.n);
      check(target?.id === item.id && Object.keys(diff).every(k => target.values[k] === item.values[k]), 'concurrent-edit');
      if (Object.keys(diff).length === 1 && diff['Next 运行版本']) {
        siteOnly.push(entry);
        continue;
      }
      await update(fresh,target,diff);
      if (writes.length > 1) await delay(1050);
    }
    for (let i=0; i<siteOnly.length; i+=10) {
      await updateRuntime(fresh,siteOnly.slice(i,i+10));
      if (i+10 < siteOnly.length) await delay(1050);
    }
    if (indexWrite) {
      const target = pinnedIndex(fresh,discovery.config);
      check(target && Object.keys(indexDiff).every(k=>target.values[k]===index.values[k]),'concurrent-index-edit');
      await updateIndex(fresh,discovery.config,indexDiff);
    }
    const after = await readProject(schema);
    if (indexWrite) {
      const target = pinnedIndex(after,discovery.config);
      check(target && Object.entries(indexDiff).every(([k,v])=>target.values[k]===v),'index-readback');
      summary.discovery.index='verified';
    }
    for (const {item,diff} of writes) {
      const actual = after.issues.get(item.n);
      check(actual?.id === item.id && Object.entries(diff).every(([k,v]) => actual.values[k] === v), 'readback-' + item.n);
      summary.verified++;
    }
  }
  return summary;
}

// Acquire by linking an already written PID file. An interrupted sync is reconciled
// by rereading GitHub, never by retrying a blind create or replaying a PATCH.
function acquire() {
  const lock = file('sync.lock');
  const temp = file('.' + randomUUID());
  writeFileSync(temp, String(process.pid), { flag:'wx', mode:0o600 });
  try {
    try { linkSync(temp,lock); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const pid = Number(readFileSync(lock,'utf8'));
      check(Number.isSafeInteger(pid) && pid > 0, 'invalid-lock');
      try { process.kill(pid,0); return null; }
      catch (err) { if (err.code !== 'ESRCH') throw err; }
      unlinkSync(lock);
      linkSync(temp,lock);
    }
    return () => unlinkSync(lock);
  } finally { unlinkSync(temp); }
}

export function errorCode(err) {
  return /^console:[a-z0-9-]+$/.test(err.message) ? err.message : 'console:local-error';
}

export async function sync(apply) {
  const release = acquire();
  if (!release) return { busy:true };
  let minimum;
  try {
    const {count, retryAfter} = status();
    if (apply && retryAfter > Date.now()) return { backoff:true, retryAfter };
    minimum = count;
    let summary = await cycle(apply,minimum);
    if (apply) {
      // The first pass may already have updated GitHub even if catch-up fails.
      minimum = summary.events;
      if (events(minimum).length > minimum) summary = await cycle(true,minimum);
      minimum = summary.events;
      save('status.json',summary);
    }
    return summary;
  } catch (err) {
    const error = errorCode(err);
    if (apply && minimum !== undefined) save('status.json',{ at:time(Date.now()), error, events:minimum,
      retryAfter:Date.now() + (error === 'console:rate-limit' ? 15*60000 : error === 'console:access' ? 5*60000 : 0) });
    throw err;
  } finally { release(); }
}
