import {nextDeskEnabled} from "../authority/quote-authority";
import {useState} from "react";
import {workspaceRequest} from "./price-records";
import {customerFields,type CustomerField} from "../export/customer-fields";
import type {QuoteRevision} from "../model/quote-view-model";
export type ExportPlans=Record<string,string[]>;
import { Button, Modal } from "@/components/foundation";

export type QuoteExportScope = "all" | "current";
export type QuoteExportGuardMode = "clean" | "dirty" | "new";

export function QuoteExportModal({
  open,
  revisionLabel,
  scope,
  guardMode,
  loading,
  onScopeChange,
  onClose,
  onExport,
  onExportSaved,
  onSaveAndExport,
  serverMode = false, revisions,plans={},fields=[],onPlans,onFields,editTemplate,
}: {
  open: boolean;
  revisionLabel: string;
  scope: QuoteExportScope;
  guardMode: QuoteExportGuardMode;
  loading: boolean;
  onScopeChange: (scope: QuoteExportScope) => void;
  onClose: () => void;
  onExport: () => Promise<void>;
  onExportSaved: () => Promise<void>;
  onSaveAndExport: () => Promise<void>;
  serverMode?: boolean;
  revisions?:QuoteRevision[];plans?:ExportPlans;fields?:CustomerField[];
  onPlans?:(v:ExportPlans)=>void;onFields?:(v:CustomerField[])=>void;editTemplate?:boolean;
}) {
  const primaryAction = guardMode === "clean" ? onExport : onSaveAndExport;
  const description = guardMode === "new"
    ? "新报价尚未形成可审计记录，请先保存报价后再导出。"
    : guardMode === "dirty"
      ? "当前报价存在未保存修改，请选择导出已保存版本，或保存后导出最新内容。"
      : "每个报价版本导出一个 Excel 文件，每个价格方案独占一张工作表。";
  return <Modal
    open={open}
    title="导出报价"
    description={description}
    onClose={() => { if (!loading) onClose(); }}
    onSubmit={primaryAction}
    className={nextDeskEnabled() ? "qc-quote-export-modal wn-quote-export" : "qc-quote-export-modal"}
    footer={<>
      <Button variant="secondary" disabled={loading} onClick={onClose}>取消</Button>
      {guardMode === "dirty" && <Button variant="secondary" disabled={loading} onClick={onExportSaved}>导出已保存版本</Button>}
      <Button type="submit" disabled={loading||serverMode&&!Object.values(plans).some(v=>v.length)}>{loading ? "正在生成 Excel…" : guardMode === "clean" ? "导出 Excel" : "保存并导出"}</Button>
    </>}
  >
    <div className="qc-quote-export-form">
      {serverMode?<>{editTemplate&&<TemplateSettings/>}
      {revisions?.map(r=><fieldset key={r.revisionId} disabled={loading}><legend>{r.revisionLabel}</legend>
        {r.priceVersions.map((p,i)=><label key={p.id}><input type="checkbox" checked={plans[r.revisionId]?.includes(p.id)??false} onChange={e=>onPlans?.({...plans,[r.revisionId]:r.priceVersions.filter(v=>v.id===p.id?e.target.checked:plans[r.revisionId]?.includes(v.id)).map(v=>v.id)})}/>{i+1} · {p.name}</label>)}
      </fieldset>)}
      <fieldset disabled={loading}><legend>经销报价可选信息</legend>{(Object.keys(customerFields) as CustomerField[]).map(key=><label key={key}><input type="checkbox" checked={fields.includes(key)} onChange={e=>onFields?.(e.target.checked?[...fields,key]:fields.filter(f=>f!==key))}/>{customerFields[key]}</label>)}</fieldset>
      <small>加工报价显示工价。多个报价版本打包为 ZIP。凭证和内部估算不导出。</small></>:<>
      <div className="qc-export-revision"><span>报价版本</span><strong>{revisionLabel}</strong></div>
      <fieldset disabled={loading}>
        <legend>导出范围</legend>
        <label className={scope === "all" ? "is-selected" : ""}>
          <input type="radio" name="quote-export-scope" value="all" checked={scope === "all"} onChange={() => onScopeChange("all")} />
          <span><strong>全部价格版本</strong><small>每个价格版本生成一个 Sheet</small></span>
        </label>
        <label className={scope === "current" ? "is-selected" : ""}>
          <input type="radio" name="quote-export-scope" value="current" checked={scope === "current"} onChange={() => onScopeChange("current")} />
          <span><strong>当前价格版本</strong><small>只导出当前正在查看的价格版本</small></span>
        </label>
      </fieldset>
      </>}
      {guardMode !== "clean" && <p className="qc-export-warning">{guardMode === "new" ? "请先保存报价后再导出。" : "未保存的修改不会包含在“导出已保存版本”中。"}</p>}
    </div>
  </Modal>;
}

function TemplateSettings(){
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function upload(file:File){
    if(busy)return;
    if(file.size>1500000){setMessage("模板不得超过 1.5 MB");return;}
    if(!window.confirm("校验通过后将替换全局默认经销报价模板，继续？"))return;
    if (nextDeskEnabled()) { setBusy(true); setMessage("正在校验模板…"); }
    try{
      const content=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);
      });
      await workspaceRequest("customer-template",{content});
      setMessage("已校验并设为默认模板");
    }catch(e){setMessage(String(e));}
    finally{setBusy(false);}
  }
  return <details><summary>编辑经销报价模板</summary>
    <a href="/api/v1/quotes/customer-template" download>下载当前 Excel 模板</a>
    <p>编辑后请保留必需标题和空白数据区域，上传单页 .xlsx 文件。</p>
    <label>校验并设为默认<input type="file" accept=".xlsx" disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(file)void upload(file);e.target.value="";}}/></label>
    <p role="status">{message}</p>
  </details>;
}
