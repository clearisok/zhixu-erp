/** Stream into the existing app container with `node --input-type=module`.
 * Diagnostic process only: no listener, application startup, Worker, upstream
 * HTTP, migrations, configuration changes, or writes. Output excludes identities,
 * query parameters, credentials, source contents, and order records.
 */
import pg from 'pg';
import { performance } from 'node:perf_hooks';
import { Session } from 'node:inspector';
import { createHash } from 'node:crypto';
import { loadServerConfig } from '/app/dist/server/server/config.js';
import { listSalesOrders } from '/app/dist/server/server/sales-orders/repository.js';
import { permissionsForUser } from '/app/dist/server/server/auth/permissions.js';
import { sourceReadConfig } from '/app/dist/server/server/ainuoke-source/reader.js';
import { createConfiguredMaterialPorts } from '/app/dist/server/server/ainuoke-source/configured-material-reader.js';
import { attachOrderAlerts } from '/app/dist/server/server/sales-orders/order-alerts.js';

const expectedCommit = '190e452deae52f264474308458f83a41d5fe2d6e';
if (process.env.ZHIXU_GIT_COMMIT !== expectedCommit) throw new Error('unexpected_business_build');
const config = loadServerConfig();
const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 1,
  connectionTimeoutMillis: 5_000,
  application_name: 'order-perf-readonly-192',
  options: '-c default_transaction_read_only=on -c statement_timeout=8000 -c lock_timeout=500 -c idle_in_transaction_session_timeout=10000',
});
const output = { at: new Date().toISOString(), businessCommit: expectedCommit,
  diagnosticOnly: true, applicationPoolMax: config.databasePoolMax,
  stages: [], queryGroups: [], connectionAcquisitions: [], profile: [] };
let stage = 'setup';
const groups = new Map();
const deadline = setTimeout(() => {
  console.log(JSON.stringify({ timedOut: true, partial: output }));
  process.exit(2); // socket close rolls back this diagnostic's read transaction
}, 30_000);
deadline.unref();

// Observe only this diagnostic's own connections; do not attach to the live app.
pool.on('connect', connection => {
  const originalQuery = connection.query;
  connection.query = function (...args) {
    const sql = typeof args[0] === 'string' ? args[0] : args[0].text;
    const sqlId = createHash('sha256').update(sql).digest('hex').slice(0, 16);
    const relation = /\b(?:FROM|JOIN)\s+([a-z_]+)/iu.exec(sql)?.[1] ?? 'transaction_or_capability';
    const key = `${stage}:${sqlId}`;
    const record = groups.get(key) ?? { stage, sqlId, relation, calls: 0, rows: 0, totalMs: 0, maxMs: 0, parameterDigests: new Set() };
    groups.set(key, record);
    const values = Array.isArray(args[1]) ? args[1] : args[0]?.values ?? [];
    record.parameterDigests.add(createHash('sha256').update(JSON.stringify(values)).digest('hex'));
    const start = performance.now();
    const done = result => {
      const ms = performance.now() - start;
      record.calls++; record.rows += result?.rowCount ?? 0;
      record.totalMs += ms; record.maxMs = Math.max(record.maxMs, ms);
    };
    const callback = typeof args.at(-1) === 'function' ? args.at(-1) : null;
    if (callback) {
      args[args.length - 1] = (error, result) => { done(result); callback(error, result); };
      return originalQuery.apply(this, args);
    }
    return originalQuery.apply(this, args).then(result => { done(result); return result; }, error => { done(); throw error; });
  };
});

async function timed(name, action) {
  const prior = stage; stage = name;
  const start = performance.now();
  try { return await action(); }
  finally { output.stages.push({ name, ms: performance.now() - start }); stage = prior; }
}
const inspector = new Session();
const post = (method, params = {}) => new Promise((resolve, reject) => inspector.post(method, params, (error, value) => error ? reject(error) : resolve(value)));
try {
  const start = performance.now(), connection = await pool.connect();
  output.connectionAcquisitions.push(performance.now() - start);
  output.safety = (await connection.query("SELECT current_setting('default_transaction_read_only') read_only,current_setting('statement_timeout') statement_timeout,current_setting('lock_timeout') lock_timeout")).rows[0];
  connection.release();
  const users = (await pool.query('SELECT id::text,public_id::text,username,display_name FROM app_users WHERE active=true AND archived_at IS NULL ORDER BY id')).rows;
  let actor;
  for (const user of users) {
    const permissions = await permissionsForUser(pool, user.id);
    if (['order.view', 'ainuoke.view', 'style_progress.read'].every(key => permissions.includes(key))) {
      actor = { internalUserId: user.id, userId: user.public_id, username: user.username, userName: user.display_name, permissions };
      break;
    }
  }
  if (!actor) throw new Error('no_existing_eligible_actor');
  output.actorSource = 'existing active database actor with current grants; not an HTTP session';
  const result = await timed('baseList', () => listSalesOrders(pool, {
    limit: 50, offset: 0, followupMode: 'active', sortBy: 'contractDate', sortDirection: 'desc',
  }));
  const ports = await timed('configureMaterialRead', () => createConfiguredMaterialPorts(pool,
    sourceReadConfig(process.env, config.identityMode), process.env, () => {}));
  const instrumented = { ...ports, prepareBatch: ports.prepareBatch
    ? (...args) => timed('materialPrepareBatch', () => ports.prepareBatch(...args)) : undefined };
  inspector.connect();
  await post('Profiler.enable'); await post('Profiler.start');
  const items = await timed('attachAlerts', () => attachOrderAlerts(result.items, actor, instrumented));
  const { profile } = await post('Profiler.stop');
  const names = new Map(profile.nodes.map(node => [node.id, { function: node.callFrame.functionName || '(anonymous)',
    file: node.callFrame.url.replace('file:///app/', ''), line: node.callFrame.lineNumber + 1 }]));
  const hits = new Map();
  for (let index = 0; index < (profile.samples?.length ?? 0); index++) {
    const id = profile.samples[index]; hits.set(id, (hits.get(id) ?? 0) + (profile.timeDeltas?.[index] ?? 0));
  }
  output.profile = [...hits].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([id, microseconds]) => ({ ...names.get(id), sampledMs: microseconds / 1000 }));
  const serializeStart = performance.now();
  const json = JSON.stringify({ salesOrders: items, page: { limit: 50, offset: 0, total: result.total, hasMore: result.total > 50 } });
  output.serializeMs = performance.now() - serializeStart;
  output.rows = items.length; output.total = result.total; output.responseBytes = Buffer.byteLength(json);
  output.responseHash = createHash('sha256').update(json).digest('hex');
  output.alertCounts = Object.fromEntries([...new Set(items.flatMap(item => item.alerts.map(alert => alert.code)))].map(code =>
    [code, items.filter(item => item.alerts.some(alert => alert.code === code)).length]));
  output.pool = { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount };
  output.queryGroups = [...groups.values()].map(({ parameterDigests, ...group }) => ({ ...group, distinctParameterSets: parameterDigests.size }));
  console.log(JSON.stringify(output));
} catch (error) {
  output.queryGroups = [...groups.values()].map(({ parameterDigests, ...group }) => ({ ...group, distinctParameterSets: parameterDigests.size }));
  console.log(JSON.stringify({ errorCode: error.code ?? error.name, partial: output }));
  process.exitCode = 1;
} finally {
  clearTimeout(deadline); inspector.disconnect(); await pool.end();
}
