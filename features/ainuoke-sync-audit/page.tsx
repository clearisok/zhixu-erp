"use client";
import {useCallback,useEffect,useState} from 'react';
import {AppShell,PageContainer,PageHeader,Card,Button,Drawer} from '@/components/foundation';
import {useServerSession} from '@/features/server-auth';
import {auditStatus,auditTypes,type AuditResult,type AuditBatch,type AuditTable} from './model';
import './sync-audit.css';
const time=(s:string|null|undefined)=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'不可获取';
const num=(n:number|null)=>n===null?'未知':n.toLocaleString('zh-CN');
const duration=(b:AuditBatch)=>b.started_at&&b.finished_at?((Date.parse(b.finished_at)-Date.parse(b.started_at))/1000).toFixed(1)+' 秒':b.status==='running'?'执行中':'不可获取';
const empty={start:'',end:'',report:'',status:'',type:'',batch:'',contract:''};
type Control = AuditResult['overview']['controls'][number];
function controlLabel(control: Control) {
 if (control.enabled === false) return '管理员已停用';
 if (control.enabled === true) {
  if (control.pausedReason === null) return '同步已启用';
  if (typeof control.pausedReason === 'string' && control.pausedReason.trim()) return '同步已暂停';
 }
 return '当前状态无法确认';
}
function ControlStatus({controls}: {controls: Control[]}) {
 if (!Array.isArray(controls) || !controls.length)
  return <div className="asa-control" role="status">同步设置 · 当前状态无法确认</div>;
 return <>{controls.map(c => (
  <div key={c.sourceKey} className={c.pausedReason?'asa-notice':'asa-control'}>
   <strong>同步设置 · {controlLabel(c)}</strong>
   {controls.length > 1 && <span>{c.sourceKey}</span>}
   {c.pausedReason && <span>{c.pausedReason}</span>}
   <span>最近心跳 {time(c.heartbeatAt)}</span>
   {c.retryAt && <span>计划重试 {time(c.retryAt)}</span>}
  </div>
 ))}</>;
}
export function AinuokeSyncAuditPage(){
 const session=useServerSession(),allowed=session.hasPermission('ainuoke.view')&&session.hasPermission('audit_log.view');
 return <AppShell title="艾诺科同步记录"><PageContainer><div className="asa-workspace"><PageHeader title="艾诺科同步记录"/>
  {allowed ? <AuditLedger/> : <Card>暂无查看同步审计记录的权限。</Card>}
 </div></PageContainer></AppShell>;
}
function AuditLedger() {
 const [filters,setFilters]=useState(empty),[applied,setApplied]=useState(empty),[offset,setOffset]=useState(0),[loaded,setResult]=useState<AuditResult|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),[selection,setSelection]=useState<string|null>(null),[refresh,setRefresh]=useState(0),[view,setView]=useState<'tables'|'batches'>('tables');
 const result = busy ? null : loaded;
 const selected = result?.rows.find(row => row.id === selection);
 const refreshRecords = () => {setBusy(true);setError('');setRefresh(n=>n+1);};
 const query=useCallback(()=>new URLSearchParams({...applied,offset:String(offset),limit:'25'}).toString(),[applied,offset]);
 useEffect(()=>{
  const controller=new AbortController();
  void fetch('/api/v1/ainuoke-sync-audit?'+query(),{credentials:'same-origin',cache:'no-store',signal:controller.signal})
   .then(async response=>{
    if(response.status===401 || response.status===403) throw Error('登录或权限已变更，无法查看同步记录');
    if(!response.ok)throw Error('同步记录读取失败（HTTP '+response.status+'）');
    return await response.json() as AuditResult;
   })
   .then(value=>{
    if(controller.signal.aborted)return;
    setResult(value);
    setSelection(null);
    setError('');
   })
   .catch(e=>{
    if(controller.signal.aborted)return;
    setResult(null);
    setSelection(null);
    setError(e instanceof Error?e.message:'读取失败');
   })
   .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
  return()=>controller.abort();
 },[query,refresh]);
 const exportExcel=async()=>{try{setError('');const r=await fetch('/api/v1/ainuoke-sync-audit/export?'+query(),{credentials:'same-origin'});if(r.status===401||r.status===403){setResult(null);setSelection(null);throw Error('登录或权限已变更，无法查看同步记录');}if(!r.ok)throw Error(r.status===413?'请缩小日期范围后导出，最多10000批次':'导出失败（HTTP '+r.status+'）');const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download='艾诺科同步记录.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(e instanceof Error?e.message:'导出失败');}};
 const tableRows=(tables:AuditTable[])=>tables.map(t=><tr key={t.id}><td><strong>{t.source_name}</strong><small>{t.report_id}{t.contract_no?' · '+t.contract_no:''}</small></td><td>{num(t.fetched_count)}</td><td>{num(t.inserted_count)}</td><td>{num(t.updated_count)}</td><td>{num(t.unchanged_count)}</td><td>{num(t.failed_count)}</td><td><span className={'asa-state asa-'+t.status}>{auditStatus[t.status]??t.status}</span></td><td>{time(t.read_started_at)}</td><td>{time(t.read_completed_at)}</td><td>{time(t.write_completed_at)}</td><td>{t.error_code??'—'}</td></tr>);
 const visibleTables=result?.rows.flatMap(batch=>batch.tables.filter(t=>(!applied.report||t.report_id.includes(applied.report)||t.source_name.includes(applied.report))&&(!applied.status||t.status===applied.status||applied.status==='running'&&['reading','acquired','write_pending'].includes(t.status)||applied.status==='interrupted'&&batch.status==='interrupted')).map(table=>({batch,table})))??[];
 return <>
 {result && <ControlStatus controls={result.overview.controls}/>}
 {result && <div className="asa-snapshots">
  <span>业务副本时间 <strong>{time(result.edition?.weaveopsAt)}</strong></span>
  <span>GPS 快照时间 <strong>{time(result.edition?.gpsAt)}</strong></span>
  <span>最近成功提交 <strong>{time(result.overview.lastSuccessAt)}</strong></span>
 </div>}
 <div className="asa-summary">{result&&[['最近同步尝试',time(result.overview.lastAttemptAt)],['今日批次',result.overview.todayBatches],['今日成功表记录',result.overview.todaySuccessTables],['今日失败表记录',result.overview.todayFailedTables],['待重试任务',result.overview.retryTasks],['待补齐记录',result.overview.pendingRecords===null?'未取得完整数量':result.overview.pendingRecords],['待处理任务',result.overview.pendingTasks]].map(([label,value])=><Card key={label}><small>{label}</small><strong>{value}</strong></Card>)}</div>
 <Card><form className="asa-filters" onSubmit={e=>{e.preventDefault();setBusy(true);setError('');setOffset(0);setApplied({...filters});}}><label>同步开始日期（北京时间）<input type="date" value={filters.start} onChange={e=>setFilters({...filters,start:e.target.value})}/></label><label>结束日期<input type="date" value={filters.end} onChange={e=>setFilters({...filters,end:e.target.value})}/></label><label>数据表<input aria-label="数据表名称或报表ID" placeholder="名称或报表ID" value={filters.report} onChange={e=>setFilters({...filters,report:e.target.value})}/></label><label>状态<select value={filters.status} onChange={e=>setFilters({...filters,status:e.target.value})}><option value="">全部状态</option>{['running','success','partial','failed','interrupted','replayed'].map(k=><option key={k} value={k}>{auditStatus[k]}</option>)}</select></label><label>类型<select value={filters.type} onChange={e=>setFilters({...filters,type:e.target.value})}><option value="">全部类型</option>{Object.entries(auditTypes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>批次ID<input value={filters.batch} onChange={e=>setFilters({...filters,batch:e.target.value})}/></label><label>合同号 / 工厂款号<input value={filters.contract} onChange={e=>setFilters({...filters,contract:e.target.value})}/></label><Button type="submit" disabled={busy}>查询</Button><Button type="button" onClick={refreshRecords} disabled={busy}>更新记录</Button><Button type="button" onClick={()=>void exportExcel()} disabled={!result||busy}>导出 Excel</Button></form></Card>
 {error&&<div role="alert" className="asa-notice">{error}{!result && !busy && <Button onClick={refreshRecords}>重新读取记录</Button>}</div>}
 {busy && <Card><p role="status" className="asa-empty">正在读取同步记录…</p></Card>}
 {result && <>
 <div className="asa-view-switch" role="group" aria-label="同步记录视图"><Button aria-pressed={view==='tables'} onClick={()=>setView('tables')}>数据表记录</Button><Button aria-pressed={view==='batches'} onClick={()=>setView('batches')}>同步批次</Button><small>概览为当前及今日统计，列表按任务开始时间筛选，按批次分页。</small></div>
 <Card>
 {result.rows.length===0 ? <p className="asa-empty" role="status">当前条件下无记录</p> : view==='tables'?<div className="asa-ledger asa-table-view" aria-busy={busy}><table className="asa-report-table"><thead><tr><th>数据表 / 报表ID</th><th>同步批次 / 类型</th><th>开始读取</th><th>获取完成</th><th>提交确认</th><th>获取记录</th><th>新增</th><th>更新</th><th>未变化</th><th>失败</th><th>状态</th><th>错误码</th><th>操作</th></tr></thead><tbody>{visibleTables.map(({batch:b,table:t})=><tr key={t.id}><td><strong>{t.source_name}</strong><small>{t.report_id}</small></td><td><strong>{b.id}</strong><small>{auditTypes[b.sync_type]??b.sync_type}</small></td><td>{time(t.read_started_at)}</td><td>{time(t.read_completed_at)}</td><td>{time(t.write_completed_at)}</td><td>{num(t.fetched_count)}</td><td>{num(t.inserted_count)}</td><td>{num(t.updated_count)}</td><td>{num(t.unchanged_count)}</td><td>{num(t.failed_count)}</td><td><span className={'asa-state asa-'+t.status}>{auditStatus[t.status]??t.status}</span></td><td>{t.error_code??'—'}</td><td><Button onClick={()=>setSelection(b.id)}>查看批次</Button></td></tr>)}</tbody></table>{!busy&&!visibleTables.length&&<p className="asa-empty">当前范围没有数据表同步记录。</p>}</div>:<div className="asa-ledger" aria-busy={busy}><table><thead><tr><th>同步批次 / 范围</th><th>同步类型</th><th>开始时间</th><th>结束时间</th><th>数据表</th><th>状态</th><th>耗时</th><th>错误码</th><th>操作</th></tr></thead><tbody>{result?.rows.map(b=><tr key={b.id}><td><strong>{b.id}</strong><small>{b.contracts.length?b.contracts.slice(0,3).join('、')+(b.contracts.length>3?'…（共'+b.contracts.length+'张）':''):'合同目录 / 见批次详情'}</small></td><td>{auditTypes[b.sync_type]??b.sync_type}{b.origin!=='live'&&<small>历史资料，非本次源站刷新</small>}</td><td>{time(b.started_at)}</td><td>{time(b.finished_at)}</td><td>{b.tables.length}</td><td><span className={'asa-state asa-'+b.status}>{auditStatus[b.status]}</span></td><td>{duration(b)}</td><td>{b.error_code??'—'}</td><td><Button onClick={()=>setSelection(b.id)}>查看批次</Button></td></tr>)}</tbody></table></div>}
 <div className="asa-pagination">
  <span>共 {result.total} 批次</span>
  {(result.total>0 || offset>0) && <>
   <Button disabled={offset===0} onClick={()=>{setBusy(true);setOffset(Math.max(0,offset-25));}}>上一页</Button>
   {result.rows.length>0 && <span>{offset+1}–{offset+result.rows.length}</span>}
   <Button disabled={offset+25>=result.total} onClick={()=>{setBusy(true);setOffset(offset+25);}}>下一页</Button>
  </>}
 </div></Card>
 <details className="asa-details"><summary>最近50条暂停、恢复及重试事件（当前记录）</summary><table><thead><tr><th>时间</th><th>事件</th><th>原因</th><th>批次</th></tr></thead><tbody>{result?.events.map((e,i)=><tr key={i}><td>{time(e.occurred_at)}</td><td>{{paused:'暂停',resumed:'恢复',retry:'重试',failed:'失败',interrupted:'中断',disabled:'停用',enabled:'启用',authentication:'认证'}[e.event_type]??e.event_type}</td><td>{e.code??'—'}</td><td>{e.batch_id??'—'}</td></tr>)}</tbody></table></details>
 <details className="asa-details"><summary>已接入数据源与目标表</summary>{Object.entries(result?.sources??{}).map(([id,s])=><p key={id}><strong>{s.name}（{id}）</strong> → {s.targets.join('、')} <Button onClick={()=>{const next={...filters,report:id};setBusy(true);setFilters(next);setApplied(next);setOffset(0);}}>查看本表历史</Button></p>)}</details>
 <Drawer className="asa-drawer" open={Boolean(selected)} title="同步批次详情" description={selected?.id??''} onClose={()=>setSelection(null)}>{selected&&<div className="asa-workspace"><p>{auditTypes[selected.sync_type]??selected.sync_type} · {time(selected.started_at)} — {time(selected.finished_at)} · 耗时 {duration(selected)}</p><p>调度档位：{selected.frequencies?.map(k=>k==='catalog'?'30分钟目录检查':auditTypes[k]??k).join('、')||'不适用'}</p><p>API 请求 {num(selected.api_requests)} · 登录请求 {num(selected.login_requests)} · 自动重试 {selected.retry_count} 次</p><div className="asa-ledger"><table><thead><tr><th>数据表 / 合同</th><th>获取</th><th>新增</th><th>更新</th><th>未变化</th><th>失败</th><th>状态</th><th>开始读取</th><th>获取完成</th><th>提交确认</th><th>错误码</th></tr></thead><tbody>{tableRows(selected.tables)}</tbody></table></div>{selected.contract_tables?.length>0&&<details className="asa-details"><summary>逐合同处理明细（{selected.contract_tables.length}条）</summary><div className="asa-ledger"><table><thead><tr><th>数据表 / 合同</th><th>获取</th><th>新增</th><th>更新</th><th>未变化</th><th>失败</th><th>状态</th><th>开始读取</th><th>获取完成</th><th>提交确认</th><th>错误码</th></tr></thead><tbody>{tableRows(selected.contract_tables)}</tbody></table></div></details>}{selected.requests?.length>0&&<details className="asa-details"><summary>安全请求回执（{selected.requests.length}次）</summary><pre>{JSON.stringify(selected.requests,null,2)}</pre></details>}{[...selected.tables,...selected.contract_tables].map(t=><details key={t.id} className="asa-details"><summary>{t.source_name}{t.contract_no?' · '+t.contract_no:''} · 来源与完整性</summary><p>源端创建／更新时间：{time(t.source_updated_at)}。未提供时不推算。</p><p>目标表：{t.target_tables.join('、')}</p><p>读取时间依据：{t.read_time_basis}；API {num(t.api_requests)} 次；分页 {num(t.page_count)} 页；重复来源行 {num(t.duplicate_count)}。</p><p>新增／更新／未变化按稳定来源记录身份比较，不是快照版本或交易金额累计。身份不足时保持未知。</p><p>提交时间为业务 COMMIT 确认后记录；不可获取的历史或中断时点不补造。</p><pre>{JSON.stringify(t.cursor_info,null,2)}</pre><p>发布关联：{t.publication_ids.join('、')||'尚未发布'}</p></details>)}</div>}</Drawer>
 </>}
 </>;
}
