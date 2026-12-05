/** Share one complete two-pass directory across a bounded automatic group.
 * Historical page counts are conservative admission estimates; the collector's
 * real 80-request/4000-row/180s limits remain authoritative. */
import {LEGACY_AINUOKE_PAGE_SIZE,reportPageCount,AINUOKE_PAGINATION} from '../../features/ainuoke-api/model/ainuoke-pagination.js';
export function boundedSyncBatch<T extends {kind:string;retry_of:unknown;detail_pages:number;detail_rows?:number;detail_page_size?:number}>(rows:T[],maximum:number,directoryRows:number,policy={pageSize:LEGACY_AINUOKE_PAGE_SIZE,verificationPasses:1}):T[]{
 if(!rows.length)return [];
 if(rows[0].kind==='manual'||rows[0].retry_of)return rows.slice(0,1);
 let pages=2*reportPageCount(directoryRows,policy.pageSize)+2,sourceRows=2*directoryRows+2*LEGACY_AINUOKE_PAGE_SIZE;
 const result:T[]=[];
 for(const row of rows){
  if(row.kind!=='automatic'||row.retry_of)continue;
  const details=Math.max(2,Number(row.detail_pages)||12)*policy.verificationPasses;
  // Missing legacy row statistics use their original capacity, never reinterpret
  // twelve old pages as twelve 500-row pages. The runtime budget remains binding.
  const rowCost=(row.detail_rows??Math.max(2,Number(row.detail_pages)||12)*(row.detail_page_size??LEGACY_AINUOKE_PAGE_SIZE))*policy.verificationPasses;
  if(result.length&&(pages+details>AINUOKE_PAGINATION.reportRequestLimit||sourceRows+rowCost>AINUOKE_PAGINATION.sourceRowLimit))break;
  result.push(row);pages+=details;sourceRows+=rowCost;
  if(result.length===maximum)break;
 }
 return result;
}
