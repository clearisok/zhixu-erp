import type {Pool} from 'pg';
import {hydrateContractEvidence} from './catalog-evidence.js';
import {canonical,SourceError} from './contract.js';

/** Independent consistent READ ONLY transaction. Reads the currently accepted
 * Source observation, not a reconstructed accounting ledger or a new capture.
 * No migration, repair, job claim, lifecycle or worker function is called. */
export async function exportIntegrityBaselines(pool:Pool,sourceKey:string,contracts:readonly string[]){
 if(!/^[a-z0-9][a-z0-9_-]{0,99}$/u.test(sourceKey)||!contracts.length||contracts.length>100||new Set(contracts).size!==contracts.length
  ||contracts.some(c=>!/^[A-Z0-9][A-Z0-9/._-]{0,79}$/u.test(c)))throw new SourceError('audit_export_scope_invalid');
 const c=await pool.connect();try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await c.query("SET LOCAL statement_timeout='30s'");
  const state=(await c.query(`SELECT s.source_id,s.last_error_code,o.*,p.account_fingerprint
   FROM ainuoke_contract_sync_state s JOIN ainuoke_source_profiles p USING(source_key)
   JOIN ainuoke_contract_observations o ON o.id=s.observation_id
   WHERE s.source_key=$1 AND o.evidence->>'contract'=ANY($2::text[]) ORDER BY s.source_id`,[sourceKey,contracts])).rows;
  // v1/v2 observations lack the v3 contract property: use trusted catalogue id
  // for selection, never infer a contract number from material descriptions.
  const legacy=(await c.query(`SELECT s.source_id,s.last_error_code,o.*,p.account_fingerprint,e.sales_contract_no
   FROM ainuoke_contract_sync_state s JOIN ainuoke_source_profiles p USING(source_key)
   JOIN ainuoke_catalog_entries e USING(source_key,source_id)
   JOIN ainuoke_contract_observations o ON o.id=s.observation_id
   WHERE s.source_key=$1 AND e.sales_contract_no=ANY($2::text[]) AND NOT(o.id=ANY($3::uuid[])) ORDER BY s.source_id`,[sourceKey,contracts,state.map(s=>s.id)])).rows;
  const artifacts:Array<{contract:string;reportId:string;query:unknown;rows:unknown[];[key:string]:unknown}>=[];
  for(const row of [...state,...legacy]){
   const hydrated=await hydrateContractEvidence(c,row);
   const contract=row.evidence.contract??row.sales_contract_no;
   const groups=new Map<string,Array<{reportId:string;queryContext:unknown;rows:Array<{values:unknown}>}>>();
   for(const page of [...hydrated.materials,...(hydrated.addition.colors[contract]??[])]){
    const key=canonical([page.reportId,page.queryContext]);groups.set(key,[...(groups.get(key)??[]),page]);
   }
   for(const pages of groups.values())artifacts.push({contract,reportId:pages[0].reportId,query:pages[0].queryContext,
    rows:pages.flatMap(p=>p.rows.map(r=>r.values)),capturedAt:row.captured_at,observationId:row.id,sourceKey,
    sourceId:row.source_id,accountFingerprint:row.account_fingerprint,lastErrorCode:row.last_error_code,
    baselineKind:'current-accepted-source-observation',completeness:'historically-accepted-not-new-proof'});
  }
  await c.query('COMMIT');return {artifacts,missingContracts:contracts.filter(contract=>!artifacts.some(a=>a.contract===contract)),sourceWrites:0};
 }catch(error){await c.query('ROLLBACK').catch(()=>undefined);throw error;}finally{c.release();}
}
