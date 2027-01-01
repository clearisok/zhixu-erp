"use client";
import { Archive, ArchiveRestore, Settings } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { QuotePageSettings } from "./quote-page-settings";
import {useOutputPicker} from "./fx-ledger/outputs";
import {nextDeskEnabled} from "@/features/quote-center/authority/quote-authority";
import {Quotes, QuoteTaskFilter, SwitchView} from "@/features/next-desk/boards";
import { Checkbox } from "@/components/foundation/checkbox";
import { DeferredModule } from "@/components/foundation/deferred-module";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useProtectedRouter as useRouter } from "@/components/foundation/server-navigation-protection";
import { AppShell, Button, Card, DataTable, ErrorState, FloatingMenu, FormItem, LoadingState, PageContainer, Toolbar, type DataColumn } from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import { quoteAuthority } from "../authority/quote-authority";
import { fileQuote, quoteServerClient, QuoteServerError, type QuoteServerListItem, type QuoteServerPage } from "../server/quote-server-client";
import { DirectQuoteCreateButton } from "./quote-direct-create";
import { customerBatchExport, downloadCustomerFile, internalSummaryExport } from "../server/customer-export-client";
import { type BusinessColumn, type EstimateColumn } from "../model/quote-business-view";
import { listTablePreference, loadServerListPreferences, normalizeServerListPreferences, saveServerListPreferences, type ServerListPreferences } from "../server/list-preferences";
import { ListFieldSettingsModal } from "./quote-settings-modals";
import { ServerSummaryModal } from "./server-summary-modal";
import { applyPresentedTablePreference, presentedListColumns, fittedPresentedTablePreference, presentedMinWidth, presentedWidth, presentedWidthKey } from "../server/list-presentation";
import {Modal} from "@/components/foundation";
import {EventDialog} from './fx-ledger/events';
import {ReviewQueue} from './fx-ledger/review';
import {FxDialog} from "./fx-dialog";
import {QuoteComparison} from "./quote-comparison";
import type {Comparison} from "../model/quote-comparison";
import {TargetDialog,workspaceRequest} from "./price-records";
import {changeQuote} from "../server/quote-server-client";
import { ServerListCell, serverListHeader } from "./server-list-cell";
import { createListImageLoader } from "../server/list-image-loader";
import { readQuoteBoard, rememberQuoteBoard, type QuoteBoardPosition, type QuoteBoardQuery } from "../server/quote-board-return";
import { boardTasks, type BoardTaskCounts } from "../model/board-tasks";

const loadBrowserList = () => import("./quote-list").then(m => ({ default: m.QuoteList }));
const loadPricing = () => import("./quote-order-pricing").then(m => ({ default: m.QuoteOrderPricingDialog }));
const loadProcessing = () => import("./processing-quote-push").then(m => ({ default: m.ProcessingQuotePushDialog }));

