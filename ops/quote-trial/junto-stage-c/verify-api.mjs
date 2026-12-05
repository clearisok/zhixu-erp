// Internal loopback acceptance on the NEW app only. GET/HEAD + one local login.
// Input is private stdin; no credentials, cookies or business payloads are logged.
import {createHash} from 'node:crypto';
let input='';for await(const chunk of process.stdin)input+=chunk;
const p=JSON.parse(input);input='';
const origin='https://100.125.216.46:18444',base='http://127.0.0.1:3000';
const require=(ok,code)=>{if(!ok)throw Error(code);};
try{
 const unauth=await fetch(base+'/api/v1/sales-orders');require(unauth.status===401,'unauth_failed');
 const auth=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{'content-type':'application/json','x-zhixu-request':'1',origin},body:JSON.stringify(p.login)});
 require(auth.status===200,'login_failed');p.login=null;
 const cookies=auth.headers.getSetCookie();require(cookies.some(v=>/;\s*secure/i.test(v)&&/;\s*httponly/i.test(v)),'session_flags');
 const cookie=cookies.map(v=>v.split(';')[0]).join('; '),headers={cookie};
 const build=await fetch(base+'/build-info.json').then(r=>r.json());require(build.gitCommit==='190e452deae52f264474308458f83a41d5fe2d6e','business_image_changed');
 const paths=['/api/v1/health','/api/v1/auth/me','/api/v1/auth/permissions','/api/v1/team-access','/api/v1/team-roles','/api/v1/sales-orders','/api/v1/quotes','/api/v1/ainuoke/catalog','/api/v1/operation-logs','/api/v1/production-scheduling/orders','/api/v1/production-scheduling/groups','/api/v1/closing/periods','/api/v1/closing/year?year=2026','/api/v1/quote-settings'];
 const statuses=[];let orderId;
 for(const path of paths){const r=await fetch(base+path,{headers});require(r.status===200,'core_read_failed');const d=await r.json();statuses.push({path,status:r.status});if(path==='/api/v1/sales-orders'){require(d.page.total===p.orders,'order_count');orderId=d.salesOrders[0]?.id;}}
 require(orderId,'order_missing');
 const pageReads=[];
 for(const path of ['/login','/order-center','/order-center/server-detail','/quote-center','/production-scheduling','/closing-center','/system-settings/users','/system-settings/roles']){
  const r=await fetch(base+path,{headers});require(r.status===200&&(r.headers.get('content-type')??'').includes('text/html'),'page_entry_failed');pageReads.push({path,status:r.status});
 }
 for(const tail of ['', '/material-progress','/material-history']){const r=await fetch(base+'/api/v1/sales-orders/'+orderId+tail,{headers});require(r.status===200,'order_read_failed');}
 require(p.attachments.length>=16,'attachment_inventory');
 for(const a of p.attachments){const path='/api/v1/quotes/'+encodeURIComponent(a.quote_id)+'/revisions/'+encodeURIComponent(a.revision_id)+'/attachments/'+a.id+'/download';const r=await fetch(base+path,{headers});require(r.status===200,'attachment_download');const b=Buffer.from(await r.arrayBuffer());require(b.length===Number(a.bytes)&&createHash('sha256').update(b).digest('hex')===a.sha256,'attachment_download_integrity');}
 console.log(JSON.stringify({state:'INTERNAL_API_AND_AUTHENTICATED_DOWNLOAD_PASS',at:new Date().toISOString(),apiReads:statuses,pageReads,attachments:p.attachments.length,businessWrites:0,authenticationWrites:'normal login/session only',upstreamRequests:0,externalTls:'POST_ADMISSION_HTTPS_CHECK_REQUIRED'}));
}catch{console.error('FINAL_API_ACCEPTANCE_FAILED_KEEP_GATEWAY_CLOSED');process.exitCode=1;}
