import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { finishInitialBatch, startCatalogFixture } from './ainuoke-catalog-fixture.js';
import { selectedConfig, selectedWorkerFixture, reliableWorkerFixture } from './selected-source-fixture.js';
import { runSyncTick } from '../ainuoke-source/sync-worker.js';
import { requestContractSync } from '../ainuoke-source/sync-queue.js';
import { recoverSync } from '../ainuoke-source/sync-recovery.js';
import type { RequestDiagnostic } from '../ainuoke-source/sync-diagnostics.js';
import { captureCatalogOnce } from '../ainuoke-source/catalog-capture.js';

// Future scheduler ticks are part of the no-retry boundary, not just child jobs.
for (const mode of ['catalog-discovery', 'catalog-contracts'] as const) {
 test(`${mode}: source faults pause later ticks while report faults retain facts without global shutdown`, { timeout: 180000 }, async t => {
  const f = await startCatalogFixture();
  try {
   await finishInitialBatch(f);
   const before = (await f.pool.query('SELECT source_id,observation_id,last_success_at FROM ainuoke_contract_sync_state ORDER BY source_id')).rows;
   const entries = (await f.pool.query('SELECT source_id,sales_contract_no FROM ainuoke_catalog_entries ORDER BY source_id')).rows;
   const cases = [
    { name: 'certificate failure', code: 'source_tls_untrusted', source: true,
     inject: 'import ssl; from ainuoke_bridge.server_source import transport_failure; raise transport_failure(ssl.SSLError())' },
    { name: 'upstream permission refusal', code: 'auth_expired', source: true,
     inject: 'from ainuoke_bridge.ainuoke_client import AuthExpiredError; raise AuthExpiredError("auth_expired")' },
    { name: 'pagination bound exceeded', code: 'selected_source_page_limit', source: false },
    { name: 'invalid business payload', code: 'selected_source_invalid', source: false },
   ];
   for (const [index, fault] of cases.entries()) await t.test(fault.name, async () => {
    const preview = await recoverSync(f.pool, f.actor, f.sourceKey);
    if ('control' in preview && preview.control.paused_reason) await recoverSync(f.pool, f.actor, f.sourceKey, { expectedHash: preview.reviewHash, reason: 'Synthetic fault case resolved' });
    // Independent report failures must not take another contract out of service.
    const entry = entries[index % entries.length];
    const input = { sourceKey: f.sourceKey, sourceId: entry.source_id, requestId: randomUUID() };
    if (mode === 'catalog-contracts') await requestContractSync(f.pool, f.actor, input);
    const now = Date.now() + (mode === 'catalog-discovery' ? (index + 1) * 3600000 : 1000);
    let calls = 0;
    const collect = async () => {
     calls++;
     const raise = fault.inject ?? `from ainuoke_bridge.capture_failure import CaptureFault; raise CaptureFault('${fault.code}',retryable=False)`;
     return reliableWorkerFixture(mode, `if report == ${mode === 'catalog-discovery' ? 6086103 : 6087105}: ${raise}`,
      mode === 'catalog-contracts' ? [entry.sales_contract_no] : []);
    };
    if (mode === 'catalog-discovery') {
     await assert.rejects(runSyncTick(f.pool, f.actor, selectedConfig, { now: () => now, collect }), { message: fault.code });
     const scan = (await f.pool.query('SELECT status,last_error_code FROM ainuoke_catalog_scan_state')).rows[0];
     assert.deepEqual(scan, {status:'failed',last_error_code:fault.code});
    } else {
     const tick = await runSyncTick(f.pool, f.actor, selectedConfig, { automatic: false, now: () => now, collect });
     assert.equal(tick.status, fault.source ? 'failed' : 'processed');
     const job = (await f.pool.query("SELECT status,result->>'code' code FROM ainuoke_sync_jobs WHERE source_id=$1 ORDER BY requested_at DESC LIMIT 1",[entry.source_id])).rows[0];
     assert.deepEqual(job, {status:'failed',code:fault.code});
     if (!fault.source) await assert.rejects(requestContractSync(f.pool, f.actor, {...input,requestId:randomUUID()}), /sync_contract_quarantined/);
    }
    const control = (await f.pool.query('SELECT paused_reason,catalog_retry_at FROM ainuoke_sync_controls')).rows[0];
    assert.deepEqual(control, {paused_reason: fault.source ? fault.code : null, catalog_retry_at: null});
    if (fault.source) {
     // Even a fresh scheduling slot cannot cause another collector invocation.
     assert.equal((await runSyncTick(f.pool, f.actor, selectedConfig, { now: () => now + 86400000, collect })).status, 'paused');
    }
    assert.equal(calls, 1);
    assert.deepEqual((await f.pool.query('SELECT source_id,observation_id,last_success_at FROM ainuoke_contract_sync_state ORDER BY source_id')).rows, before);
    assert.equal(Number((await f.pool.query("SELECT count(*) n FROM ainuoke_sync_jobs WHERE status='queued' AND retry_of IS NOT NULL")).rows[0].n), 0);
   });
  } finally { await f.close(); }
 });
}

