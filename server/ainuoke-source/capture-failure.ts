import {createHash} from 'node:crypto';
import {SourceError} from './contract.js';
import type {CaptureFailure,CaptureFailureScope} from '../../features/ainuoke-api/model/ainuoke-capture-failure.js';

const sourceCodes=new Set(['invalid_credential','auth_expired','source_account_mismatch','source_scope_mismatch',
 'selected_source_scope_mismatch','selected_source_query_refused','selected_source_row_scope_mismatch',
 'source_auth_evidence_conflict','catalog_identity_changed','catalog_identity_or_scope_changed','catalog_identity_ambiguous','source_tls_untrusted','source_secret_field','selected_source_secret_reflection']);
export const sourceWideFailure=(code:string)=>sourceCodes.has(code);
const safeType=(value:unknown)=>typeof value==='string'&&/^[A-Za-z_][A-Za-z0-9_.]{0,95}$/.test(value)?value:'UnknownError';
export function redactFailureValue(value:unknown,secrets:readonly string[]=[],depth=0):unknown{
 if(depth>10)return '[DEPTH_LIMIT]';
 if(typeof value==='string'){
  let result=value;
  for(const secret of secrets.filter(s=>s.length>0))for(const form of new Set([secret,encodeURIComponent(secret),JSON.stringify(secret).slice(1,-1),Buffer.from(secret).toString('base64')]))
   result=result.split(form).join('[REDACTED]');
  return result.replace(/\bBearer\s+[^\s,;]+/giu,'Bearer [REDACTED]')
   .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu,'[REDACTED]')
   .replace(/\b(?:authorization|cookie|password|passwd|token|session(?:id)?)\s*[:=]\s*[^\r\n,}]+/giu,'[REDACTED]')
   .replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/giu,'https://[REDACTED]@').slice(0,2048);
 }
 if(Array.isArray(value))return value.slice(0,10000).map(v=>redactFailureValue(v,secrets,depth+1));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k])=>!/password|passwd|credential|authorization|cookie|token|session|^pwd$/iu.test(k)).slice(0,1000).map(([k,v])=>[k,redactFailureValue(v,secrets,depth+1)]));
 if(typeof value==='number'&&!Number.isFinite(value))return '[NON_FINITE]';
 return value??null;
}
export function captureFailure(error:unknown,context:{scope:CaptureFailureScope;ruleId:string;code?:string;reportId?:string;page?:number;pageSize?:number;contract?:string;actual?:unknown;expected?:unknown;retryable?:boolean},secrets:readonly string[]=[]):CaptureFailure{
 const inherited=error instanceof SourceError?error.failure:undefined;
 const code=error instanceof SourceError?error.code:context.code??'source_capture_validation_failed';
 const chain:CaptureFailure['exceptionChain']=[];const seen=new Set<unknown>();let current:unknown=error;
 for(let i=0;current&&i<8&&!seen.has(current);i++){
  seen.add(current);const e=current instanceof Error?current:new Error(typeof current==='string'?current:'non_error_thrown');
  const location=e.stack?.replaceAll('\\','/').match(/((?:server|features|tools\/ainuoke-bridge)\/[A-Za-z0-9_./-]+:\d+(?::\d+)?)/)?.[1]??null;
  chain.push({type:safeType(e.name),message:String(redactFailureValue(e.message,secrets)),location});current=e.cause;
 }
 const result={...context,...inherited,schemaVersion:'ainuoke-sync-failure.v1' as const,code,scope:sourceWideFailure(code)?'SOURCE' as const:inherited?.scope??context.scope,
  retryable:!sourceWideFailure(code)&&(inherited?.retryable??context.retryable??false),ruleId:inherited?.ruleId??context.ruleId,
  originalType:inherited?.originalType??chain[0]?.type??'UnknownError',message:inherited?.message??chain[0]?.message??code,
  exceptionChain:inherited?.exceptionChain??chain};
 // Context is descriptive; it must never downgrade a confirmed identity/auth fault.
 result.code=code;if(sourceWideFailure(code)){result.scope='SOURCE';result.retryable=false;}
 return redactFailureValue(result,secrets) as CaptureFailure;
}
export function failureEvidenceHash(value:unknown){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
