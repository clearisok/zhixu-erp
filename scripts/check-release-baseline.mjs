import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

export const manifestPath = 'docs/release/baseline.json';
// Bootstrap only while PR95's base has no manifest; this reviewed commit is in its ancestry.
export const initialReviewSha = 'b5411b68618e663d97ca50ac5bb9f49bc688193e';
const integrationMergeLimit = 256;
const integrationParentLimit = 8;
const integrationManifestBytes = 64 * 1024 * 1024;
const documentAnchorDepthLimit = 256;
const fullSha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const sameHistoricalEvidence = (prior, current) => Boolean(prior && current) && ['kind', 'path', 'recordedAtSha', 'renderedSourceSha',
  'supersedes', 'mergeOf', 'changeReason', 'approvalEvidence', ...(prior.sha256 ? ['sha256'] : [])].every(key => same(current[key], prior[key]));
const requiredPages = ['quote-list', 'quote-new', 'quote-detail', 'quote-settings', 'order-list', 'order-detail', 'material', 'login', 'navigation'];
const requiredCapabilities = ['quote', 'commercial-security', 'order', 'material', 'delivery-plan', 'intake', 'production', 'closing'];
const statusDimensions = ['implemented', 'merged', 'isolatedTest', 'humanAcceptance', 'sourceActivation', 'trial18443', 'preview18444'];
const statusValue = (capability, dimension) => dimension.endsWith('18443') || dimension.endsWith('18444') ? capability.environments?.[dimension] : capability[dimension];
const digest = (bytes, kind) => createHash('sha256').update(kind === 'document' ? bytes.toString('utf8').replaceAll('\r\n', '\n') : bytes).digest('hex');
const safePath = relative => nonempty(relative) && !relative.includes('\\') && !path.posix.isAbsolute(relative)
  && !relative.split('/').some(part => part === '..' || part === '' || part === '.') && !/^[A-Za-z]:/.test(relative);

function repositoryReader(root) {
  const canonicalRoot = realpathSync(root);
  return relative => {
    if (!safePath(relative)) {
      throw new Error('unsafe_repository_path');
    }
    const target = realpathSync(path.resolve(canonicalRoot, relative));
    const distance = path.relative(canonicalRoot, target);
    if (distance.startsWith(`..${path.sep}`) || distance === '..' || path.isAbsolute(distance)) throw new Error('path_escapes_repository');
    return readFileSync(target);
  };
}

