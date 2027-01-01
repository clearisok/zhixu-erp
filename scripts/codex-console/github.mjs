import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { check, columns, compactPR, link, number, repo, viewName } from './model.mjs';

import { indexKeys, indexTitle } from './discovery.mjs';

const run = promisify(execFile);
export const home = join(homedir(), 'Library/Application Support/WeaveOps/CodexConsole');
const endpoint = 'users/clearisok/projectsV2/1/items/';
const projectName = 'WeaveOps 产品需求与开发管理';

async function api(path, body) {
  const args = ['api', '--hostname', 'github.com', path, '-H', 'X-GitHub-Api-Version: 2026-03-10'];
  if (body) args.push('--method', path === 'graphql' ? 'POST' : 'PATCH', '--input', '-');
  const proc = run(join(home, 'bin/gh'), args, {
    cwd: home, timeout: 25000, maxBuffer: 18 * 1024 * 1024,
    env: { HOME: homedir(), PATH: '/usr/bin:/bin', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
  });
  if (body) proc.child.stdin.end(JSON.stringify(body));
  const { stdout } = await proc.catch(err => {
    const kind = /rate limit|429/i.test(err.stderr) ? 'rate-limit'
      : /401|403|log in|login|Bad credentials/i.test(err.stderr) ? 'access' : 'api';
    throw new Error('console:' + kind);
  });
  const result = JSON.parse(stdout);
  check(!result.errors?.length, 'graphql-error');
  return path === 'graphql' ? result.data : result;
}

const page = 'pageInfo { hasNextPage endCursor } totalCount';
const projectQuery = `query($cursor:String){
 viewer{login}
 user(login:"clearisok"){projectV2(number:1){
  id title public closed viewerCanUpdate
  fields(first:100){${page} nodes{...on ProjectV2FieldCommon{id name dataType} ...on ProjectV2Field{databaseId}}}
  views(first:100){${page} nodes{id name number layout}}
  items(first:100,after:$cursor){${page} nodes{
    id fullDatabaseId isArchived createdAt
    content{...on Issue{number repository{nameWithOwner}} ...on DraftIssue{id title}}
    fieldValues(first:100){${page} nodes{
      ...on ProjectV2ItemFieldTextValue{text field{...on ProjectV2FieldCommon{name id}}}
    }}
    linked:fieldValueByName(name:"Linked pull requests"){...on ProjectV2ItemFieldPullRequestValue{pullRequests(first:100){${page} nodes{number repository{nameWithOwner}}}}}
  }}
 }}
}`;
const prQuery = `query($cursor:String){
 repository(owner:"clearisok",name:"zhixu-erp"){
  pullRequests(first:75,after:$cursor,orderBy:{field:CREATED_AT,direction:ASC}){${page} nodes{
    number body state headRefName headRefOid headRepository{nameWithOwner} mergeable mergeCommit{oid}
    closingIssuesReferences(first:100){${page} nodes{number repository{nameWithOwner}}}
    commits(last:1){nodes{commit{oid statusCheckRollup{state contexts{totalCount}}}}}
  }}
 }
}`;

function complete(connection) {
  check(!connection.pageInfo.hasNextPage && connection.nodes.length === connection.totalCount, 'incomplete-connection');
  return connection.nodes;
}

export async function pages(read, key) {
  let cursor = null, count;
  const rows = [], seen = new Set();
  do {
    const response = await read(cursor);
    count ??= response.totalCount;
    check(response.totalCount === count, 'changed-during-read');
    for (const row of response.nodes) {
      const id = key(row);
      check(id && !seen.has(id), 'duplicate-or-missing-id');
      rows.push(row);
      seen.add(id);
    }
    if (!response.pageInfo.hasNextPage) break;
    check(response.pageInfo.endCursor && response.pageInfo.endCursor !== cursor && rows.length < count, 'missing-cursor');
    cursor = response.pageInfo.endCursor;
  } while (true);
  check(rows.length === count, 'incomplete-read');
  return rows;
}

export function verifyProject(p, pins) {
  check(p?.title === projectName && p.viewerCanUpdate && !p.public && !p.closed, 'project-access');
  const views = complete(p.views).filter(v => v.name === viewName);
  check(views.length === 1 && views[0].layout === 'TABLE_LAYOUT', 'view-changed');
  const fields = {};
  for (const name of columns) {
    const match = complete(p.fields).filter(f => f.name === name);
    check(match.length === 1 && match[0].dataType === 'TEXT' && Number.isSafeInteger(match[0].databaseId), 'field-changed');
    fields[name] = match[0];
  }
  const view = views[0];
  const schema = { project:p.id, view:view.id, number:view.number, fields:Object.fromEntries(columns.map(k => [k, fields[k].id])) };
  if (pins) check(pins.project === p.id && pins.view === view.id && pins.number === view.number
    && columns.every(k => pins.fields[k] === fields[k].id), 'identity-changed');
  return { schema, fields };
}

export async function readProject(pins) {
  let binding;
  const items = await pages(async cursor => {
    const data = await api('graphql', { query:projectQuery, variables:{cursor} });
    check(data.viewer.login === 'clearisok', 'wrong-account');
    const p = data.user?.projectV2;
    binding = verifyProject(p, binding?.schema ?? pins);
    return p.items;
  }, i => i.id);
  const issues = new Map(), indexes = [];
  for (const item of items) {
    if (item.isArchived || !item.content) continue;
    const draft = item.content.title === indexTitle && item.content.id;
    if (!draft && item.content.repository?.nameWithOwner !== repo) continue;
    const n = item.content.number;
    check(draft || (number(n) && !issues.has(n) && /^\d+$/.test(item.fullDatabaseId)), 'ambiguous-issue');
    const values = {}, native = [];
    for (const v of complete(item.fieldValues)) {
      if (v.field && columns.includes(v.field.name) && v.field.id === binding.fields[v.field.name].id) {
        values[v.field.name] = v.text;
      }
    }
    if (draft) {
      indexes.push({id:item.id, draft, values});
      continue;
    }
    if (item.linked?.pullRequests) for (const pr of complete(item.linked.pullRequests)) {
      if (pr.repository.nameWithOwner === repo) native.push(pr.number);
    }
    issues.set(n, {n, id:item.id, databaseId:item.fullDatabaseId, created:Date.parse(item.createdAt), values, native});
  }
  return { ...binding, issues, indexes };
}

export async function pullRequests() {
  return pages(async cursor => {
    const result = await api('graphql', { query:prQuery, variables:{cursor} });
    const data = result.repository.pullRequests;
    data.nodes = data.nodes.map(p => {
      complete(p.closingIssuesReferences);
      return compactPR(p);
    });
    return data;
  }, p => p.n);
}

export function payload(fields, diff) {
  return Object.entries(diff).map(([name,value]) => {
    check(columns.includes(name) && fields[name].name === name && fields[name].dataType === 'TEXT'
      && typeof value === 'string' && value.length > 0 && value.length <= 1024, 'write-outside-console');
    return { id:fields[name].databaseId, value };
  });
}

// One PATCH per existing Issue, only changed console fields.
export async function update(project, item, diff) {
  check(project.issues.get(item.n) === item && /^\d+$/.test(item.databaseId), 'wrong-target');
  const fields = payload(project.fields, diff);
  check(fields.length, 'empty-write');
  const result = await api(endpoint + item.databaseId, { fields });
  check(result.node_id === item.id && result.content_type === 'Issue'
    && fields.every(({ id }) => result.fields.some(f => f.id === id)), 'unverified-patch');
}

// Share one verified observation among up to 10 cards. All IDs and values are variables.
export function runtimeBatch(project, rows) {
  const field = project.fields['Next 运行版本'];
  check(rows.length && rows.length <= 10 && field.name === 'Next 运行版本'
    && field.id === project.schema.fields['Next 运行版本'] && field.dataType === 'TEXT', 'runtime-field');
  const variables = {}, args = [], writes = [];
  for (const [i,{item,diff}] of rows.entries()) {
    const text = diff['Next 运行版本'];
    check(project.issues.get(item.n)?.id === item.id && Object.keys(diff).length === 1
      && /^(?:全站 [0-9a-f]{8}|未知)$/.test(text), 'runtime-only');
    variables['i' + i] = { projectId:project.schema.project, itemId:item.id, fieldId:field.id, value:{text} };
    args.push('$i' + i + ':UpdateProjectV2ItemFieldValueInput!');
    writes.push('w' + i + ':updateProjectV2ItemFieldValue(input:$i' + i + '){ projectV2Item{id} }');
  }
  return {query:'mutation(' + args.join(',') + '){' + writes.join(' ') + '}',variables};
}

export async function updateRuntime(project, rows) {
  const result = await api('graphql',runtimeBatch(project,rows));
  check(rows.every(({item},i) => result['w' + i]?.projectV2Item.id === item.id), 'unverified-batch');
}

export async function proofFor(event) {
  const prefix = link + '/issues/' + event.issue + '#issuecomment-';
  const id = event.proof?.slice(prefix.length);
  check(event.proof?.startsWith(prefix) && /^\d{1,15}$/.test(id), 'evidence-url');
  const c = await api('repos/' + repo + '/issues/comments/' + id);
  check(c.html_url === event.proof && c.user.login === 'clearisok' && c.body.includes(event.version), 'evidence-source');
  const marker = { accept:'用户验收通过', 'deploy-start':'Next 部署开始',
    'deploy-failed':'Next 部署失败', 'deploy-success':'Next 部署成功' }[event.action];
  check(c.body.split(/\r?\n/).some(line => line === marker + ' ' + event.version), 'evidence-marker');
  if (event.action === 'accept') check(/Codex 转录用户决定/.test(c.body) && /^>\s*\S/m.test(c.body), 'missing-user-decision');
  return c.created_at;
}

// No draft creation during polling. Both the private Project item and the
// underlying draft must still be the exact IDs recorded at setup.
export function pinnedIndex(project, config) {
  const index = project.indexes.length === 1 && project.indexes[0];
  return index && config.project === project.schema.project && index.id === config.item
    && index.draft === config.draft ? index : null;
}

export function indexBatch(project, config, diff) {
  const item = pinnedIndex(project,config);
  check(item && Object.keys(diff).length, 'unverified-index');
  const variables={}, args=[], writes=[];
  for (const [i,[key,text]] of Object.entries(diff).entries()) {
    check(indexKeys.includes(key) && typeof text === 'string' && text.length > 0 && text.length <= 1024, 'invalid-index-field');
    const field = project.fields[key];
    check(field.id === project.schema.fields[key] && field.name === key && field.dataType === 'TEXT', 'index-field-changed');
    variables['i'+i] = {projectId:project.schema.project,itemId:item.id,fieldId:field.id,value:{text}};
    args.push('$i'+i+':UpdateProjectV2ItemFieldValueInput!');
    writes.push('w'+i+':updateProjectV2ItemFieldValue(input:$i'+i+'){projectV2Item{id}}');
  }
  return {query:'mutation('+args.join(',')+'){'+writes.join(' ')+'}',variables};
}

export async function updateIndex(project,config,diff) {
  const result = await api('graphql',indexBatch(project,config,diff));
  check(Object.keys(diff).every((k,i)=>result['w'+i]?.projectV2Item.id===config.item),'unverified-index-write');
}

// The workflow never polls for approvals. This read is made only on an explicit
// module-open command from the Codex handling a verified user decision.
export async function moduleAuthority(issue) {
  check(number(issue),'module-issue');
  return api('graphql',{query:`query($issue:Int!){
    viewer{login} repository(owner:"clearisok",name:"zhixu-erp"){
      nameWithOwner defaultBranchRef{name target{oid}}
      issue(number:$issue){number url state comments(last:50){nodes{url author{login} body lastEditedAt}}}
    }}`,variables:{issue:+issue}});
}