const safeError = (error: unknown) => error && typeof error === "object" && "status" in error ? `Server HTTP ${String(error.status)}；无 Browser fallback。` : "Server 读取失败或数值无法安全转换；无 Browser fallback。";
function readPreferences(user: string, permissions: Parameters<typeof loadServerListPreferences>[2]) {
  if (!user || typeof window === "undefined") return null;
  try { return loadServerListPreferences(window.localStorage, user, permissions); }
  catch { return null; }
}
function ServerList() {
  const session = useServerSession();
  return <ScopedServerList key={JSON.stringify([session.user?.id, session.permissions])} />;
}
function ScopedServerList() {
  const router = useRouter();
  const session = useServerSession();
  const userId = session.user?.id ?? "";
  const identityScope = JSON.stringify([userId, session.permissions]);
  const imageLoader = useMemo(() => createListImageLoader({ scope: identityScope }), [identityScope]);
  useEffect(() => () => imageLoader.dispose(), [imageLoader]);
  const [storedPreferences, setStoredPreferences] = useState<ServerListPreferences | null>(() => readPreferences(userId, session.permissions));
  const preferences = useMemo(() => normalizeServerListPreferences(userId, session.permissions, storedPreferences?.userId === userId ? storedPreferences : undefined), [userId, session.permissions, storedPreferences]);
  const visibleBusinessColumns = preferences.columnOrder.filter(k => preferences.visibleColumns.includes(k));
  const columnSignature = visibleBusinessColumns.join(",");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [priceDialog,setPriceDialog]=useState<"adjust"|"history"|null>(null);
  const [summaryError, setSummaryError] = useState("");
  const persistPreferences = (next: ServerListPreferences) => {
    try { setStoredPreferences(saveServerListPreferences(window.localStorage, next, session.permissions)); }
    catch { setStoredPreferences(next); setBatchMessage("浏览器未能保存设置，本次打开期间有效。"); }
  };
  const [comparison,setComparison]=useState<Comparison[]>([]);
  const [target,setTarget]=useState<QuoteServerListItem|null>(null);
  const [rows, setRows] = useState<QuoteServerListItem[]>([]);
  const [page, setPage] = useState<QuoteServerPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const next = nextDeskEnabled();
  const params = useSearchParams();
  const [resume, setResume] = useState(() => next ? readQuoteBoard(session, params) : undefined);
  const [query, setQuery] = useState<QuoteBoardQuery>(() => resume?.query ?? { search: "", type: "", status: "", offset: 0 });
  const [taskCounts, setTaskCounts] = useState<BoardTaskCounts>();
  const [board, setBoard] = useState(() => next && (params.get("view") === "board" ||
    (params.get("view") !== "detail" && preferences.defaultView !== "detail")));
  const [pageSettings, showSettings] = useState(false);
  const [archived, setArchived] = useState(() => next && params.get("filing") === "archived");
  const [currentRow, setCurrentRow] = useState<QuoteServerListItem>();
  const boardCurrent = useCallback((row?: QuoteServerListItem) => {
    setCurrentRow(row);
    if (row) setResume(undefined);
  }, []);
  const reloaded = useRef<Pick<QuoteServerListItem, "id" | "version"> | undefined>(undefined);
  function refreshBoard(position: QuoteBoardPosition, automatic: boolean, notice?: string) {
    if (notice) setBatchMessage(notice);
    const row = rows.find(item => item.id === position.selectedId);
    if (!row || (automatic && reloaded.current?.id === row.id && reloaded.current.version === row.version)) return;
    reloaded.current = { id: row.id, version: row.version };
    setResume({ query, position, archived });
    setRetry(n => n + 1);
  }
  const [filingRow, promptFiling] = useState<QuoteServerListItem>();
  const [filingBusy, setFilingBusy] = useState(false);
  const filingAction = archived ? "恢复跟进" : "归档";
  const FolderIcon = archived ? ArchiveRestore : Archive;
  const clearTask = () => {
    setTaskCounts(undefined);
    setQuery(q => q.task ? { ...q, task: undefined, offset: 0 } : q);
  };
  const changeView = (value: boolean) => {
    if (!value) clearTask();
    setBoard(value);
  };
  const changeRange = (value: boolean) => {
    setArchived(value);
    setTaskCounts(undefined);
    setQuery(q => ({ ...q, task: undefined, offset: 0 }));
    setSelected({});
    setCurrentRow(undefined);
    setBatchMessage("");
    setPage(null);
    setRows([]);
  };
  async function submitFiling(row: QuoteServerListItem) {
    if (filingBusy) return;
    setFilingBusy(true);
    try {
      await fileQuote(row, !archived, userId);
      setBatchMessage(row.quoteCode + (archived ? " 已恢复跟进" : " 已移至我的归档"));
    } catch (cause) {
      if (cause instanceof QuoteServerError && cause.status === 401) session.invalidate();
      setBatchMessage(cause instanceof QuoteServerError
        ? cause.message : "未能确认归档结果，请核对跟进中和已归档列表。");
    } finally {
      setFilingBusy(false);
      promptFiling(undefined);
      setRetry(r => r + 1);
    }
  }
  function openQuote(row: QuoteServerListItem, position?: QuoteBoardPosition, sheet = false) {
    const path = "/quote-center/detail?id=" + encodeURIComponent(row.id);
    if (!next) return router.push(path);
    const scope = "view=" + (board ? "board" : "detail") + (archived ? "&filing=archived" : "")
      + (position ? "&back=" + rememberQuoteBoard(session, { query, archived, position }) : "");
    // Both the editor's back link and browser Back return to the transient view, without saving a preference.
    window.history.replaceState(window.history.state, "", "/quote-center?" + scope);
    const prices = !sheet && row.summary?.quoteType !== "processing" && (session.hasPermission("commercial.sale.view") || session.hasPermission("quote.cost.view"));
    const rowId = position?.price?.rowId;
    const focus = rowId && session.hasPermission("commercial.sale.view") ? "&row=" + encodeURIComponent(rowId) : "";
    router.push(path + "&" + scope + (prices ? "&prices=1" + focus : ""));
  }
  const rowButtons = (row: QuoteServerListItem) => <>
    <Button variant="text" onClick={() => openQuote(row)}>{next && !selectionMode ? "打开" : "打开报价 →"}</Button>
    {next && !selectionMode && <Button variant="text" iconOnly title={filingAction}
      aria-label={filingAction + " " + row.quoteCode} onClick={() => promptFiling(row)}>
      <FolderIcon size={16} />
    </Button>}
  </>;
  const tableContainer = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  useEffect(() => {
    const node = tableContainer.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, error, board]);
  const [selectionMode,setSelectionMode]=useState<"zip"|"summary"|"processing"|"copy"|"compare"|null>(null);
  const workbench = next && board && !selectionMode;
  const [processingOpen,setProcessingOpen]=useState(false);
  const [selected,setSelected]=useState<Record<string,{version:number;label:string;quoteType?:string}>>({});
  const [batchBusy,setBatchBusy]=useState(false);
  const [batchMessage,setBatchMessage]=useState("");
  const batchPending=useRef(false);
  const [fxOpen,setFxOpen]=useState(false),[reviewOpen,setReviewOpen]=useState(false);
  const pricePicker=useOutputPicker(next&&session.hasPermission("commercial.sale.view"));
  const outputItems=()=>Object.entries(selected).map(([quoteId,v])=>({quoteId,expectedVersion:v.version}));
  const canCompare = !next || (session.hasPermission("quote.cost.view") && session.hasPermission("estimate.view")
    && session.hasPermission("commercial.sale.view") && session.hasPermission("commercial.labor.view"));
  async function compare(){
    setBatchBusy(true);
    try{
      const outputs=await pricePicker.choose(outputItems());if(!outputs)return;
      setComparison(await workspaceRequest<Comparison[]>("compare",{items:Object.entries(selected).map(([id,v])=>({id,version:v.version,output:outputs.get(id)}))}));
    }
    catch(e){setBatchMessage(String(e));}finally{setBatchBusy(false);}
  }
  const [copyStyle,setCopyStyle]=useState<string|null>(null);
  const [copyError,setCopyError]=useState("");
  const copySelected=async()=>{
    const [id]=Object.keys(selected);
    const styleNo=copyStyle;
    if(!styleNo?.trim()||!id||batchBusy)return;
    setBatchBusy(true);
    try{
      const result=await changeQuote(id,selected[id].version,{action:"copy",styleNo});
      router.push("/quote-center/detail?id="+encodeURIComponent(result.quote.id));
    }catch(error){setCopyError(error instanceof Error?error.message:"复制未完成，请刷新核对");}
    finally{setBatchBusy(false);}
  };
  const choose=(items:QuoteServerListItem[],checked:boolean)=>{
    const next:typeof selected=selectionMode==="copy"?{}:{...selected};for(const row of items){if(selectionMode==="processing"&&row.summary?.quoteType!=="processing")continue;if(checked)next[row.id]={version:row.version,label:row.summary?.quoteStyleNo||row.quoteCode,quoteType:row.summary?.quoteType};else delete next[row.id];}
    if(Object.keys(next).length>25){setBatchMessage("最多选择 25 张；未截断或改变原选择。");return;}
    setSelected(next);setBatchMessage("");
  };
  const exportBatch=async()=>{
    if(batchPending.current)return;batchPending.current=true;setBatchBusy(true);setBatchMessage("");
    const items=Object.entries(selected).map(([quoteId,value])=>({quoteId,expectedVersion:value.version}));
    try{
      const outputs=await pricePicker.choose(items);if(!outputs)return;
      const result=await customerBatchExport(items.map(i=>({...i,output:outputs.get(i.quoteId)})));if(result.file)downloadCustomerFile(result.file);
      setBatchMessage(`选中 ${result.report.selected} / 成功 ${result.report.success} / 失败 ${result.report.failed.length}${result.report.failed.map(f=>`；${selected[items[f.index].quoteId].label} (${items[f.index].quoteId}): ${f.code}`).join("")}${result.report.warnings.map(w=>`；${selected[items[w.index].quoteId].label}: ${w.count} 项警告（见 ZIP 清单）`).join("")}${!result.file?"；全失败，不提供空 ZIP":"；已生成项不是全库同时快照"}`);
    }catch(cause){setBatchMessage(cause instanceof Error?cause.message:"Server 批量导出未完成；无 Browser fallback");}
    finally{batchPending.current=false;setBatchBusy(false);}
  };
  const exportSummary = async (columns: BusinessColumn[], rowMode: "quote" | "price-version", estimateColumns: EstimateColumn[]) => {
    if (batchPending.current) return;
    batchPending.current = true; setBatchBusy(true); setSummaryError("");
    try {
      const outputs=columns.some(c=>c==="garmentPrice"||c==="confirmedGarment")||estimateColumns.includes("estimateDifference")||estimateColumns.includes("estimateTotal")
        ?await pricePicker.choose(outputItems()):new Map();
      if(!outputs)return;
      const file = await internalSummaryExport({ items:outputItems().map(i=>({...i,output:outputs.get(i.quoteId)})), columns, rowMode, estimateColumns });
      downloadCustomerFile(file); setSummaryOpen(false); setBatchMessage("内部汇总文件已生成；不代表 Server 已确认保存到本机。");
    } catch (cause) { setSummaryError(cause instanceof Error ? cause.message : "Server 汇总未完成；无 Browser fallback"); }
    finally { batchPending.current = false; setBatchBusy(false); }
  };
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { setLoading(true); setError(""); });
    if (!session.hasPermission("quote.view")) return;
    void quoteServerClient.list({
      ...query, limit: 25,
      ...(next ? { filing: archived ? "archived" as const : "active" as const, board: workbench } : {}),
      task: workbench && !archived ? query.task ?? "all" : undefined,
      ...(columnSignature ? { columns: columnSignature.split(",") as BusinessColumn[] } : {}),
    }).then((result) => {
      if (!active) return;
      if (result.page.total === undefined || result.quotes.some((row) => !row.summary)) throw new Error("Incomplete Server summary");
      if (next && !result.quotes.length && query.offset && query.offset >= result.page.total) {
        setQuery(q => ({ ...q, offset: Math.max(0, Math.ceil(result.page.total! / 25) - 1) * 25 }));
        return;
      }
      const counts = result.taskCounts;
      setTaskCounts(counts && boardTasks.some(task => counts[task] !== undefined) ? counts : undefined);
      setRows(result.quotes); setPage(result.page);
    }).catch((cause) => { if (active) { if (cause instanceof QuoteServerError && cause.status === 401) session.invalidate(); setError(safeError(cause)); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, retry, session, columnSignature, next, archived, workbench]);
  const extra:DataColumn<QuoteServerListItem>[]=[];
  if(session.hasPermission("estimate.view")&&session.hasPermission("quote.cost.view"))extra.push({key:"estimate",header:"估算成本",width:96,align:"right",render:row=><span className="qc-list-estimate" title={row.estimateSource}>{row.estimateDisplay ?? (row.estimate==null?"—":"¥"+row.estimate.toFixed(2))}</span>});
  if(session.hasPermission("commercial.sale.view"))extra.push({key:"target",header:"目标价",width:126,align:"right",render:row=><Button disabled={!row.plans?.length} variant="text" onClick={()=>setTarget(row)}>{row.plans?.map(p=>p.target==null?"—":"¥"+Number(p.target).toFixed(2)).join(" / ")||"填写"}</Button>});
  const compactExtras = containerWidth > 0 && containerWidth < 1314 && preferences.presentation === "original";
  const fixedWidths={...Object.fromEntries(extra.map(c=>[c.key,compactExtras ? 76 : c.width??100])),...(selectionMode?{select:56}:{}),action:92};
  const reserved=Object.values(fixedWidths).reduce((sum,value)=>sum+value,0);
  const fittedTable=fittedPresentedTablePreference(preferences,containerWidth,reserved);
  const displayedTable:ReturnType<typeof fittedPresentedTablePreference>={...fittedTable,columnOrder:[...(selectionMode?["select"]:[]),...fittedTable.columnOrder,...extra.map(c=>c.key),"action"],columnWidths:{...fittedTable.columnWidths,...fixedWidths}};
  const beginSelection=(mode:"zip"|"summary"|"processing"|"copy"|"compare")=>{clearTask();setSelectionMode(mode);setSelected({});setBatchMessage("");if(mode==="processing")setQuery(q=>({...q,type:"processing",offset:0}));};
  const modalWidths = (value: ServerListPreferences) => {
    const fitted = fittedPresentedTablePreference(value, containerWidth, reserved);
    return { ...listTablePreference(value).columnWidths, ...Object.fromEntries(presentedListColumns(value).map(({key}) => [presentedWidthKey(value,key),fitted.columnWidths[key]])) };
  };
  const defaults = normalizeServerListPreferences(userId, session.permissions);
  const columns: DataColumn<QuoteServerListItem>[] = [
    ...(selectionMode?[{key:"select",header:"选择",width:56,minWidth:56,sticky:"left" as const,render:(row:QuoteServerListItem)=><Checkbox aria-label={`选择 ${row.id}`} disabled={batchBusy||(selectionMode==="processing"&&row.summary?.quoteType!=="processing")} checked={Boolean(selected[row.id])} onChange={e=>choose([row],e.target.checked)} />}]:[]),
    ...presentedListColumns(preferences).map(({ key, fields }) => {
      const leftSummary = (fields.length > 1 && fields.every(field => ["fabricCost", "trimCost", "labor"].includes(field)));
      return {
      key, header: rows.length&&rows.every(r=>r.summary?.quoteType==='processing')&&fields.includes('fabricCost')?'报价工价':serverListHeader(fields),
      className: leftSummary ? "qc-server-left-summary" : undefined,
      minWidth: presentedMinWidth(key, fields, preferences.presentation === "original"),
      width: displayedTable.columnWidths[key],
      align: (!leftSummary && (fields.includes("confirmedGarment")||fields.every(field => ["quantity", "fabricCost", "trimCost", "labor", "garmentPrice", "confirmedLabor", "confirmedGarment"].includes(field))) ? "right" : "left") as "left" | "right",
      render: (row: QuoteServerListItem) => <ServerListCell fields={fields} row={row} imageLoader={imageLoader} />,
    }; }),
    ...extra,
    { key: "action", header: "操作", minWidth: 92, width: 92, sticky: "right", render: row => next && !selectionMode ? <div className="wn-filing-row">{rowButtons(row)}</div> : rowButtons(row) },
  ];
  return <AppShell title="报价中心" headerActions={<>
      {next && <Button iconOnly variant="text" aria-label="报价中心设置" title="报价中心设置" disabled={!!selectionMode}
        onClick={() => showSettings(true)}><Settings size={19} /></Button>}
      <FloatingMenu className="qc-list-more-actions" menuClassName="qc-list-more-menu" label="更多报价操作" trigger={next ? <>···<span className="wn-more-label">更多</span></> : undefined}>
        {next && session.hasPermission("order.view")&&session.hasPermission("commercial.sale.view")&&<Button variant="text" onClick={()=>setReviewOpen(true)}>订单价格复核</Button>}
        {session.hasPermission("settings.brand.edit")&&session.hasPermission("quote.revision.update")&&<Button variant="text" onClick={()=>setFxOpen(true)}>汇率事件</Button>}
        {(!next || !selectionMode) && <Button variant="text" className={next ? "wn-compare-menu" : ""} onClick={()=>beginSelection("compare")}>款式报价对比</Button>}
        {workbench && currentRow && !loading && !error && <Button variant="text" onClick={() => promptFiling(currentRow)}>{archived ? "恢复当前报价" : "归档当前报价"}</Button>}
        {next && !selectionMode && <Button variant="text" onClick={() => changeRange(!archived)}>{archived ? "返回跟进中" : "查看已归档"}</Button>}
        {session.hasPermission("quote.create")&&session.hasPermission("quote.cost.view")&&<Button variant="text" onClick={()=>beginSelection("copy")}>复制报价</Button>}
        <Button disabled={batchBusy||!session.hasPermission('quote.export')||!session.hasPermission('quote.cost.view')} variant="text" onClick={()=>beginSelection('zip')}>批量客户报价</Button>
        <Button disabled={batchBusy||!session.hasPermission('quote.export')} variant="text" onClick={()=>beginSelection('summary')}>内部报价汇总</Button>
        <Button disabled={batchBusy||!session.hasPermission('order.processing.consume')} variant="text" onClick={()=>beginSelection('processing')}>推送加工订单</Button>
        {!next && <Button disabled={batchBusy} variant="text" onClick={()=>setSettingsOpen(true)}>列表页面设置</Button>}
        <Button variant="text" onClick={()=>setPriceDialog('adjust')}>批量调整订单成交价</Button>
        <Button variant="text" onClick={()=>setPriceDialog('history')}>订单调价历史</Button>
        <Button disabled={batchBusy} variant="text" onClick={() => persistPreferences({ ...preferences, presentation: preferences.presentation === "original" ? "fields" : "original" })}>{preferences.presentation === "original" ? "独立字段视图" : "原版组合视图"}</Button>
      </FloatingMenu>
      {next && !selectionMode && <Button variant="secondary" className="wn-compare" onClick={() => beginSelection("compare")}>款式报价对比</Button>}
      <DirectQuoteCreateButton /></>}><PageContainer className="qc-quote-center-page qc-server-business-list">
    {next && !selectionMode && <SwitchView label="方案工作台" board={board} set={changeView} />}
    {pageSettings && <QuotePageSettings initial={preferences.defaultView ?? "board"}
      close={() => showSettings(false)}
      columns={() => { showSettings(false); changeView(false); setSettingsOpen(true); }}
      save={defaultView => {
        setBatchMessage("");
        persistPreferences({ ...preferences, defaultView });
        showSettings(false);
      }} />}
    {filingRow && <Modal open closeDisabled={filingBusy} title={archived ? "恢复跟进" : "归档报价"} onClose={() => { if (!filingBusy) promptFiling(undefined); }}
      footer={<><Button variant="secondary" disabled={filingBusy} onClick={() => promptFiling(undefined)}>取消</Button>
        <Button disabled={filingBusy} onClick={() => void submitFiling(filingRow)}>{filingBusy ? "正在保存…" : filingAction}</Button></>}>
      <strong>{filingRow.summary?.quoteStyleNo} · {filingRow.quoteCode}</strong>
      <p>{archived ? "这份报价将回到你的跟进列表。" : "仅从你的跟进列表移出。可随时在「已归档」中恢复，其他人的列表和关联订单保持不变。"}</p>
    </Modal>}
    <Toolbar className="qc-quote-toolbar" search={<label className="qc-search-field"><span aria-hidden="true">⌕</span><input aria-label="搜索报价" placeholder="全库搜索编号、款号、款名、品牌、业务员" value={query.search} onChange={(event) => setQuery({ ...query, search: event.target.value, offset: 0 })} /></label>}
      actions={workbench && !archived && taskCounts && <QuoteTaskFilter counts={taskCounts} selected={query.task}
        onChange={task => setQuery(q => ({ ...q, task, offset: 0 }))} />}
      resultSummary={page ? `${archived ? "已归档 · " : ""}显示 ${page.count} / ${page.total} 条` : ""} mobileFilterTitle="报价筛选"
      moreFilters={<>{next && <FormItem label="报价范围"><select aria-label="报价范围" className="qc-control" value={archived ? "archived" : "active"}
        disabled={!!selectionMode} onChange={e => changeRange(e.target.value === "archived")}>
        <option value="active">跟进中</option><option value="archived">已归档</option>
      </select></FormItem>}<FormItem label="报价类型"><select className="qc-control" value={query.type} onChange={(event) => setQuery({ ...query, type: event.target.value, offset: 0 })}><option value="">全部类型</option><option value="distribution">经销</option><option value="processing">加工</option></select></FormItem><FormItem label="报价状态"><select className="qc-control" value={query.status} onChange={(event) => setQuery({ ...query, status: event.target.value, offset: 0 })}><option value="">全部状态</option><option value="draft">草稿</option><option value="quoting">报价中</option><option value="partially_confirmed">部分确认</option><option value="confirmed">已确认</option></select></FormItem></>} />
    {selectionMode&&<div className="qc-batch-selection-toolbar qc-server-selection-context">{selectionMode!=="copy"&&<Button disabled={batchBusy||loading} onClick={()=>choose(rows,true)}>本页全选</Button>}{selectionMode==="compare"?<><Button disabled={!canCompare||batchBusy||Object.keys(selected).length<2} onClick={()=>void compare()}>横向对比</Button>{!canCompare&&<span role="status">对比需要报价成本、估算成本、销售价和工价查看权限</span>}</>:selectionMode==="copy"?<Button disabled={batchBusy||Object.keys(selected).length!==1} onClick={()=>{setCopyError("");setCopyStyle("");}}>复制所选报价（选一张）</Button>:selectionMode==='zip'?<Button disabled={batchBusy||!Object.keys(selected).length||!session.hasPermission('quote.export')||!session.hasPermission('quote.cost.view')} onClick={()=>void exportBatch()}>生成客户报价 ZIP</Button>:selectionMode==='summary'?<Button disabled={batchBusy||!Object.keys(selected).length} onClick={()=>{setSummaryError('');setSummaryOpen(true);}}>打开内部汇总</Button>:<Button disabled={batchBusy||!Object.keys(selected).length} onClick={()=>setProcessingOpen(true)}>确认推送所选报价</Button>}<Button variant="secondary" disabled={batchBusy||processingOpen} onClick={()=>{setSelectionMode(null);setSelected({});setBatchMessage('');}}>退出选择</Button><span>已选 {Object.keys(selected).length} / 25 · 支持跨页</span></div>}{batchMessage&&<p role="status">{batchMessage}</p>}
    {pricePicker.modal}
    {processingOpen&&<DeferredModule key={identityScope} load={loadProcessing} label="加载加工推送" onCancel={()=>setProcessingOpen(false)} componentProps={{selection:Object.entries(selected).map(([quoteId,v])=>({quoteId,expectedVersion:v.version})),onClose:()=>{setProcessingOpen(false);setRetry(v=>v+1);},onDone:()=>setRetry(v=>v+1)}}/>}


    {priceDialog!==null && <DeferredModule key={identityScope+priceDialog} load={loadPricing} label="加载订单调价" onCancel={()=>setPriceDialog(null)} componentProps={{open:true,historyOnly:priceDialog==="history",onClose:()=>setPriceDialog(null)}}/>}
    <ListFieldSettingsModal open={settingsOpen} settings={preferences} tablePreference={{...listTablePreference(preferences),columnWidths:modalWidths(preferences)}} defaultVisibleColumns={defaults.visibleColumns} defaultColumnWidths={modalWidths(defaults)} defaultColumnOrder={defaults.columnOrder}
      getWidthOptions={(draft, order, restored) => {
        const current = { ...(restored ? normalizeServerListPreferences(userId, session.permissions) : draft), visibleColumns: draft.visibleColumns, presentation: restored ? "original" as const : draft.presentation, columnOrder: order as BusinessColumn[] };
        return presentedListColumns(current).map(({ key, fields }) => ({ key: presentedWidthKey(current, key), label: serverListHeader(fields), min: presentedMinWidth(key, fields, current.presentation === "original"), width: presentedWidth(current, key) }));
      }}
      onClose={() => setSettingsOpen(false)} onSave={(next, table, restored, widthEdited) => {
        const fill = restored && !widthEdited;
        persistPreferences({ ...next, defaultView: preferences.defaultView, widthMode: fill ? "fill" : "manual", presentation: restored ? "original" : preferences.presentation, columnOrder: table.columnOrder as BusinessColumn[], columnWidths: fill ? defaults.columnWidths : table.columnWidths, groupWidths: fill ? {} : Object.fromEntries(Object.entries(table.columnWidths).filter(([key]) => key.startsWith("group."))) });
        setSettingsOpen(false);
      }} />
    {copyStyle!==null&&<Modal open title={"复制报价 · "+(Object.values(selected)[0]?.label??"")} onClose={()=>{if(!batchBusy)setCopyStyle(null);}} onSubmit={copySelected} footer={<>
      <Button variant="secondary" disabled={batchBusy} onClick={()=>setCopyStyle(null)}>取消</Button>
      <Button type="submit" disabled={batchBusy||!copyStyle.trim()}>创建独立 V1</Button></>}>
      <FormItem label="新款号" required><input className="qc-control" maxLength={200} value={copyStyle} onChange={e=>setCopyStyle(e.target.value)} /></FormItem>
      <p>复制默认报价版本的全部价格方案。客户确认、订单、估算、目标价和附件均不复制。</p>
      {copyError&&<p role="alert">{copyError}</p>}
    </Modal>}
    {reviewOpen&&<ReviewQueue key={identityScope} onClose={()=>setReviewOpen(false)}/>}
    {next&&fxOpen&&<EventDialog key={identityScope} onClose={()=>setFxOpen(false)} onSaved={()=>{setRetry(n=>n+1);setSelectionMode(null);setSelected({});}}/>}
    {!next&&fxOpen&&<FxDialog key={identityScope} onClose={()=>setFxOpen(false)} onSaved={()=>{setRetry(n=>n+1);setSelectionMode(null);setSelected({});setBatchMessage("汇率调整已生效，关联订单已同步");}}/>}
    {target&&<TargetDialog row={target} editable={session.hasPermission("quote.edit")&&session.hasPermission("commercial.sale.edit")} onClose={()=>setTarget(null)} onSaved={()=>setRetry(n=>n+1)}/>}
    {comparison.length>0&&<QuoteComparison columns={comparison} onClose={()=>setComparison([])}/>}
    {summaryOpen && <ServerSummaryModal processingOnly={Object.values(selected).every(v=>v.quoteType==='processing')} visibleColumns={visibleBusinessColumns} permissions={session.permissions} busy={batchBusy} error={summaryError} onClose={() => { if (!batchBusy) setSummaryOpen(false); }} onGenerate={(columns, mode, estimate) => void exportSummary(columns, mode, estimate)} />}
    {!session.hasPermission("quote.view") ? <ErrorState permission title="Server HTTP 403 · 需要 quote.view" /> : loading ? <LoadingState label="读取 Server 报价" /> : error ? <ErrorState title="Server 报价不可用" description={error} onRetry={() => setRetry(retry + 1)} /> : <>{workbench?<Quotes refresh={refreshBoard} key={identityScope} initialPosition={query === resume?.query ? resume.position : undefined} onCurrent={boardCurrent} onFile={promptFiling} archived={archived} rows={rows} open={openQuote} picture={row=><ServerListCell fields={["styleImage"]} row={row} imageLoader={imageLoader}/>} target={session.hasPermission("commercial.sale.view")?setTarget:undefined}/>:<Card className="qc-list-card"><div ref={tableContainer} className="qc-server-table-container"><DataTable layout="fixed" columns={columns} rows={rows} rowKey={(row) => row.id} ariaLabel="报价列表" tablePreference={displayedTable} onTablePreferenceChange={next => persistPreferences(applyPresentedTablePreference(preferences, next))} onRowActivate={selectionMode ? undefined : row => openQuote(row)} renderRecord={row => <div className="qc-server-quote-record">{selectionMode && <Checkbox aria-label={`选择 ${row.id}`} checked={Boolean(selected[row.id])} disabled={batchBusy} onChange={event => choose([row], event.target.checked)} />}{presentedListColumns(preferences).map(column => <div key={column.key}><small>{serverListHeader(column.fields)}</small><ServerListCell fields={column.fields} row={row} imageLoader={imageLoader} /></div>)}{extra.map(c=><div key={c.key}><small>{c.header}</small>{c.render(row)}</div>)}{rowButtons(row)}</div>} emptyTitle={next ? (archived ? "暂无归档报价" : "暂无匹配报价") : "暂无 Server 报价"} emptyDescription={next ? undefined : "用户主动新建后才会出现；旧 Browser 报价不会补入。"} /></div></Card>}<div className="qc-batch-selection-toolbar"><Button variant="secondary" disabled={batchBusy||!query.offset} onClick={() => setQuery({ ...query, offset: Math.max(0, query.offset - 25) })}>上一页</Button><span>本页 {page?.count} / 总计 {page?.total}</span><Button variant="secondary" disabled={batchBusy||!page || query.offset + page.count >= (page.total ?? 0)} onClick={() => setQuery({ ...query, offset: query.offset + 25 })}>下一页</Button></div></>}
  </PageContainer></AppShell>;
}
export function ProductionQuoteList() { return quoteAuthority() === "server" ? <ServerList /> : <DeferredModule load={loadBrowserList} label="加载报价列表" componentProps={{}} />; }