export function cssImports(source, entry) {
  const parsed = ts.createSourceFile(entry, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (parsed.parseDiagnostics.length) throw new Error('invalid_css_entry_syntax');
  return parsed.statements.filter(node => ts.isImportDeclaration(node) && !node.importClause
    && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.endsWith('.css')).map(node => node.moduleSpecifier.text).map(specifier =>
    specifier.startsWith('@/') ? specifier.slice(2) : path.posix.normalize(path.posix.join(path.posix.dirname(entry), specifier)));
}

export function isUiPath(file) {
  // Conservative review inputs, including helpers extracted from TSX. Domain-only
  // changes can declare V0; a filename extension must not silently exempt a layout.
  const testOnly = /(^|\/)(__tests__|__fixtures__)\//.test(file) || /\.(test|spec|d)\.[cm]?[jt]sx?$/.test(file);
  return !testOnly && /\.(?:[cm]?[jt]sx?|html?|mdx|css|scss|sass|less|svg|png|jpe?g|gif|avif|webp|woff2?|json)$/.test(file) && /^(app|components|features)\//.test(file)
    || /^public\//.test(file)
    || /^(vite|next|postcss|tailwind)\.config\.[cm]?[jt]s$/.test(file);
}

function serverRouteLiterals(source) {
  const parsed = ts.createSourceFile('quote-authority.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (parsed.parseDiagnostics.length) return null;
  const declarations = parsed.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === 'isServerQuoteRoute');
  if (declarations.length !== 1) return null;
  const body = declarations[0].body;
  if (!body || body.statements.length !== 1 || !ts.isReturnStatement(body.statements[0])) return null;
  const call = body.statements[0].expression;
  if (!call || !ts.isCallExpression(call) || call.arguments.length !== 1 || !ts.isIdentifier(call.arguments[0])
    || call.arguments[0].text !== 'path' || !ts.isPropertyAccessExpression(call.expression)
    || call.expression.name.text !== 'includes' || !ts.isArrayLiteralExpression(call.expression.expression)) return null;
  const elements = call.expression.expression.elements;
  return elements.every(ts.isStringLiteral) ? elements.map(node => node.text) : null;
}

/** Read-only source/evidence contract. This is not a browser pixel or deployment test. */
export function validateBaseline({ root, manifest, expectedBaseSha, changedPaths = [], hasCommit = () => false,
  readBlob = () => null, isAncestor = () => false, readCommitParents = () => [], readMergeCommits = () => null,
  checkedHead, historyBaseSha = expectedBaseSha ?? manifest?.baselineSha, previousManifest }) {
  const errors = [];
  const fail = (code, detail) => errors.push({ code, detail });
  const read = repositoryReader(root);
  const checkPath = relative => {
    try { return read(relative); } catch { fail('EVIDENCE_PATH', String(relative)); return null; }
  };
  const checkSha = (value, label) => {
    if (!fullSha(value) || !hasCommit(value)) fail('SOURCE_SHA', label);
  };
  if (!manifest || manifest.schemaVersion !== 2 || manifest.repository !== 'clearisok/zhixu-erp') {
    return [{ code: 'MANIFEST_SCHEMA', detail: 'Expected release baseline v2 for clearisok/zhixu-erp' }];
  }
  checkSha(manifest.baselineSha, 'baselineSha');
  if (expectedBaseSha !== undefined && (!fullSha(expectedBaseSha) || manifest.baselineSha !== expectedBaseSha)) fail('BASE_SHA_MISMATCH', 'Reconcile the snapshot against the actual PR base; do not copy an old baseline.');
  if (!nonempty(manifest.verifiedAt) || Number.isNaN(Date.parse(manifest.verifiedAt)) || !nonempty(manifest.owner)) fail('MANIFEST_METADATA', 'verifiedAt and owner required');

  const evidence = new Map();
  const historicalHashes = new Map();
  const priorEvidence = new Map((previousManifest?.evidence ?? []).map(item => [item.id, item]));
  const priorDocumentPaths = new Set([...priorEvidence.values()].filter(item => item.kind === 'document').map(item => item.path));
  if (!previousManifest || ![1, 2].includes(previousManifest.schemaVersion)) fail('HISTORY_REQUIRED', 'A Git-loaded prior manifest is required.');
  const superseded = new Set();
  const revisions = new Map((manifest.evidence ?? []).map(item => [item.id, item]));
  const successor = new Map();
  const candidates = new Map();
  for (const item of manifest.evidence ?? []) {
    if (!nonempty(item.id) || candidates.has(item.id)) fail('EVIDENCE_ID', String(item.id));
    candidates.set(item.id, item);
  }
  const parentsOf = item => Array.isArray(item.mergeOf) ? item.mergeOf : item.supersedes ? [item.supersedes] : [];
  // Every branch must reach actual PR-base evidence, or a proven committed
  // checkpoint for a document path first frozen after that base. A merge node
  // never excuses an orphan, overwritten intermediate or cycle.
  const actualAnchor = { base: historyBaseSha, head: checkedHead, ids: priorEvidence, paths: priorDocumentPaths, imports: true };
  const anchoredRevision = (item, context = actualAnchor) => {
    if (context.sourceIds && !same(context.sourceIds.get(item.id), item)) return false;
    const importedRoot = current => context.sourceIds && !parentsOf(current).length && current.supersedes === undefined && current.mergeOf === undefined
      && !context.paths.has(current.path) && isAncestor(context.base, current.recordedAtSha) && isAncestor(current.recordedAtSha, context.head);
    if (importedRoot(item)) return true;
    const needsOwnCheckpoint = current => current.kind === 'document'
      && !context.paths.has(current.path) && current.mergeOf === undefined;
    const visit = (current, visited) => {
      if (!current || current.kind !== item.kind || current.path !== item.path || visited.has(current.id)) return false;
      if (context.sourceIds && !same(context.sourceIds.get(current.id), current)) return false;
      // Existing history validation below owns field compatibility, including
      // v1's permitted addition of a verified document hash. Imported v2 source
      // membership above remains an exact object comparison.
      if (sameHistoricalEvidence(context.ids.get(current.id), current)) return true;
      if (importedRoot(current)) return true;
      // A later ordinary revision cannot borrow an earlier revision's valid
      // checkpoint when its own immediate-parent witness is absent or invalid.
      if (needsOwnCheckpoint(current)) return committedDocumentAnchor(current, context)
        || context.imports && Boolean(importedDocumentAnchor(current, context));
      const parents = parentsOf(current);
      const next = new Set(visited).add(current.id);
      return parents.length > 0 && parents.every(id => visit(revisions.get(id), next));
    };
    if (needsOwnCheckpoint(item)) return committedDocumentAnchor(item, context)
      || context.imports && Boolean(importedDocumentAnchor(item, context));
    const parents = parentsOf(item);
    return parents.length > 0 ? parents.every(id => visit(revisions.get(id), new Set([item.id])))
      : !context.paths.has(item.path) && isAncestor(context.base, item.recordedAtSha) && isAncestor(item.recordedAtSha, context.head);
  };
  // Screenshot replacements keep distinct paths, so they use the original
  // single-predecessor anchor/cycle rule rather than the document path DAG.
  const anchoredScreenshotRevision = item => {
    const visited = new Set();
    let current = item;
    while (current) {
      if (visited.has(current.id)) return false;
      visited.add(current.id);
      if (priorEvidence.has(current.id)) return true;
      current = current.supersedes ? revisions.get(current.supersedes) : undefined;
    }
    return false;
  };
  const parentManifests = new Map();
  let parentBytes = 0;
  const parentManifest = sha => {
    if (parentManifests.has(sha)) return parentManifests.get(sha);
    const result = { valid: false, ids: new Map(), changed: [], limit: false, baselineSha: null };
    if (parentBytes >= integrationManifestBytes) {
      result.limit = true; parentManifests.set(sha, result); return result;
    }
    let bytes, parsed;
    try { bytes = readBlob(sha, manifestPath); } catch { /* Missing history is never an empty manifest. */ }
    if (Buffer.isBuffer(bytes)) {
      parentBytes += bytes.length;
      if (parentBytes > integrationManifestBytes) result.limit = true;
      else try { parsed = JSON.parse(bytes.toString('utf8')); } catch { /* Fail closed below. */ }
    }
    if (parsed?.schemaVersion === 2 && parsed.repository === manifest.repository && Array.isArray(parsed.evidence)) {
      result.valid = true;
      result.baselineSha = parsed.baselineSha;
      for (const old of parsed.evidence) {
        if (!old || typeof old !== 'object' || Array.isArray(old)) { result.changed.push('invalid-parent-record'); continue; }
        if (!nonempty(old.id) || result.ids.has(old.id) || !same(revisions.get(old.id), old)) result.changed.push(String(old.id));
        result.ids.set(old.id, old);
      }
    }
    parentManifests.set(sha, result);
    return result;
  };
  const reportedHistory = new Set();
  const historyFailure = (code, detail) => {
    const key = `${code}:${detail}`;
    if (!reportedHistory.has(key)) { fail(code, detail); reportedHistory.add(key); }
  };
  const retainParentHistory = (parents, prefix, label) => {
    let valid = true;
    for (const sha of parents) {
      const history = parentManifest(sha);
      if (history.limit) historyFailure('EVIDENCE_INTEGRATION_LIMIT', 'parent_manifest_bytes');
      if (!history.valid) { historyFailure(`${prefix}_HISTORY`, label); valid = false; }
      for (const id of history.changed) { historyFailure(`${prefix}_HISTORY_CHANGED`, id); valid = false; }
    }
    return valid;
  };
  const committedDocumentAnchors = new Map();
  function committedDocumentAnchor(item, context = actualAnchor) {
    const cacheKey = `${context.base}:${context.head}:${item.id}`;
    if (committedDocumentAnchors.has(cacheKey)) return committedDocumentAnchors.get(cacheKey);
    committedDocumentAnchors.set(cacheKey, false);
    // A path first frozen after the actual PR base has no base evidence ID to
    // reach. Its next linear revision must prove that its predecessor and the
    // complete frozen lineage already exist in the source commit's immediate
    // Git parent. A caller-owned root, sibling branch, merge declaration or
    // rewritten intermediate cannot substitute for that committed checkpoint.
    if (item.kind !== 'document' || context.paths.has(item.path) || item.mergeOf !== undefined
      || !nonempty(item.supersedes) || !fullSha(item.recordedAtSha)
      || context.sourceIds && !same(context.sourceIds.get(item.id), item)
      || !isAncestor(context.base, item.recordedAtSha) || !isAncestor(item.recordedAtSha, context.head)) return false;
    let parents;
    try { parents = readCommitParents(item.recordedAtSha); } catch { return false; }
    if (!Array.isArray(parents) || parents.length !== 1 || !fullSha(parents[0]) || parents[0] === item.recordedAtSha
      || !isAncestor(context.base, parents[0])) return false;
    const history = parentManifest(parents[0]);
    if (!history.valid || history.limit || history.changed.length || history.ids.has(item.id)) return false;
    const lineageHeights = new Map(), lineageNodes = new Set([item.id]);
    const lineage = (current, visited, currentContext = context) => {
      if (!current || current.kind !== 'document' || current.path !== item.path || visited.has(current.id)
        || visited.size >= documentAnchorDepthLimit) return 0;
      if (!lineageNodes.has(current.id) && lineageNodes.size >= documentAnchorDepthLimit) return 0;
      lineageNodes.add(current.id);
      if (!same(history.ids.get(current.id), current) || !fullSha(current.recordedAtSha)) return 0;
      if (!isAncestor(currentContext.base, current.recordedAtSha)) {
        const imported = currentContext.imports && importedDocumentAnchor(current, currentContext);
        if (!imported) return 0;
        currentContext = imported;
      }
      if (currentContext.sourceIds && !same(currentContext.sourceIds.get(current.id), current)) return 0;
      const lineageKey = `${currentContext.base}:${currentContext.head}:${current.id}`;
      const cachedHeight = lineageHeights.get(lineageKey);
      if (cachedHeight !== undefined) return visited.size + cachedHeight <= documentAnchorDepthLimit ? cachedHeight : 0;
      if (!isAncestor(current.recordedAtSha, parents[0])) return 0;
      const predecessors = parentsOf(current);
      if (!predecessors.length) {
        if (current.supersedes !== undefined || current.mergeOf !== undefined) return 0;
        lineageHeights.set(lineageKey, 1); return 1;
      }
      const next = new Set(visited).add(current.id);
      let height = 1;
      for (const id of predecessors) {
        const predecessorHeight = lineage(revisions.get(id), next, currentContext);
        if (!predecessorHeight) return 0;
        height = Math.max(height, predecessorHeight + 1);
      }
      if (visited.size + height > documentAnchorDepthLimit) return 0;
      lineageHeights.set(lineageKey, height); return height;
    };
    const valid = lineage(revisions.get(item.supersedes), new Set([item.id])) > 0;
    committedDocumentAnchors.set(cacheKey, valid);
    return valid;
  }
  // Inspect the actual Git integration corridor, independently of which
  // recordedAt a document author chooses (or whether a new record exists).
  const integrations = new Map();
  let mergeCommits;
  try { mergeCommits = readMergeCommits(historyBaseSha, checkedHead); } catch { /* Fail closed below. */ }
  if (!fullSha(historyBaseSha) || !fullSha(checkedHead) || !isAncestor(historyBaseSha, checkedHead)) {
    fail('EVIDENCE_INTEGRATION_ANCESTRY', 'actual base must be in checked head');
  }
  if (!Array.isArray(mergeCommits)) fail('EVIDENCE_INTEGRATION_HISTORY', 'actual merge corridor unavailable');
  else if (mergeCommits.length > integrationMergeLimit) fail('EVIDENCE_INTEGRATION_LIMIT', 'merge_count');
  else for (const sha of mergeCommits) {
    if (!fullSha(sha) || !hasCommit(sha) || integrations.has(sha) || sha === historyBaseSha
      || !isAncestor(historyBaseSha, sha) || !isAncestor(sha, checkedHead)) {
      fail('EVIDENCE_INTEGRATION_COMMIT', String(sha)); continue;
    }
    let parents;
    try { parents = readCommitParents(sha); } catch { /* Fail closed below. */ }
    if (Array.isArray(parents) && parents.length > integrationParentLimit) {
      fail('EVIDENCE_INTEGRATION_LIMIT', 'parent_count'); continue;
    }
    if (!Array.isArray(parents) || parents.length < 2 || new Set(parents).size !== parents.length
      || parents.some(parent => !fullSha(parent) || !hasCommit(parent))
      || !parents.some(parent => isAncestor(historyBaseSha, parent))) {
      fail('EVIDENCE_INTEGRATION_COMMIT', String(sha)); continue;
    }
    if (parents.some(parent => parent === sha || !isAncestor(parent, sha))) {
      fail('EVIDENCE_INTEGRATION_COMMIT', sha); continue;
    }
    const valid = retainParentHistory(parents, 'EVIDENCE_INTEGRATION', sha);
    integrations.set(sha, { parents, valid });
  }
  const reachesRevision = (witness, id) => {
    const pending = [...parentsOf(witness)], visited = new Set();
    while (pending.length) {
      const next = pending.pop();
      if (next === id) return true;
      if (visited.has(next)) continue;
      visited.add(next);
      const ancestor = candidates.get(next);
      if (ancestor?.kind === witness.kind && ancestor.path === witness.path) pending.push(...parentsOf(ancestor));
    }
    return false;
  };
  const importedAnchors = new Map();
  const contextualIntegrations = new Map();
  function contextualIntegration(witness, context) {
    if (context === actualAnchor) return integrations.get(witness.recordedAtSha);
    // A nested witness must already be frozen in the exact imported source.
    // Current caller-owned evidence cannot invent a merge in that old history.
    if (!context.sourceIds || !same(context.sourceIds.get(witness.id), witness)) return null;
    const key = `${context.base}:${context.head}:${witness.recordedAtSha}`;
    if (contextualIntegrations.has(key)) return contextualIntegrations.get(key);
    if (integrations.size + contextualIntegrations.size >= integrationMergeLimit) {
      historyFailure('EVIDENCE_INTEGRATION_LIMIT', 'nested_merge_count'); return null;
    }
    contextualIntegrations.set(key, null);
    const sha = witness.recordedAtSha;
    if (!fullSha(sha) || !hasCommit(sha) || sha === context.base
      || !isAncestor(context.base, sha) || !isAncestor(sha, context.head)) return null;
    let parents;
    try { parents = readCommitParents(sha); } catch { return null; }
    if (Array.isArray(parents) && parents.length > integrationParentLimit) {
      historyFailure('EVIDENCE_INTEGRATION_LIMIT', 'parent_count'); return null;
    }
    if (!Array.isArray(parents) || parents.length !== 2 || new Set(parents).size !== 2
      || !parents.includes(context.base) || parents.some(parent => !fullSha(parent) || !hasCommit(parent)
        || parent === sha || !isAncestor(parent, sha))) return null;
    const value = { parents, valid: retainParentHistory(parents, 'EVIDENCE_INTEGRATION', sha) };
    contextualIntegrations.set(key, value);
    return value;
  }
  function importedDocumentAnchor(item, anchor = actualAnchor) {
    const key = `${anchor.base}:${anchor.head}:${item.id}`;
    if (importedAnchors.has(key)) return importedAnchors.get(key);
    importedAnchors.set(key, null); // Active recursion/cycles fail closed per exact source context.
    if (anchor.sourceIds && !same(anchor.sourceIds.get(item.id), item)) return null;
    if ((anchor.importDepth ?? 0) >= documentAnchorDepthLimit) {
      historyFailure('EVIDENCE_INTEGRATION_LIMIT', 'import_depth'); return null;
    }
    for (const witness of anchor.sourceIds?.values() ?? candidates.values()) {
      if (witness.kind !== 'document' || witness.path !== item.path || witness.mergeOf !== undefined
        || !nonempty(witness.supersedes) || witness.id !== item.id && !reachesRevision(witness, item.id)) continue;
      const integration = contextualIntegration(witness, anchor);
      if (!integration?.valid || integration.parents.length !== 2 || !integration.parents.includes(anchor.base)) continue;
      const source = integration.parents.find(sha => sha !== anchor.base);
      if (isAncestor(anchor.base, source) || isAncestor(source, anchor.base)
        || !isAncestor(witness.recordedAtSha, anchor.head)) continue;
      const mainHistory = parentManifest(anchor.base), sourceHistory = parentManifest(source), oldBase = sourceHistory.baselineSha;
      if (!mainHistory.valid || mainHistory.changed.length || mainHistory.limit || !sourceHistory.valid || sourceHistory.changed.length || sourceHistory.limit
        || !fullSha(oldBase) || mainHistory.baselineSha !== oldBase || !hasCommit(oldBase)
        || !isAncestor(oldBase, anchor.base) || !isAncestor(oldBase, source)) continue;
      const oldHistory = parentManifest(oldBase);
      if (!oldHistory.valid || oldHistory.changed.length || oldHistory.limit) continue;
      const context = { base: oldBase, head: source, ids: oldHistory.ids,
        paths: new Set([...oldHistory.ids.values()].filter(row => row.kind === 'document').map(row => row.path)),
        imports: true, sourceIds: sourceHistory.ids, importDepth: (anchor.importDepth ?? 0) + 1 };
      const predecessor = revisions.get(witness.supersedes);
      // H may only import the exact source leaf. Older revisions still prove
      // their own original immediate-parent checkpoints in the shared old base.
      if (!predecessor || !same(sourceHistory.ids.get(predecessor.id), predecessor)
        || [...sourceHistory.ids.values()].some(row => row.kind === 'document' && row.path === item.path && parentsOf(row).includes(predecessor.id))) continue;
      const imported = witness.id === item.id ? predecessor : item;
      if (!same(sourceHistory.ids.get(imported.id), imported) || !isAncestor(imported.recordedAtSha, source)
        || !anchoredRevision(imported, context)) continue;
      importedAnchors.set(key, context); return context;
    }
    return null;
  }
  const hasForwardWitness = item => {
    for (const witness of candidates.values()) {
      if (witness.id === item.id || witness.kind !== 'document' || witness.path !== item.path || !reachesRevision(witness, item.id)) continue;
      const integration = integrations.get(witness.recordedAtSha);
      if (!integration?.valid || integration.parents.length !== 2 || !integration.parents.includes(historyBaseSha)) continue;
      const source = integration.parents.find(sha => sha !== historyBaseSha);
      if (isAncestor(historyBaseSha, source) || isAncestor(source, historyBaseSha)
        || !isAncestor(item.recordedAtSha, source) || !isAncestor(witness.recordedAtSha, checkedHead)) continue;
      if (same(parentManifest(source).ids.get(item.id), item)) return true;
    }
    return false;
  };
  const verifyMergeCheckpoint = (item, predecessors) => {
    let gitParents;
    try { gitParents = readCommitParents(item.recordedAtSha); } catch { /* Fail closed below. */ }
    if (Array.isArray(gitParents) && gitParents.length > integrationParentLimit) {
      fail('EVIDENCE_INTEGRATION_LIMIT', 'parent_count'); return;
    }
    if (!Array.isArray(gitParents) || gitParents.length < 2 || new Set(gitParents).size !== gitParents.length
      || gitParents.some(sha => !fullSha(sha) || !hasCommit(sha))) {
      fail('EVIDENCE_MERGE_COMMIT', item.id); return;
    }
    // Two genuine parent branches must each contribute a predecessor that the
    // other parent branches do not already contain. An unrelated old merge or
    // a later ordinary checkpoint cannot impersonate this integration.
    const contributingBranches = gitParents.filter((sha, index) => predecessors.some(old =>
      isAncestor(old.recordedAtSha, sha) && !gitParents.some((other, otherIndex) =>
        index !== otherIndex && isAncestor(old.recordedAtSha, other))));
    if (contributingBranches.length < 2 || predecessors.some(old =>
      !gitParents.some(sha => isAncestor(old.recordedAtSha, sha)))) fail('EVIDENCE_MERGE_COMMIT', item.id);
    // Preserve evidence from the actual merged parents as well as main. These
    // side-branch records may not have reached main yet, but are still history.
    retainParentHistory(gitParents, 'EVIDENCE_MERGE', item.id);
  };
  for (const item of candidates.values()) {
    const merging = item.mergeOf !== undefined;
    const parents = parentsOf(item);
    if (merging && (item.kind !== 'document' || item.supersedes !== undefined || !Array.isArray(item.mergeOf)
      || parents.length < 2 || new Set(parents).size !== parents.length || parents.some(id => !nonempty(id) || id === item.id))) {
      fail('EVIDENCE_REVISION', String(item.id));
      continue;
    }
    if (!parents.length) continue;
    const predecessors = parents.map(id => revisions.get(id));
    if (!nonempty(item.changeReason) || predecessors.some(old => !old || old.kind !== item.kind
      || (item.kind === 'document' ? old.path !== item.path || old.recordedAtSha === item.recordedAtSha : old.path === item.path))) {
      fail('EVIDENCE_REVISION', String(item.id));
      if (item.kind === 'document' && !priorEvidence.has(item.id) && !anchoredRevision(item)) fail('EVIDENCE_REVISION_ANCHOR', item.id);
      continue;
    }
    if (item.kind === 'screenshot' && !anchoredScreenshotRevision(item)) {
      fail('EVIDENCE_REVISION', String(item.id)); continue;
    }
    for (const parent of parents) {
      if (!successor.has(parent)) successor.set(parent, new Set());
      if (item.kind !== 'document' && successor.get(parent).size) fail('EVIDENCE_REVISION', String(item.id));
      successor.get(parent).add(item.id);
    }
    if (item.kind === 'document') {
      if (!anchoredRevision(item)) {
        fail('EVIDENCE_REVISION', String(item.id)); fail('EVIDENCE_REVISION_ANCHOR', item.id); continue;
      }
      if (!priorEvidence.has(item.id)) {
        if ((!isAncestor(manifest.baselineSha, item.recordedAtSha) && !hasForwardWitness(item)) || !isAncestor(item.recordedAtSha, checkedHead)
          || predecessors.some(old => !isAncestor(old.recordedAtSha, item.recordedAtSha))) fail('EVIDENCE_REVISION_ANCESTRY', item.id);
        if (merging) {
          if (predecessors.some((old, index) => predecessors.some((other, otherIndex) => index !== otherIndex
            && isAncestor(old.recordedAtSha, other.recordedAtSha)))) fail('EVIDENCE_MERGE_REDUNDANT', item.id);
          verifyMergeCheckpoint(item, predecessors);
        }
      }
      for (const parent of parents) superseded.add(parent);
    }
  }
  const leaves = new Map();
  const unclosedPaths = new Set();
  for (const item of candidates.values()) if (item.kind === 'document' && !superseded.has(item.id)) {
    if (leaves.has(item.path)) { fail('EVIDENCE_REVISION_LEAF', item.path); unclosedPaths.add(item.path); }
    leaves.set(item.path, item.id);
  }
  for (const [parent, children] of successor) if (children.size > 1 && unclosedPaths.has(revisions.get(parent)?.path)) fail('EVIDENCE_REVISION', parent);
  for (const item of manifest.evidence ?? []) {
    if (!nonempty(item.id) || evidence.has(item.id)) fail('EVIDENCE_ID', String(item.id));
    evidence.set(item.id, item);
    const bytes = checkPath(item.path);
    checkSha(item.recordedAtSha, `evidence:${item.id}`);
    let historical;
    try { historical = fullSha(item.recordedAtSha) && safePath(item.path) ? readBlob(item.recordedAtSha, item.path) : null; } catch { /* Fail closed. */ }
    if (!Buffer.isBuffer(historical)) fail('EVIDENCE_BLOB', String(item.id));
    else {
      const hash = digest(historical, item.kind);
      historicalHashes.set(item.id, hash);
      if (hash !== item.sha256) fail('EVIDENCE_BLOB_HASH', String(item.id));
      if (bytes && !superseded.has(item.id) && digest(bytes, item.kind) !== hash) fail('EVIDENCE_WORKTREE_DRIFT', String(item.id));
    }
    if (!/^[0-9a-f]{64}$/.test(item.sha256 ?? '')) fail('EVIDENCE_HASH', String(item.id));
    if (item.kind === 'screenshot') {
      checkSha(item.renderedSourceSha, `rendered:${item.id}`);
      if (!/^[0-9a-f]{64}$/.test(item.sha256 ?? '') || bytes && createHash('sha256').update(bytes).digest('hex') !== item.sha256) fail('SCREENSHOT_HASH', String(item.id));
      if (bytes && !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) fail('SCREENSHOT_FORMAT', String(item.id));
    } else if (item.kind !== 'document') fail('EVIDENCE_KIND', String(item.id));
  }
  for (const [id, prior] of priorEvidence) {
    const current = evidence.get(id);
    if (!sameHistoricalEvidence(prior, current)) fail('EVIDENCE_HISTORY_CHANGED', id);
  }
  for (const item of evidence.values()) {
    if (item.kind === 'screenshot' && !priorEvidence.has(item.id)
      && (!nonempty(item.changeReason) || evidence.get(item.approvalEvidence)?.kind !== 'document')) fail('SCREENSHOT_APPROVAL', item.id);
  }
  const refs = (items, label) => {
    if (!Array.isArray(items) || items.length === 0) { fail('EVIDENCE_REQUIRED', label); return; }
    for (const id of items) if (!evidence.has(id)) fail('EVIDENCE_REFERENCE', `${label}:${id}`);
  };

  const pages = new Map();
  for (const page of manifest.pages ?? []) {
    if (!nonempty(page.id) || pages.has(page.id)) fail('PAGE_ID', String(page.id));
    pages.set(page.id, page);
    if (!nonempty(page.route) || !page.route.startsWith('/') || !nonempty(page.acceptanceScope)
      || !['approved-history', 'implementation-only'].includes(page.acceptance)) fail('PAGE_CONTRACT', String(page.id));
    checkPath(page.routeFile);
    if (!Array.isArray(page.components) || page.components.length === 0) fail('PAGE_COMPONENT', String(page.id));
    for (const component of page.components ?? []) checkPath(component);
    refs(page.evidence, page.id);
    if (page.acceptance === 'approved-history' && !page.evidence?.some(id => evidence.get(id)?.kind === 'document')) fail('ACCEPTANCE_EVIDENCE', page.id);
  }
  for (const id of requiredPages) if (!pages.has(id)) fail('PAGE_REQUIRED', id);

  const production = manifest.css?.production;
  const entries = [production, ...(manifest.css?.previews ?? [])];
  if (!production || entries.length < 2) fail('CSS_CONTRACT', 'production and preview entries required');
  for (const entry of entries) {
    if (!entry || !Array.isArray(entry.styles)) { fail('CSS_CONTRACT', 'missing entry/styles'); continue; }
    const bytes = checkPath(entry.entry);
    const styles = entry.styles;
    if (styles[0] !== 'app/globals.css' || !styles.includes('app/foundation.css') || new Set(styles).size !== styles.length) fail('FOUNDATION_REQUIRED', String(entry.entry));
    for (const file of styles) checkPath(file);
    if (bytes) {
      try { if (!same(cssImports(bytes.toString('utf8'), entry.entry), styles)) fail('CSS_ENTRY_ORDER', String(entry.entry)); }
      catch { fail('CSS_ENTRY_SYNTAX', String(entry.entry)); }
    }
    if (production?.styles) {
      const shared = styles.filter(file => production.styles.includes(file));
      if (shared.at(-1) !== 'app/foundation.css' || !same(shared, production.styles.filter(file => shared.includes(file)))) fail('CSS_SHARED_ORDER', String(entry.entry));
    }
  }

  const responsive = manifest.responsive;
  if (!responsive || !same(responsive.observedBreakpoints, [600, 1100, 1440]) || responsive.decisionReconciliation !== 'pending-no-behavior-change') fail('RESPONSIVE_CONTRACT', 'Record the existing behavior and unresolved D-023 conflict separately.');
  const responsiveBytes = checkPath('components/foundation/responsive.ts');
  if (responsiveBytes) {
    const source = responsiveBytes.toString('utf8');
    for (const [name, value] of [['MOBILE_WIDTH', 600], ['PRIMARY_WIDTH', 1100], ['WIDE_WIDTH', 1440]]) {
      if (!new RegExp(`export const ${name} = ${value};`).test(source)) fail('RESPONSIVE_DRIFT', name);
    }
  }
  refs(responsive?.evidence, 'responsive');

  const routeSource = checkPath('features/quote-center/authority/quote-authority.ts')?.toString('utf8');
  const actualRoutes = routeSource ? serverRouteLiterals(routeSource) : null;
  if (!actualRoutes || !same(actualRoutes, manifest.serverRoutes)) fail('ROUTE_CAPABILITY_DRIFT', 'Reconcile actual Server allowlist; this check never activates a route.');

  const capabilities = new Map();
  const priorCapabilities = new Map((previousManifest?.capabilities ?? []).map(capability => [capability.id, capability]));
  const priorHashes = new Set();
  for (const item of priorEvidence.values()) {
    try { const blob = readBlob(item.recordedAtSha, item.path); if (Buffer.isBuffer(blob)) priorHashes.add(digest(blob, item.kind)); }
    catch { fail('HISTORY_BLOB', item.id); }
  }
  const novelEvidence = ids => Array.isArray(ids) && ids.some(id => !priorEvidence.has(id)
    && evidence.get(id)?.kind === 'document' && historicalHashes.has(id) && !priorHashes.has(historicalHashes.get(id)));
  for (const capability of manifest.capabilities ?? []) {
    if (!nonempty(capability.id) || capabilities.has(capability.id)) fail('CAPABILITY_ID', String(capability.id));
    capabilities.set(capability.id, capability);
    if (!['yes', 'partial', 'no'].includes(capability.implemented) || typeof capability.merged !== 'boolean'
      || !['passed-historical', 'not-run'].includes(capability.isolatedTest)
      || !['accepted-historical', 'partial', 'not-run', 'unknown'].includes(capability.humanAcceptance)
      || !['active-historical', 'not-connected', 'not-applicable', 'unknown'].includes(capability.sourceActivation)
      || !nonempty(capability.scope)) fail('CAPABILITY_STATUS', String(capability.id));
    for (const environment of ['trial18443', 'preview18444']) {
      if (!['deployed-historical', 'not-deployed', 'not-open', 'unknown'].includes(capability.environments?.[environment])) fail('DEPLOYMENT_STATUS', `${capability.id}:${environment}`);
    }
    refs(capability.evidence, capability.id);
    if (capability.implemented === 'no' && (capability.merged || capability.isolatedTest !== 'not-run'
      || ['accepted-historical', 'partial'].includes(capability.humanAcceptance) || capability.sourceActivation === 'active-historical'
      || Object.values(capability.environments ?? {}).includes('deployed-historical'))) fail('CAPABILITY_OVERCLAIM', capability.id);
    const prior = priorCapabilities.get(capability.id);
    for (const dimension of statusDimensions) {
      const value = statusValue(capability, dimension), claim = capability.statusEvidence?.[dimension];
      if (!claim || claim.value !== value || !nonempty(claim.scope) || !nonempty(claim.assessedAt)
        || Number.isNaN(Date.parse(claim.assessedAt))) { fail('STATUS_EVIDENCE', `${capability.id}:${dimension}`); continue; }
      refs(claim.evidence, `${capability.id}:${dimension}`);
      checkSha(claim.sourceSha, `${capability.id}:${dimension}`);
      if (!Array.isArray(claim.evidence) || !claim.evidence.every(id => evidence.get(id)?.kind === 'document')) fail('STATUS_EVIDENCE_KIND', `${capability.id}:${dimension}`);
      if (!prior || statusValue(prior, dimension) !== value) {
        if (!novelEvidence(claim.evidence)) {
          fail('STATUS_TRANSITION_EVIDENCE', `${capability.id}:${dimension}`);
        }
      }
      if (dimension === 'trial18443' || dimension === 'preview18444') {
        const runtime = manifest.runtimeSnapshots?.find(item => item.id === dimension);
        if (claim.runtimeId !== dimension || claim.sourceSha !== runtime?.sourceSha || claim.imageId !== runtime?.imageId) fail('STATUS_RUNTIME', `${capability.id}:${dimension}`);
      }
      if (dimension === 'sourceActivation' && value === 'active-historical'
        && (!Array.isArray(claim.runtimeIds) || claim.runtimeIds.length === 0
          || claim.runtimeIds.some(id => capability.environments?.[id] !== 'deployed-historical'))) fail('SOURCE_ACTIVATION_EVIDENCE', capability.id);
    }
  }
  for (const id of requiredCapabilities) if (!capabilities.has(id)) fail('CAPABILITY_REQUIRED', id);

  const runtimeIds = new Set();
  for (const runtime of manifest.runtimeSnapshots ?? []) {
    if (runtimeIds.has(runtime.id)) fail('RUNTIME_DUPLICATE', String(runtime.id));
    runtimeIds.add(runtime.id);
    checkSha(runtime.sourceSha, `runtime:${runtime.id}`);
    if (!/^sha256:[0-9a-f]{64}$/.test(runtime.imageId ?? '') || !nonempty(runtime.observedAt) || Number.isNaN(Date.parse(runtime.observedAt))
      || runtime.reverifiedByThisTask !== false || !nonempty(runtime.observationScope)) fail('RUNTIME_SNAPSHOT', String(runtime.id));
    refs(runtime.evidence, runtime.id);
    const prior = previousManifest?.runtimeSnapshots?.find(item => item.id === runtime.id);
    if ((!prior || prior.sourceSha !== runtime.sourceSha || prior.imageId !== runtime.imageId) && !novelEvidence(runtime.evidence)) fail('RUNTIME_TRANSITION_EVIDENCE', String(runtime.id));
  }
  for (const id of ['trial18443', 'preview18444']) if (!runtimeIds.has(id)) fail('RUNTIME_REQUIRED', id);
  for (const document of ['docs/CURRENT_STATE.md', 'docs/AI_HANDOFF.md', 'docs/PROJECT_INDEX.md']) {
    const body = checkPath(document)?.toString('utf8');
    if (!nonempty(body) || !body.includes(manifest.baselineSha)) fail('STATE_BASELINE_DRIFT', document);
  }

  const uiChanges = changedPaths.filter(isUiPath);
  const covered = new Set();
  const records = changedPaths.filter(file => /^docs\/release\/ui-changes\/[^/]+\.json$/.test(file));
  for (const recordPath of records) {
    let record;
    try { record = JSON.parse(read(recordPath).toString('utf8')); } catch { fail('UI_CHANGE_RECORD', recordPath); continue; }
    if (record.baselineSha !== manifest.baselineSha || !['V0', 'V1', 'V2', 'V3'].includes(record.level)
      || !nonempty(record.visibleDifference) || !Array.isArray(record.paths) || record.paths.length === 0
      || !Array.isArray(record.pages) || record.pages.length === 0) { fail('UI_CHANGE_RECORD', recordPath); continue; }
    for (const id of record.pages) if (!pages.has(id)) fail('UI_CHANGE_PAGE', `${recordPath}:${id}`);
    if (record.level === 'V0' && record.visibleDifference !== 'none') fail('UI_CHANGE_LEVEL', recordPath);
    if (!Array.isArray(record.evidence) || record.evidence.length === 0) fail('UI_CHANGE_EVIDENCE', recordPath);
    for (const file of record.evidence ?? []) checkPath(file);
    if (['V2', 'V3'].includes(record.level)) {
      if (record.approval?.status !== 'user-approved' || !nonempty(record.approval?.reference)) fail('UI_APPROVAL_REQUIRED', recordPath);
      else checkPath(record.approval.reference);
    }
    for (const file of record.paths) {
      if (!uiChanges.includes(file)) fail('UI_CHANGE_PATH', `${recordPath}:${file}`);
      covered.add(file);
    }
  }
  for (const file of uiChanges) if (!covered.has(file)) fail('UI_CHANGE_UNDECLARED', file);
  return errors;
}

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 15000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git_read_failed:${args[0]}`);
  return result.stdout.trim();
}

export function readEvidenceBlob(root, sha, file) {
  if (!fullSha(sha) || !safePath(file)) throw new Error('invalid_evidence_blob_identity');
  const result = spawnSync('git', ['show', `${sha}:${file}`], { cwd: root, timeout: 15000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error('evidence_blob_unavailable');
  return result.stdout;
}

/** Bulk fixture input only: actual Git objects, with no text conversion or filters. */
export function readEvidenceBlobs(root, records) {
  if (!Array.isArray(records) || records.length > 4096) throw new Error('evidence_batch_limit');
  const requested = new Map();
  for (const item of records) {
    if (!fullSha(item?.recordedAtSha) || !safePath(item?.path) || /[\r\n\0]/.test(item.path)) {
      throw new Error('invalid_evidence_blob_identity');
    }
    const key = `${item.recordedAtSha}:${item.path}`;
    requested.set(key, null);
  }
  if (!requested.size) return requested;
  const input = [...requested.keys()].join('\n') + '\n';
  if (Buffer.byteLength(input) > 1024 * 1024) throw new Error('evidence_batch_limit');
  const metadata = spawnSync('git', ['cat-file', '--batch-check'], {
    cwd: root, input, windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024,
  });
  if (metadata.status !== 0 || !metadata.stdout?.toString('utf8').endsWith('\n')) throw new Error('evidence_blob_unavailable');
  const rows = metadata.stdout.toString('utf8').slice(0, -1).split('\n');
  if (rows.length !== requested.size) throw new Error('evidence_blob_unavailable');
  const identities = new Map(), objects = new Map();
  let total = 0;
  for (const [index, key] of [...requested.keys()].entries()) {
    const match = /^([0-9a-f]{40}) blob (0|[1-9][0-9]*)$/.exec(rows[index]);
    if (!match) throw new Error('evidence_blob_unavailable');
    const size = Number(match[2]);
    if (!Number.isSafeInteger(size) || size > 16 * 1024 * 1024) throw new Error('evidence_batch_limit');
    if (!objects.has(match[1])) {
      total += size;
      if (total > 64 * 1024 * 1024) throw new Error('evidence_batch_limit');
      objects.set(match[1], { size });
    } else if (objects.get(match[1]).size !== size) throw new Error('evidence_blob_unavailable');
    identities.set(key, match[1]);
  }
  const contents = spawnSync('git', ['cat-file', '--batch'], {
    cwd: root, input: [...objects.keys()].join('\n') + '\n', windowsHide: true,
    timeout: 15000, maxBuffer: total + objects.size * 128 + 1,
  });
  if (contents.status !== 0 || !Buffer.isBuffer(contents.stdout)) throw new Error('evidence_blob_unavailable');
  let offset = 0;
  for (const [oid, item] of objects) {
    const end = contents.stdout.indexOf(10, offset);
    if (end < offset || contents.stdout.subarray(offset, end).toString('ascii') !== `${oid} blob ${item.size}`) {
      throw new Error('evidence_blob_unavailable');
    }
    const start = end + 1, next = start + item.size;
    if (next >= contents.stdout.length || contents.stdout[next] !== 10) throw new Error('evidence_blob_unavailable');
    item.bytes = contents.stdout.subarray(start, next);
    offset = next + 1;
  }
  if (offset !== contents.stdout.length) throw new Error('evidence_blob_unavailable');
  return new Map([...identities].map(([key, oid]) => [key, objects.get(oid).bytes]));
}

export function runCheck(root, expectedBaseSha) {
  const manifest = JSON.parse(repositoryReader(root)(manifestPath).toString('utf8'));
  if (!fullSha(manifest.baselineSha)) throw new Error('invalid_baseline_sha');
  // Local/default inspection compares working changes with HEAD. PR CI supplies
  // its real base explicitly, including after squash merges/deleted PR branches.
  const base = expectedBaseSha ?? git(root, ['rev-parse', 'HEAD']);
  if (!fullSha(base)) throw new Error('invalid_base_sha');
  git(root, ['merge-base', '--is-ancestor', base, 'HEAD']);
  const historySha = git(root, ['ls-tree', base, '--', manifestPath]) ? base : initialReviewSha;
  git(root, ['merge-base', '--is-ancestor', historySha, 'HEAD']);
  const previousManifest = JSON.parse(readEvidenceBlob(root, historySha, manifestPath).toString('utf8'));
  const changedPaths = [...new Set([
    ...git(root, ['diff', '--no-ext-diff', '--no-textconv', '--name-only', '--no-renames', '-z', base, '--']).split('\0'),
    ...git(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0'),
  ].filter(Boolean))];
  const commitCache = new Map();
  const blobCache = new Map();
  const ancestryCache = new Map();
  const parentCache = new Map();
  const errors = validateBaseline({ root, manifest, expectedBaseSha, changedPaths, previousManifest, historyBaseSha:base, checkedHead:git(root,['rev-parse','HEAD']),
    readMergeCommits: (ancestor, descendant) => git(root, ['rev-list', '--ancestry-path', '--min-parents=2',
      `--max-count=${integrationMergeLimit + 1}`, `${ancestor}..${descendant}`]).split('\n').filter(Boolean),
    isAncestor: (ancestor, descendant) => {
      const key = `${ancestor}:${descendant}`;
      if (!ancestryCache.has(key)) {
        try { git(root, ['merge-base', '--is-ancestor', ancestor, descendant]); ancestryCache.set(key, true); }
        catch { ancestryCache.set(key, false); }
      }
      return ancestryCache.get(key);
    },
    readBlob: (sha, file) => {
      const key = `${sha}:${file}`;
      if (!blobCache.has(key)) blobCache.set(key, readEvidenceBlob(root, sha, file));
      return blobCache.get(key);
    },
    readCommitParents: sha => {
      if (!parentCache.has(sha)) {
        const [identity, ...parents] = git(root, ['rev-list', '--parents', '-n', '1', sha]).split(' ');
        if (identity !== sha || parents.some(parent => !fullSha(parent))) throw new Error('invalid_commit_parents');
        parentCache.set(sha, parents);
      }
      return parentCache.get(sha);
    },
    hasCommit: sha => {
      if (!commitCache.has(sha)) {
        try { git(root, ['cat-file', '-e', `${sha}^{commit}`]); commitCache.set(sha, true); }
        catch { commitCache.set(sha, false); }
      }
      return commitCache.get(sha);
    } });
  return { status: errors.length ? 'FAIL' : 'PASS', baselineSha: manifest.baselineSha, checkedHead: git(root, ['rev-parse', 'HEAD']),
    historySha, pages: manifest.pages?.length, capabilities: manifest.capabilities?.length, changedUiFiles: changedPaths.filter(isUiPath).length,
    scope: 'source/evidence guard only; no browser, runtime, database or user acceptance claim', errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 0 && !(args.length === 2 && args[0] === '--base-sha' && fullSha(args[1]))) throw new Error('usage: node scripts/check-release-baseline.mjs [--base-sha <40-character-sha>]');
    const root = process.cwd();
    if (!existsSync(path.join(root, manifestPath))) throw new Error('run_from_repository_root');
    const result = runCheck(root, args[1]);
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.errors.length ? 1 : 0;
  } catch (error) {
    console.error(JSON.stringify({ status: 'FAIL', error: error.message }));
    process.exitCode = 1;
  }
}
