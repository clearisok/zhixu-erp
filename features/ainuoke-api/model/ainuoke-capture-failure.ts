export type CaptureFailureScope = 'REQUEST'|'REPORT'|'CONTRACT'|'BATCH'|'SOURCE';
export type CaptureFailure = {
 schemaVersion:'ainuoke-sync-failure.v1';
 code:string; scope:CaptureFailureScope; retryable:boolean; ruleId:string;
 originalType:string; message:string;
 exceptionChain:{type:string;message:string;location:string|null}[];
 reportId?:string;page?:number;pageSize?:number;contract?:string;
 actual?:unknown;expected?:unknown;startedAt?:string;finishedAt?:string;
};
