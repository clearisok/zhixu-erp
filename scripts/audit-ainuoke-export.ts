import {parseArgs} from 'node:util';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import pg from 'pg';
import {exportIntegrityBaselines} from '../server/ainuoke-source/integrity-export.js';
import {hash} from '../server/ainuoke-source/contract.js';

// No dotenv/default DATABASE_URL, SSH or migration runner. The operator names
// an explicit staging/test database and a dedicated environment variable.
const {values}=parseArgs({options:{environment:{type:'string'},'expected-host':{type:'string'},'expected-database':{type:'string'},'connection-env':{type:'string'},'source-key':{type:'string'},contracts:{type:'string'},output:{type:'string'}}});
let pool:pg.Pool|undefined;
try{
 if(!['staging','isolated-test'].includes(values.environment??'')||!values['connection-env']?.startsWith('AINUOKE_AUDIT_')||!values.output||!values.contracts)throw Error('explicit_read_scope_required');
 const connectionString=process.env[values['connection-env']],url=new URL(connectionString??'');
 if(url.hostname!==values['expected-host']||decodeURIComponent(url.pathname.slice(1))!==values['expected-database'])throw Error('database_identity_mismatch');
 pool=new pg.Pool({connectionString,max:1,application_name:'ainuoke-integrity-readonly-audit',options:'-c default_transaction_read_only=on'});
 const identity=(await pool.query('SELECT current_database() AS name')).rows[0];if(identity.name!==values['expected-database'])throw Error('database_identity_mismatch');
 const contracts=JSON.parse(await readFile(values.contracts,'utf8')) as string[];
 const exported=await exportIntegrityBaselines(pool,values['source-key']??'',contracts),directory=resolve(values.output);
 await mkdir(directory,{recursive:true});const files=[];
 for(const artifact of exported.artifacts){const file=hash([artifact.contract,artifact.reportId,artifact.query])+'.json';await writeFile(join(directory,file),JSON.stringify(artifact,null,2)+'\n',{flag:'wx',mode:0o600});files.push({file,contract:artifact.contract,reportId:artifact.reportId,query:artifact.query});}
 await writeFile(join(directory,'manifest.json'),JSON.stringify({schemaVersion:'ainuoke-integrity-baselines.v1',files,missingContracts:exported.missingContracts,sourceWrites:0},null,2)+'\n',{flag:'wx',mode:0o600});
 process.stdout.write(JSON.stringify({exported:files.length,missing:exported.missingContracts.length,sourceWrites:0})+'\n');
}catch(error){process.stderr.write(JSON.stringify({result:'refused',type:error instanceof Error?error.name:'UnknownError',sourceWrites:0})+'\n');process.exitCode=1;}
finally{await pool?.end();}