for (const mode of ['catalog-discovery', 'catalog-contracts'] as const) {
 test(`${mode}: domain validation failure retains safe request evidence without publishing or retrying`, { timeout: 180000 }, async () => {
  const f = await startCatalogFixture();
  try {
   await finishInitialBatch(f);
   const before = (await f.pool.query('SELECT source_id,observation_id,last_success_at FROM ainuoke_contract_sync_state ORDER BY source_id')).rows;
   const entry = (await f.pool.query('SELECT source_id,sales_contract_no FROM ainuoke_catalog_entries ORDER BY source_id LIMIT 1')).rows[0];
   if (mode === 'catalog-contracts') await requestContractSync(f.pool, f.actor, { sourceKey: f.sourceKey, sourceId: entry.source_id, requestId: randomUUID() });
   const now = Date.now();
   let calls = 0;
   let requests:RequestDiagnostic[] = [];
   const collect = async () => {
    calls++;
    const raw = selectedWorkerFixture(mode, '', mode === 'catalog-contracts' ? [entry.sales_contract_no] : []) as {
     bundle:{ discoveryAfter:Array<{ rows:Array<{values:Record<string,unknown>}> }> };
     metrics:{httpAttempts:number};
    };
    // Transport succeeded, but the before/after directory is no longer stable.
    raw.bundle.discoveryAfter[0].rows[0].values.UnknownField = 'changed during capture';
    requests = Array.from({length:raw.metrics.httpAttempts},(_,i) => i===0
     ? {kind:'login',reportId:null,page:null,elapsedMs:11,outcome:'complete',httpStatus:200}
     : {kind:'report',reportId:6086103,page:1,elapsedMs:37+i,outcome:'complete',httpStatus:200});
    return {schemaVersion:'ainuoke-request-diagnostics.v1',capture:raw,requests};
   };
   if (mode === 'catalog-discovery') await assert.rejects(captureCatalogOnce(f.pool,f.actor,selectedConfig,randomUUID(),collect),/catalog_identity_or_scope_changed/);
   else assert.equal((await runSyncTick(f.pool,f.actor,selectedConfig,{automatic:false,collect})).status,'failed');
   const attempt=(await f.pool.query('SELECT status,result_code,requests,metrics FROM ainuoke_sync_capture_attempts ORDER BY started_at DESC LIMIT 1')).rows[0];
   assert.equal(attempt.status,'failed');assert.equal(attempt.result_code,'catalog_identity_or_scope_changed');
   assert.deepEqual(attempt.requests,requests);
   assert.equal(attempt.metrics,null); // Rejected payload metrics are not trusted.
   assert.equal((await f.pool.query('SELECT paused_reason FROM ainuoke_sync_controls')).rows[0].paused_reason,'catalog_identity_or_scope_changed');
   assert.equal((await runSyncTick(f.pool,f.actor,selectedConfig,{now:()=>now+86400000,collect})).status,'paused');
   assert.equal(calls,1);
   assert.deepEqual((await f.pool.query('SELECT source_id,observation_id,last_success_at FROM ainuoke_contract_sync_state ORDER BY source_id')).rows,before);
   assert.equal(Number((await f.pool.query("SELECT count(*) n FROM ainuoke_sync_jobs WHERE retry_of IS NOT NULL AND status='queued'")).rows[0].n),0);
  } finally { await f.close(); }
 });
}
