"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Modal, SearchField } from "@/components/foundation";
import { ourl, todayCN, units } from "@/features/next-desk/model";
import { useServerSession } from "@/features/server-auth";
import { monthlyObservation, type MonthlyBlock, type MonthlyExecution, type MonthlyExecutionLedger } from "@/server/production-scheduling/monthly-executions";
import { productionPlanClient, ProductionPlanError } from "../server/production-plan-client";

const labels: Record<MonthlyBlock, string> = {
  start_missing: "缺实际开工日", outside: "实际日期不在本月", late_change: "月后补录或更正",
  correction: "更正影响月界或缺依据", opening_missing: "缺上月底累计", closing_missing: "缺月末累计",
  dates: "登记与实际日期不符", unfinished_month: "尚未完工或到月末", history: "登记顺序待核",
  cross_month: "跨月或未完工，需核实实报",
};
function WorkshopRow({ row, ledger }: { row: MonthlyExecution; ledger: MonthlyExecutionLedger }) {
  const [open, setOpen] = useState(false);
  const { before, end, startedHere, finishedHere, changes, blocks, trial, observedChange } = monthlyObservation(ledger.query.month,ledger.asOfDate,row.history);
  const last = row.history[row.history.length-1];
  const reasons = blocks.filter(value => value !== "cross_month" || blocks.length === 1);
  const detailId = "workshop-" + row.assignmentId;
  return <tbody>
    <tr>
      <td>{row.siteName}<small>{row.groupName}{row.cancelled && " · 已取消"}</small></td>
      <td><a href={ourl({id:row.orderId})} target="_blank" rel="noreferrer" aria-label={"打开订单 "+row.orderNo}>{row.orderNo}</a>
        <small>{row.factoryStyleNo || row.styleNo || "款号待核"}{row.colorName && " · " + row.colorName}</small>
        <small>排单 {row.assignmentId.slice(0,8)}</small></td>
      <td data-label="期初累计">{startedHere ? <><strong>0</strong><small>本月开工前</small></> :
        before ? <><strong>{units(before.completedQuantity)}</strong><small>{before.recordedDate} · V{before.version}</small></> : <>未登记</>}</td>
      <td data-label="期末累计">{end ? <><strong>{units(end.completedQuantity)}</strong>
        <small>{end.recordedDate} · V{end.version}</small>
        {!finishedHere && <small>月内末次登记</small>}</> : <>未登记</>}</td>
      <td data-label="本月试算" className="wmr-result">{trial !== null ? <><strong>{units(trial)} 件</strong><small>同月开工、完工</small></> :
        <><strong>待核</strong><span className="wr-reasons">{reasons.map(code => labels[code]).join("、")}</span>
          {observedChange !== null && <small>登记差额 {units(observedChange)} 件</small>}</>}</td>
      <td><Button size="compact" variant="text" aria-expanded={open} aria-controls={detailId}
        aria-label={(open ? "收起" : "展开") + row.orderNo + " 排单 " + row.assignmentId.slice(0,8) + " 登记记录"} onClick={()=>setOpen(v=>!v)}>
        {open ? "收起" : row.version + " 次登记"}</Button>
        {changes.length > 0 && <small>{changes.length} 次更正</small>}</td>
    </tr>
    <tr className="wmr-history" id={detailId} hidden={!open}>
      <td colSpan={6}>
        {open && <>
          <div>排单 {row.assignmentId} · 当前累计 {units(last.completedQuantity)} 件</div>
          <ol aria-label={"排单 " + row.assignmentId.slice(0,8) + " 历次登记"}>
            {row.history.map(entry => <li key={entry.version}>
              <b>V{entry.version} · {entry.recordedDate}</b>
              <span>{entry.status === "completed" ? "已完工" : "进行中"} · 累计 {units(entry.completedQuantity)} 件</span>
              <span>开工 {entry.actualStartDate ?? "未登记"} · 完工 {entry.actualCompletedDate ?? "未登记"}</span>
              {(changes.includes(entry) || entry.reason) && <span className="wmr-reason">
                {changes.includes(entry) ? "更正" : "备注"} · {entry.reason || "未记录原因"}</span>}
            </li>)}
          </ol>
        </>}
      </td>
    </tr>
  </tbody>;
}

