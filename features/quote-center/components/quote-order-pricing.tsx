"use client";
import {useServerNavigationProtection} from '@/components/foundation/server-navigation-protection';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Button,FormItem,Modal,StatusTag} from '@/components/foundation';
import {nextDeskEnabled} from '../authority/quote-authority';
import './quote-order-pricing.css';
import {useServerSession} from '@/features/server-auth';
import {orderPricingRequest,OrderSourceError,OrderBusinessSourceButton} from '@/features/order-center/components/order-business-source-button';
import type {listQuoteOrderPrices,previewSaleAdjustment,readSaleAdjustmentHistory,readSaleAdjustmentReceipt,SaleRule} from '../../../server/sales-orders/sale-adjustment-service';
import {QuoteOrderLaborDialog} from './quote-order-labor-dialog';
import {priceOperationLocks} from '../server/price-operation-locks';
import {saleReceipt,saleReceiptComplete,saleOriginalTargets} from '../server/sale-receipt';

type Row=Awaited<ReturnType<typeof listQuoteOrderPrices>>['items'][number];
type Preview=Awaited<ReturnType<typeof previewSaleAdjustment>>;
type History=Awaited<ReturnType<typeof readSaleAdjustmentHistory>>;
type Receipt=Awaited<ReturnType<typeof readSaleAdjustmentReceipt>>;
const priceText=(v:{visibility:string;value?:{price:string|null;currency:string}}|undefined)=>v?.visibility==='restricted'?'无权查看':v?.value?.price===null?'不适用':v?.value?`${v.value.price} ${v.value.currency}`:'—';
export function PriceAdjustmentHistory({quoteId,salesOrderId,refresh=0}:{quoteId?:string;salesOrderId?:string;refresh?:number}){
 const session=useServerSession(),[history,setHistory]=useState<History|null>(null),[error,setError]=useState(''),[offset,setOffset]=useState(0),[loadedScope,setLoadedScope]=useState('');
 const scope=JSON.stringify([quoteId,salesOrderId,session.user?.id,session.permissions]);
 useEffect(()=>{let active=true;if(!session.hasPermission('quote.view')||!session.hasPermission('order.view'))return;
 void orderPricingRequest<History>('/api/v1/order-price-adjustments?'+new URLSearchParams({...quoteId?{quoteId}:{},...salesOrderId?{salesOrderId}:{},offset:String(offset)})).then(v=>{if(active){setHistory(v);setLoadedScope(scope);setError('');}}).catch(()=>{if(active){setHistory(null);setError('调价历史暂不可用。');}});return()=>{active=false;};},[scope,offset,refresh,quoteId,salesOrderId,session]);
  return (
    <section
      aria-label="订单调价历史"
      data-history-empty={(loadedScope === scope && history?.items.length === 0 && offset === 0 && !error) || undefined}
    >
      <h3>订单调价历史</h3>
      {error && <p role="status">{error}</p>}
      {loadedScope === scope && history?.items.length ? (
        <div className="oc-source-table qo-history">
          <table aria-label="成交价调整历史">
            <thead>
              <tr>
                <th>时间 / 操作</th>
                <th>订单</th>
                <th>调整前 → 调整后</th>
                <th>原因 / 操作人</th>
                <th>结果</th>
              </tr>
            </thead>
            <tbody>
              {history.items.map((h, i) => (
                <tr key={h.operationId + "-" + h.salesOrderId + "-" + i}>
                  <td>
                    {h.createdAt}
                    <small>操作 {h.operationId.slice(0, 8)}</small>
                  </td>
                  <td data-label="订单">{h.orderNo}</td>
                  <td data-label="价格变化">
                    {h.after.map((line, j) => (
                      <div key={j}>
                        {line.colorName ?? "全单"}：
                        {priceText(
                          (
                            h.before.find((before) => before.colorId === line.colorId) ??
                            h.before.find((before) => before.colorId === null)
                          )?.sale,
                        )}{" "}
                        → {priceText(line.sale)}
                      </div>
                    ))}
                  </td>
                  <td data-label="调整原因">
                    {h.reason ?? "说明受限"}
                    <small>{h.actor}</small>
                  </td>
                  <td data-label="结果">
                    {h.status === "updated" ? "已调整" : h.status === "unchanged" ? "价格相同" : "未完成"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : history ? (
        <p>暂无订单议价记录。</p>
      ) : null}
      <div className="oc-business-source-search">
        <Button size="compact" variant="text" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 50))}>
          上一页历史
        </Button>
        <Button size="compact" variant="text" disabled={!history?.hasMore} onClick={() => setOffset(offset + 50)}>
          下一页历史
        </Button>
      </div>
    </section>
  );
}
export function QuoteOrderPriceEntry({quoteId,disabled=false,laborOnly=false}:{quoteId:string;disabled?:boolean;laborOnly?:boolean}){
 const session=useServerSession();const [open,setOpen]=useState(false);return <><Button size="compact" variant="secondary" disabled={disabled} onClick={()=>setOpen(true)}>关联订单</Button><QuoteOrderPricingDialog key={quoteId+session.user?.id+JSON.stringify(session.permissions)} open={open} onClose={()=>setOpen(false)} quoteId={quoteId} laborOnly={laborOnly}/></>;
}
export function QuoteOrderPricingDialog(props:{open:boolean;onClose:()=>void;quoteId?:string;historyOnly?:boolean;laborOnly?:boolean}){
 const session=useServerSession(),[mode,setMode]=useState<'sale'|'labor'>(()=>props.laborOnly||!session.hasPermission('commercial.sale.view')?'labor':'sale');
 const laborAvailable=Boolean(props.quoteId)&&['quote.view','order.view','commercial.labor.view'].every(key=>session.permissions.includes(key as typeof session.permissions[number]));
 if(!props.open)return null;
 if(props.quoteId&&(props.laborOnly||laborAvailable&&mode==='labor'))return <QuoteOrderLaborDialog key={props.quoteId+session.user?.id+JSON.stringify(session.permissions)} quoteId={props.quoteId} onClose={props.onClose} onSale={()=>setMode('sale')} saleAvailable={!props.laborOnly&&session.hasPermission('commercial.sale.view')}/>;
 return <SaleOrderPricingDialog {...props} laborAvailable={laborAvailable} onLabor={()=>setMode('labor')}/>;
}
function SaleOrderPricingDialog({open,onClose,quoteId,historyOnly=false,laborAvailable,onLabor}:{open:boolean;onClose:()=>void;quoteId?:string;historyOnly?:boolean;laborAvailable:boolean;onLabor:()=>void}){
 const session=useServerSession(),lock=useRef(false),mounted=useRef(true);
 const [rows,setRows]=useState<Row[]>([]),[selected,setSelected]=useState<Record<string,Row>>({}),[search,setSearch]=useState(''),[offset,setOffset]=useState(0),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[step,setStep]=useState(1),[tab,setTab]=useState(historyOnly?'history':'orders'),[sourceGuard,setSourceGuard]=useState(false);
 const [searchDraft, setSearchDraft] = useState("");
 const [pendingBody,setPendingBody]=useState<{requestId:string;body:object}|null>(null);
 const [otherPricePending,setOtherPricePending]=useState(false),[pendingUnavailable,setPendingUnavailable]=useState(false);
 const [rule,setRule]=useState<SaleRule>({kind:'amount',value:'0'}),[reason,setReason]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[previewDirty,setPreviewDirty]=useState(false),[overrides,setOverrides]=useState<Record<string,Record<string,string>>>({}),[pendingId,setPendingId]=useState<string|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null),[historyRefresh,setHistoryRefresh]=useState(0);
 const allowed=!otherPricePending&&!pendingUnavailable&&['quote.order_price.adjust','commercial.sale.view','commercial.sale.edit','quote.view','order.view'].every(p=>session.permissions.includes(p as typeof session.permissions[number]));
 const pendingKey=`zhixu.server.order-price.pending.v1.${session.user?.id??'anonymous'}`;
 useServerNavigationProtection({blocked:open&&(busy||Boolean(pendingId)||pendingUnavailable||sourceGuard),message:sourceGuard?'来源维护尚未完成，请先保存或核对原来源请求。':'订单调价正在处理或结果尚未确认，请先核对原调价回执。'});
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{if(!open)return;let active=true;void Promise.resolve().then(()=>{if(!active)return;try{setOtherPricePending(priceOperationLocks(window.sessionStorage,session.user?.id??'anonymous').labor);const saved=window.sessionStorage.getItem(pendingKey);if(saved){const v=JSON.parse(saved);if(typeof v.requestId==='string'){setPendingId(v.requestId);setMessage('存在待核对的调价请求，请先读取原回执。');}else{setPendingUnavailable(true);setMessage('本机原调价记录不完整，已阻止新调价，请保留原记录并核对。');}}}catch{setPendingUnavailable(true);setMessage('本机请求恢复记录不可读取，请先核对历史。');}});return()=>{active=false;};},[open,pendingKey,session.user?.id]);
 useEffect(()=>{if(!pendingId)return;const protect=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',protect);return()=>window.removeEventListener('beforeunload',protect);},[pendingId]);
 const run=useCallback(async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await fn();}catch(e){if(e instanceof OrderSourceError&&(e.status===401||e.status===403)){setRows([]);setPreview(null);setSelected({});setOverrides({});setReceipt(null);if(e.status===401)session.invalidate();else void session.refresh();}if(mounted.current)setMessage(e instanceof OrderSourceError?`操作未完成（${e.code}），请重新核对。`:'请求结果未确认。请读取原回执；不会自动重新调价。');}finally{lock.current=false;if(mounted.current)setBusy(false);}},[session]);
 const load=useCallback(async(next=0)=>{const v=await orderPricingRequest<Awaited<ReturnType<typeof listQuoteOrderPrices>>>('/api/v1/quote-order-prices?'+new URLSearchParams({...quoteId?{quoteId}:{},search,offset:String(next)}));if(mounted.current){setRows(v.items);setOffset(next);setMore(v.hasMore);}},[quoteId,search]);
 useEffect(()=>{let active=true;void Promise.resolve().then(()=>{if(active&&open&&!historyOnly)void run(()=>load());});return()=>{active=false;};},[open,quoteId,historyOnly,run,load]);
 function findOrders(){if(searchDraft===search)void run(()=>load());else setSearch(searchDraft);}
 function sourceSaved(row: Row) {
   // Invalidate this order's draft without losing selections on other pages.
   setRows(items => items.filter(item => item.id !== row.id));
   setSelected(items => { const next = { ...items }; delete next[row.id]; return next; });
   setOverrides(items => { const next = { ...items }; delete next[row.id]; return next; });
   setPreview(null);
   setHistoryRefresh(v => v + 1);
   void run(async () => {
     try {
       await load(offset);
       setMessage(row.orderNo + " 的报价依据和成交价已更新。");
     } catch (err) {
       if (err instanceof OrderSourceError && [401, 403].includes(err.status)) throw err;
       setMessage(row.orderNo + " 已更新，列表读取失败，请重新查询。");
     }
   });
 }
 function choose(row:Row,checked:boolean){const next={...selected};if(checked)next[row.id]=row;else delete next[row.id];if(Object.keys(next).length>25){setMessage('每次最多选择25张订单。');return;}setSelected(next);setPreview(null);setOverrides({});}
 async function makePreview(){if(!newSaleAllowed())return;const p=await orderPricingRequest<Preview>('/api/v1/order-price-adjustments/preview',{rule,items:Object.keys(selected).map(salesOrderId=>({salesOrderId,...(preview?.items.filter(i=>i.status==='ready').find(i=>i.salesOrderId===salesOrderId)?{expectedVersion:preview.items.filter(i=>i.status==='ready').find(i=>i.salesOrderId===salesOrderId)!.expectedVersion}:{}),...(overrides[salesOrderId]?{overrides:Object.entries(overrides[salesOrderId]).map(([color,price])=>({colorId:color==='__all__'?null:color,price}))}:{})}))});if(!mounted.current)return;setPreview(p);setPreviewDirty(false);setStep(2);const draft:Record<string,Record<string,string>>={};for(const item of p.items)if(item.status==='ready')draft[item.salesOrderId]=Object.fromEntries(item.after.map(l=>[l.colorId??'__all__',l.sale.visibility==='allowed'?l.sale.value.price??'':'']));setOverrides(draft);}
 function clearPending(){window.sessionStorage.removeItem(pendingKey);setPendingId(null);setPendingBody(null);setReceipt(null);setHistoryRefresh(v=>v+1);}
 async function verify(){if(!pendingId)return;const v=saleReceipt(await orderPricingRequest<unknown>(`/api/v1/order-price-adjustments/requests/${pendingId}`),pendingId);setReceipt(v);if(v.state==='not_found')setMessage('尚未找到原请求回执。请稍后再次核对，不据此认定未提交。');}
 async function submit(){if(!preview||previewDirty||!newSaleAllowed())return;const requestId=crypto.randomUUID(),items=preview.items.filter(i=>i.status==='ready').map(i=>({salesOrderId:i.salesOrderId,expectedVersion:i.expectedVersion,fingerprint:i.fingerprint,overrides:Object.entries(overrides[i.salesOrderId]??{}).map(([color,price])=>({colorId:color==='__all__'?null:color,price}))}));
  window.sessionStorage.setItem(pendingKey,JSON.stringify({requestId}));if(JSON.parse(window.sessionStorage.getItem(pendingKey)??'{}').requestId!==requestId)throw Error('Request recovery unavailable');setPendingId(requestId);
  const body={requestId,reason,rule,items};setPendingBody({requestId,body});await sendOriginal(requestId,body);
 }
 async function sendOriginal(requestId:string,body:object){
  const originalOrderIds=saleOriginalTargets(body);const result=await orderPricingRequest<{operationId:string;items:{salesOrderId:string;status:string}[]}>('/api/v1/order-price-adjustments',body);setHistoryRefresh(v=>v+1);setStep(3);setMessage(`已处理 ${result.items.filter(i=>['updated','unchanged'].includes(i.status)).length} 张；未完成 ${result.items.filter(i=>!['updated','unchanged'].includes(i.status)).length} 张。`);
  const v=saleReceipt(await orderPricingRequest<unknown>(`/api/v1/order-price-adjustments/requests/${requestId}`),requestId,{operationId:result.operationId,orderIds:originalOrderIds});setReceipt(v);if(saleReceiptComplete(v))clearPending();
 }

 const switchLabor=()=>{if(busy||sourceGuard||pendingId||pendingUnavailable)return;if((preview||reason||Object.keys(selected).length)&&!window.confirm('放弃未保存的成交价调整输入？'))return;onLabor();};
 function newSaleAllowed(){const locks=priceOperationLocks(window.sessionStorage,session.user?.id??'anonymous');if(!allowed||locks.sale||locks.labor||sourceGuard){setMessage('请先核对原价格请求，当前不能开始新的成交价调整。');return false;}return true;}
 const closeDialog=()=>{if(busy||sourceGuard||pendingId||pendingUnavailable)return;setStep(1);setPreview(null);setSelected({});setOverrides({});setReason('');onClose();};
 const readyCount=preview?.items.filter(i=>i.status==='ready').length??0;
  const desk = nextDeskEnabled();
  const closeBlocked = busy || sourceGuard || !!pendingId || pendingUnavailable;
  const selectedCount = Object.keys(selected).length;
  return (
    <Modal
      open={open}
      title={quoteId ? "关联订单与成交价" : "订单成交价管理"}
      description="仅调整所选订单的成交价，保留原报价方案和确认工价。"
      className={desk ? "oc-source-modal qo-prices" : "oc-source-modal"}
      onClose={closeDialog}
      closeDisabled={closeBlocked}
      footer={
        <>
          <Button variant="secondary" disabled={closeBlocked} onClick={closeDialog}>
            关闭
          </Button>
          {pendingId ? (
            <>
              <Button disabled={busy} onClick={() => void run(verify)}>
                核对原请求
              </Button>
              {pendingBody && (
                <Button
                  disabled={busy || !allowed}
                  onClick={() => void run(() => sendOriginal(pendingBody.requestId, pendingBody.body))}
                >
                  重试原提交
                </Button>
              )}
              <Button
                disabled={busy || !allowed || !receipt || receipt.state === "not_found"}
                onClick={() =>
                  void run(async () => {
                    await orderPricingRequest(`/api/v1/order-price-adjustments/requests/${pendingId}/resume`, {});
                    await verify();
                    setHistoryRefresh((v) => v + 1);
                  })
                }
              >
                继续原请求（仅未成功项）
              </Button>
              {receipt?.state === "recorded" && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    clearPending();
                    setStep(1);
                    setPreview(null);
                    setSelected({});
                  }}
                >
                  结束本次操作
                </Button>
              )}
            </>
          ) : (
            tab === "orders" &&
            allowed &&
            step !== 3 && (
              <>
                <Button
                  variant={desk && (step === 1 || previewDirty) ? "primary" : "secondary"}
                  disabled={busy || sourceGuard || !selectedCount}
                  onClick={() => void run(makePreview)}
                >
                  {step === 1 ? "预览调整" : "更新预览"}
                </Button>
                {step === 2 && (
                  <Button
                    disabled={busy || sourceGuard || !readyCount || previewDirty || !reason.trim()}
                    onClick={() => void run(submit)}
                  >
                    确认订单调价
                  </Button>
                )}
              </>
            )
          )}
        </>
      }
    >
      {message && <p role="status">{message}</p>}
      {otherPricePending && <p role="alert">存在未核实的工价请求，请先进入采用 USD 工价核对。</p>}
      {pendingId && <p>原请求：{pendingId}。刷新后可继续核对，系统不会自动重发。</p>}
      <div className="oc-business-source-search qo-tabs">
        <Button
          variant="text"
          aria-pressed={tab === "orders"}
          disabled={busy || sourceGuard}
          onClick={() => setTab("orders")}
        >
          关联订单
        </Button>
        <Button
          variant="text"
          aria-pressed={tab === "history"}
          disabled={busy || sourceGuard}
          onClick={() => setTab("history")}
        >
          调价历史
        </Button>
        {laborAvailable && (
          <Button size="compact" variant="secondary" disabled={closeBlocked} onClick={switchLabor}>
            采用 USD 工价
          </Button>
        )}
      </div>
      {tab === "history" ? (
        <PriceAdjustmentHistory key={quoteId ?? "global"} quoteId={quoteId} refresh={historyRefresh} />
      ) : pendingId ? (
        <>
          <p>请先核对原请求结果，再开始其他价格操作。</p>
          {receipt?.items.map((item) => (
            <p key={item.salesOrderId}>
              {item.salesOrderId}：{item.status}
              {"code" in item && item.code ? `（${item.code}）` : ""}
            </p>
          ))}
        </>
      ) : (
        <fieldset disabled={busy || sourceGuard} className="oc-source-form">
          {!allowed && <p>当前账号可查看关联订单及历史，没有订单议价权限。</p>}
          {step === 1 && (
            <>
              <div className="oc-business-source-search qo-search">
                <input
                  type="search"
                  aria-label="搜索关联订单"
                  className="qc-control"
                  value={searchDraft}
                  placeholder="搜索订单号、合同或款号"
                  maxLength={200}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      findOrders();
                    }
                  }}
                />
                <Button variant="secondary" onClick={findOrders}>
                  查询订单
                </Button>
                {allowed && (
                  <span className="qo-count" aria-live="polite">
                    已选 <b>{selectedCount}</b> / 25{(more || !!offset || selectedCount > rows.length) && " · 支持跨页"}
                  </span>
                )}
              </div>
              <div className="oc-source-table qo-orders">
                <table aria-label="关联订单">
                  <thead>
                    <tr>
                      <th>选择</th>
                      <th>订单</th>
                      <th>当前成交价</th>
                      <th>状态</th>
                      <th>报价依据</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id} data-selected={Boolean(selected[row.id])}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`选择订单 ${row.orderNo}`}
                            checked={Boolean(selected[row.id])}
                            disabled={!row.editable || busy || !allowed}
                            onChange={(e) => choose(row, e.target.checked)}
                          />
                        </td>
                        <td>
                          <strong>{row.orderNo}</strong>
                        </td>
                        <td data-label="当前成交价">
                          {row.pricing.length
                            ? row.pricing.map((line, index) => (
                                <div className="qo-color" key={line.colorId ?? index}>
                                  <span>
                                    {line.colorName ?? "全单"}
                                    {desk && <small>{line.priceVersionName}{line.quantity != null && " · " + Number(line.quantity).toLocaleString("zh-CN") + " 件"}</small>}
                                  </span>
                                  <b>{priceText(line.sale)}</b>
                                </div>
                              ))
                            : (row.sale ?? "无权查看")}
                        </td>
                        <td>
                          {desk ? (
                            <StatusTag tone={row.editable && allowed ? "success" : "neutral"}>
                              {row.editable && allowed ? "可议价" : "只读"}
                            </StatusTag>
                          ) : row.editable ? (
                            "可议价"
                          ) : (
                            "只读"
                          )}
                        </td>
                        <td>
                          <OrderBusinessSourceButton
                            key={row.id + row.version}
                            orderId={row.id}
                            businessType="ainuoke_contract"
                            quoteContextId={row.quoteId}
                            readOnly={!row.editable || !allowed}
                            onGuardChange={setSourceGuard}
                            onSourceSaved={desk ? () => sourceSaved(row) : undefined}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length && !message && (
                  <p className="qo-empty" role="status">
                    {busy ? "正在读取订单…" : search ? "未找到匹配的订单" : "暂无关联订单"}
                  </p>
                )}
              </div>
              {(!!offset || more) && (
                <div className="oc-business-source-search qo-pager">
                  <Button
                    size="compact"
                    variant="text"
                    disabled={!offset}
                    onClick={() => void run(() => load(Math.max(0, offset - 20)))}
                  >
                    上一页订单
                  </Button>
                  <span>第 {offset / 20 + 1} 页</span>
                  <Button size="compact" variant="text" disabled={!more} onClick={() => void run(() => load(offset + 20))}>
                    下一页订单
                  </Button>
                </div>
              )}
              {(!desk || allowed) && (
                <div className="qo-rule">
                  <FormItem label="统一调整规则">
                    <select
                      disabled={!allowed}
                      className="qc-control"
                      value={rule.kind}
                      onChange={(e) => {
                        setRule({ kind: e.target.value as SaleRule["kind"], value: "0" });
                        setOverrides({});
                        setPreview(null);
                      }}
                    >
                      <option value="amount">按金额增减</option>
                      <option value="percent">按百分比增减</option>
                      <option value="set">设为统一单价</option>
                    </select>
                  </FormItem>
                  <FormItem
                    label={
                      rule.kind === "percent"
                        ? "增减百分比（负数为降价）"
                        : rule.kind === "set"
                          ? "统一单价"
                          : "增减金额（负数为降价）"
                    }
                  >
                    <input
                      className="qc-control"
                      aria-label="调价规则数值"
                      disabled={!allowed}
                      inputMode="decimal"
                      value={rule.value}
                      onChange={(e) => {
                        setRule({ ...rule, value: e.target.value });
                        setOverrides({});
                        setPreview(null);
                      }}
                    />
                  </FormItem>
                </div>
              )}
            </>
          )}
          {step === 2 && preview && (
            <>
              <Button
                size="compact"
                variant="text"
                onClick={() => {
                  setStep(1);
                  setPreview(null);
                  setOverrides({});
                }}
              >
                返回订单选择
              </Button>
              <div className="oc-source-table qo-preview">
                <table aria-label="逐色成交价预览">
                  <thead>
                    <tr>
                      <th>订单</th>
                      <th>颜色 / 方案</th>
                      <th>当前成交价</th>
                      <th>拟成交价</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.items.map((item) =>
                      item.status === "failed" ? (
                        <tr key={item.salesOrderId}>
                          <td>{selected[item.salesOrderId]?.orderNo ?? item.salesOrderId}</td>
                          <td colSpan={3}>未就绪：{item.code}</td>
                        </tr>
                      ) : (
                        item.after.map((line, i) => (
                          <tr key={item.salesOrderId + "-" + i}>
                            <td>{selected[item.salesOrderId]?.orderNo ?? item.salesOrderId}</td>
                            <td data-label="颜色 / 方案">
                              {line.colorName ?? "全单"} · {line.priceVersionName}
                            </td>
                            <td data-label="当前成交价">{priceText(item.before[i].sale)}</td>
                            <td data-label="拟成交价">
                              <input
                                className="qc-control"
                                inputMode="decimal"
                                aria-label={`${selected[item.salesOrderId]?.orderNo} ${line.colorName ?? "全单"}拟成交价`}
                                value={overrides[item.salesOrderId]?.[line.colorId ?? "__all__"] ?? ""}
                                onChange={(e) => {
                                  setOverrides({
                                    ...overrides,
                                    [item.salesOrderId]: {
                                      ...overrides[item.salesOrderId],
                                      [line.colorId ?? "__all__"]: e.target.value,
                                    },
                                  });
                                  setPreviewDirty(true);
                                }}
                              />
                            </td>
                          </tr>
                        ))
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              {previewDirty && <p>修改后请点击“更新预览”，核对后才能提交。</p>}
              <FormItem label="议价原因" required>
                <textarea
                  className="qc-control"
                  value={reason}
                  maxLength={2000}
                  onChange={(e) => setReason(e.target.value)}
                />
              </FormItem>
            </>
          )}
          {step === 3 && (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setStep(1);
                  setSelected({});
                  setPreview(null);
                  setOverrides({});
                  setReason("");
                  void run(() => load());
                }}
              >
                继续选择订单
              </Button>
              <PriceAdjustmentHistory quoteId={quoteId} refresh={historyRefresh} />
            </>
          )}
        </fieldset>
      )}
    </Modal>
  );
}