const limit = 20;
export function MonthlyWorkshopReview({ onClose }: { onClose: () => void }) {
  const session = useServerSession();
  const [month,setMonth] = useState(()=>todayCN().slice(0,7)), [group,setGroup] = useState(""), [search,setSearch] = useState("");
  const [offset,setOffset] = useState(0), [revision,reload] = useState(0);
  const owner = useMemo(()=>({session,month,group,search,offset,revision}),[session,month,group,search,offset,revision]);
  const committed = useRef<typeof owner | null>(null);
  useLayoutEffect(()=>{committed.current=owner; return ()=>{committed.current=null;};},[owner]);
  const [result, setResult] = useState<{owner: typeof owner; data?: MonthlyExecutionLedger; error?: string}>();
  const validMonth = /^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/u.test(month);
  useEffect(()=>{
    if (!validMonth || session.status !== "authenticated") return;
    let active = true;
    const owns = () => active && committed.current === owner;
    const params = new URLSearchParams({month,search,limit:String(limit),offset:String(offset)});
    if (group) params.set("groupId",group);
    const timer = window.setTimeout(()=>{
      void productionPlanClient.monthlyExecutions(params,owns).then(data=>{
        if (owns()) setResult({owner,data});
      }).catch((error:unknown)=>{
        if (!owns()) return;
        const known = error instanceof ProductionPlanError;
        if (known && error.status===401) session.invalidate();
        setResult({owner,error:known && error.code !== "plan_outcome_unknown" ? error.message : "暂时无法读取加工记录，请重新读取。"});
      });
    },search ? 180 : 0);
    return ()=>{active=false;window.clearTimeout(timer);};
  },[owner,session,month,validMonth,group,search,offset]);
  const { data,error } = result?.owner === owner ? result : {};
  const groups = data?.groups ?? [];
  const footer = data && (offset>0 || data.total>limit) ? <>
    <Button variant="secondary" disabled={!offset} onClick={()=>setOffset(Math.max(offset-limit,0))}>上一页</Button>
    <Button variant="secondary" disabled={offset+limit>=data.total} onClick={()=>setOffset(offset+limit)}>下一页</Button>
  </> : undefined;

  return <Modal open onClose={onClose} title="月度加工记录" className="wn-workshop-review" footer={footer}>
    <div className="wmr-tools">
      <label>月份<input type="month" value={month} min="1900-01" max="2199-12" onChange={e=>{setMonth(e.target.value);setOffset(0);setGroup("");}}/></label>
      <label>车间 / 生产组<select value={group} onChange={e=>{setGroup(e.target.value);setOffset(0);}}>
        <option value="">全部内制组</option>
        {group && !groups.some(item=>item.id===group) && <option value={group}>{data ? "所选组无匹配记录" : "所选组"}</option>}
        {groups.map(item=><option key={item.id} value={item.id}>{item.site} · {item.name}（{item.count}）</option>)}
      </select></label>
      <SearchField value={search} onChange={value=>{setSearch(value);setOffset(0);}} label="查找加工记录" placeholder="订单、款号、颜色或排单"/>
      <Button variant="secondary" onClick={()=>reload(n=>n+1)}>刷新记录</Button>
    </div>
    {!validMonth ? <p role="alert">请选择 1900 至 2199 年的有效月份。</p> :
      error ? <p role="alert">{error}</p> : !data ? <p role="status">正在核对累计记录…</p> : <>
        <div className="wr-summary" role="status"><span>按上海时间登记 · 单位为件 · 只读试算，不计入实绩或关账</span>
          <span>{data.total > limit && data.items.length>0 && (offset+1)+"–"+(offset+data.items.length)+" / "}共 {data.total} 条排单</span></div>
        {data.items.length===0 ? <p>{offset ? "本页已无记录，请返回上一页。" : "当前范围内没有内制加工记录"}</p> :
          <table aria-label="车间月度加工记录">
            <thead><tr><th>车间 / 组</th><th>订单 / 款号</th><th>期初累计</th><th>期末累计</th><th>本月试算</th><th>登记记录</th></tr></thead>
            {data.items.map(row=><WorkshopRow key={row.assignmentId} row={row} ledger={data}/>)}
          </table>}
      </>}
  </Modal>;
}
