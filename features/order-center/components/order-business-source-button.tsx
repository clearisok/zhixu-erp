"use client";
import {nextDeskEnabled} from '@/features/quote-center/authority/quote-authority';
import {extended,type FxRange,type FxIntent,type FxIntentState} from '@/features/quote-center/model/fx-ledger';
import {call,useLedger,send,rate,money,Loading,Grid} from '@/features/quote-center/components/fx-ledger/shared';
import {units} from '@/features/next-desk/model';
import './order-color-matching.css';
import {PriceRanges,PriceTotal} from '@/features/quote-center/components/fx-ledger/ranges';
import {ReviewDialog} from '@/features/quote-center/components/fx-ledger/review';
import {FollowUpAdoption} from '@/features/quote-center/components/fx-ledger/follow-up-adoption';
import {OrderSourceError,orderPricingRequest} from './order-business-source-request';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button,DescriptionList,FormItem,Modal} from '@/components/foundation';
import {useServerSession} from '@/features/server-auth';
import {useServerNavigationProtection,useProtectedRouter} from '@/components/foundation/server-navigation-protection';
import type {readOrderBusinessSource,previewOrderBusinessSource} from '../../../server/sales-orders/business-source-service';
import type {listOrderSourceQuotes,readOrderSourceOptions} from '../../../server/quotes/order-source-candidates';

type State=Awaited<ReturnType<typeof readOrderBusinessSource>>;
type Preview=Awaited<ReturnType<typeof previewOrderBusinessSource>>;
type Options=Awaited<ReturnType<typeof readOrderSourceOptions>>;
type QuoteRow=Awaited<ReturnType<typeof listOrderSourceQuotes>>['items'][number];
type Selection={kind:'quote';quoteId:string;revisionId:string;priceVersionId?:string;priceId?:string;assignments?:{colorId:string;priceVersionId:string;priceId?:string}[]};
type Command={selection:Selection;requestId:string;expectedVersion:number;fingerprint:string;reason:string};
export {OrderSourceError,orderPricingRequest};
const messages:Record<string,string>={fx_basis_changed:'成交、交期、财务状态或锁价已变化，请重新核对价格。',order_commands_frozen:'当前环境只读。',permission_denied:'没有维护来源或查看价格的权限。',business_source_changed:'报价或颜色已变化，请重新预览。',order_commercial_frozen:'已完成或已取消订单不能更改商业依据。',commercial_confirmation_required:'报价尚未完成价格确认。',order_quote_business_type_conflict:'报价与订单业务类型不一致。',order_color_price_mapping_required:'请为每个颜色选择已确认的价格方案。',order_color_identity_ambiguous:'来源有同名颜色，暂不能唯一匹配，请先核对颜色明细。',source_change_requires_quote_center:'订单已有成交条件，请在报价中心选择关联订单进行调整。',order_colors_changed:'颜色明细已变化，请重新读取。'};
export function OrderBusinessSourceButton({orderId,businessType,readOnly,onGuardChange,quoteContextId,onSourceSaved}:{orderId:string;businessType?:string;readOnly:boolean;onGuardChange:(blocked:boolean)=>void;quoteContextId?:string;onSourceSaved?:()=>void}){
 const session=useServerSession(),router=useProtectedRouter(),alive=useRef(true),lock=useRef(false),epoch=useRef(0);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[state,setState]=useState<State|null>(null),[enabled,setEnabled]=useState(false),[step,setStep]=useState(1),[discard,setDiscard]=useState(false);
 const [search,setSearch]=useState(''),[rows,setRows]=useState<QuoteRow[]>([]),[offset,setOffset]=useState(0),[more,setMore]=useState(false),[options,setOptions]=useState<Options|null>(null),[revisionId,setRevisionId]=useState(''),[editedPlans,setAssignments]=useState<Record<string,string>|null>(null),[wholeVersion,setWholeVersion]=useState('');
 const [reason,setReason]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[pending,setPending]=useState<Command|null>(null),[notice,setNotice]=useState('');
 const path=quoteContextId?`/api/v1/quotes/${encodeURIComponent(quoteContextId)}/orders/${encodeURIComponent(orderId)}/business-source`:`/api/v1/sales-orders/${encodeURIComponent(orderId)}/business-source`;
 const permitted=['order.commercial.adopt','quote.view','commercial.sale.view','commercial.labor.view',...(quoteContextId?['quote.order_price.adjust','commercial.sale.edit']:[])].every(p=>session.permissions.includes(p as typeof session.permissions[number]));
 const editable=permitted&&!readOnly&&enabled&&(!state?.commercial.current||Boolean(quoteContextId));
 const dirty=open&&Boolean(options||pending||reason);
 useServerNavigationProtection({blocked:dirty||busy,message:'来源维护尚未完成，请先保存、关闭或核对原来源请求。'});
 useLayoutEffect(()=>{onGuardChange(dirty||busy);return()=>onGuardChange(false);},[dirty,busy,onGuardChange]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 async function run(fn:(e:number)=>Promise<void>){if(lock.current)return;const e=epoch.current;lock.current=true;setBusy(true);setError('');try{await fn(e);}catch(x){if(alive.current&&e===epoch.current){if(x instanceof OrderSourceError&&x.status===401)session.invalidate();setError(x instanceof OrderSourceError?(messages[x.code]??`未完成（${x.code}），请核对后再试。`):'结果尚未核实，请读取当前状态或用原请求重试。');}}finally{lock.current=false;if(alive.current&&e===epoch.current)setBusy(false);}}
 async function load(e:number){const [data,control]=await Promise.all([orderPricingRequest<State>(path),orderPricingRequest<{mode:string}>('/api/v1/order-command-state')]);if(e!==epoch.current)return;setState(data);setEnabled(control.mode==='enabled');}
 async function searchQuotes(e:number,next=0){const data=await orderPricingRequest<Awaited<ReturnType<typeof listOrderSourceQuotes>>>(`/api/v1/order-source-quotes?${new URLSearchParams({search,offset:String(next),type:businessType==='processing'?'processing':'distribution'})}`);if(e!==epoch.current)return;setRows(data.items);setOffset(next);setMore(data.hasMore);}
 const next=nextDeskEnabled()&&businessType!=='processing'&&session.hasPermission('order.view')&&session.hasPermission('commercial.sale.view');
 const [reviewing,review]=useState(false);
 const [adopting,setAdopting]=useState(false);
 const intent=useLedger<FxIntentState>('intent',{orderId},next&&editable&&open&&!quoteContextId&&step===1);
 const ranges=useLedger<FxRange>('ranges',{orderId,quoteId:options?.quoteId},next&&open&&!!options&&step>1);
 const price=(id:string)=>ranges.value?.options.find(o=>o.revisionId===revisionId&&o.priceVersionId===id);
 const link=(id:string)=>price(id)?.price?.id?{priceId:price(id)!.price!.id}:{};
 const priceLabel=(v:{id:string;salePrice?:string|null;laborPrice?:string|null})=>next&&price(v.id)?(price(v.id)?.reason||'汇率 '+rate(price(v.id)?.price?.rate)+' · 成交 '+money(price(v.id)?.price?.confirmed)):v.salePrice??v.laborPrice;
 const revision=options?.revisions.find(r=>r.id===revisionId),versions=revision?.versions.filter(v=>v.confirmed)??[];
 // Inherit only from the adopted revision or a follow-up verified by the server.
 // A manual change takes precedence even if the pricing calendar is reloaded.
 const current=state?.commercial.current;
 const matching=next&&!!state?.colors.length&&step>1&&!!options;
 const inherited=ranges.value?.inherited;
 const original=next&&quoteContextId&&current&&current.quoteId===options?.quoteId
   ? current.revisionId===revisionId ? current.lines
     : inherited?.revisionId===revisionId&&inherited.version===current.version ? inherited.assignments : undefined
   : undefined;
 const assignments:Record<string,string>=editedPlans??Object.fromEntries(
   (original??[]).filter(line=>line.colorId&&revision?.versions.some(plan=>plan.id===line.priceVersionId))
     .map(line=>[line.colorId,line.priceVersionId]));
 function assignAll(pv:string){setWholeVersion(pv);setAssignments(Object.fromEntries((state?.colors??[]).map(c=>[c.id,pv])));setPreview(null);}
 function initializePlans(pv:string){
   if(next&&quoteContextId&&state?.colors.length){
     setAssignments(null);
     setWholeVersion('');
     setPreview(null);
   }else assignAll(pv);
 }
 const selection=():Selection=>({kind:'quote',quoteId:options!.quoteId,revisionId,...(state?.colors.length?{assignments:state.colors.map(c=>({colorId:c.id,priceVersionId:assignments[c.id]??'',...link(assignments[c.id]??'')}))}:{priceVersionId:wholeVersion,...link(wholeVersion)})});
 const selectedPlans=state?.colors.length?state.colors.map(c=>({colorId:c.id,priceVersionId:assignments[c.id]??''})):[{colorId:null,priceVersionId:wholeVersion}];
 const sameFollowUp=!!quoteContextId&&current?.quoteId===options?.quoteId&&inherited?.revisionId===revisionId&&
   inherited.version===current?.version&&inherited.assignments.length===selectedPlans.length&&
   selectedPlans.every(l=>inherited.assignments.some(a=>a.colorId===l.colorId&&a.priceVersionId===l.priceVersionId));
 const complete=selectedPlans.every(l=>!!l.priceVersionId);
 const ambiguous=state?.colors.some(c=>c.ambiguous);
 const canRemember=next&&editable&&businessType==='ainuoke_contract'&&!quoteContextId&&!!state&&!state.commercial.current;
 const planOptions=next&&revision?.versions.map(plan=>
   <option key={plan.id} value={plan.id} disabled={!plan.confirmed&&!canRemember}>
     {plan.name}{!plan.confirmed?' · 待确认':!state?.colors.length?' · '+priceLabel(plan):''}
   </option>);
 const unconfirmed=next&&selectedPlans.some(l=>l.priceVersionId&&!versions.some(v=>v.id===l.priceVersionId));
 const blocked=next&&(!ranges.value||ambiguous||!complete||unconfirmed||selectedPlans.some(l=>price(l.priceVersionId)?.reason));
 const allowSaveChoice=canRemember&&complete&&!ambiguous&&blocked&&!!ranges.value;
 async function remember(){if(!options||!allowSaveChoice)return;await send('remember',{orderId,selection:{quoteId:options.quoteId,revisionId,assignments:selectedPlans}},crypto.randomUUID());setNotice('已暂存方案选择，尚未采用价格。');setOptions(null);setStep(1);intent.reload()}
 const readOptions=(id:string)=>orderPricingRequest<Options>(`/api/v1/quotes/${encodeURIComponent(id)}/order-source-options`);
 async function restore(e:number,s:FxIntent,followId?:string){
   // A contract can stop following before the latest revision. Recheck its
   // saved color mapping and the actual follow-up destination on reopen.
   const [data,latest]=await Promise.all([readOptions(s.quoteId),call<FxIntentState>('intent',{orderId})]);
   if(epoch.current!==e)return;
   const target=data.revisions.find(r=>r.id===(followId??s.revisionId));
   const saved=latest.selection;
   const plans=new Map(saved?.assignments.map(line=>[line.colorId,line.priceVersionId]));
   if(!target||saved?.quoteId!==s.quoteId||saved.revisionId!==s.revisionId||
     (followId&&latest.followUp?.revisionId!==followId)||plans.size!==s.assignments.length||
     s.assignments.some(l=>plans.get(l.colorId)!==l.priceVersionId||!target.versions.some(v=>v.id===l.priceVersionId))){
     intent.reload();
     setError('报价版本或方案已变化，请重新核对。');return;
   }
   setOptions(data);setStep(2);setRevisionId(target.id);
   setAssignments(Object.fromEntries(s.assignments.map(x=>[x.colorId??'',x.priceVersionId])));
   setWholeVersion(s.assignments.every(x=>x.priceVersionId===s.assignments[0].priceVersionId)?s.assignments[0].priceVersionId:'');
 }
 async function choose(e:number,id:string){
   const data=await readOptions(id);
   if(e!==epoch.current)return;
   setOptions(data);setRevisionId(data.defaultRevisionId);
   const plans=data.revisions.find(r=>r.id===data.defaultRevisionId)?.versions??[];
   // A pending plan may belong to a different color on the same contract.
   const choices=next?plans:plans.filter(v=>v.confirmed);
   initializePlans(choices.length===1&&choices[0].confirmed?choices[0].id:'');
   setStep(2);
 }
 async function save(e:number,command:Command){setPending(command);try{await orderPricingRequest(path,command);}catch(x){if(x instanceof OrderSourceError&&[400,403,409,410,422].includes(x.status)){setPending(null);setPreview(null);}throw x;}if(e!==epoch.current)return;setPending(null);setOptions(null);setPreview(null);setReason('');setNotice('报价来源和订单价格已保存。');setStep(1);
   if(onSourceSaved){setOpen(false);onSourceSaved();}else await load(e);
   window.dispatchEvent(new CustomEvent('order-pricing-changed',{detail:orderId}));
 }
 function close(){if(busy||pending){setError('请先核对当前请求结果。');return;}if(dirty){setDiscard(true);return;}setOpen(false);setError('');}
 async function previewSelection(e:number){
   if(sameFollowUp){setAdopting(true);return;}
   try{
     const p=await orderPricingRequest<Preview>(path+'/preview',selection());
     if(e===epoch.current){setPreview(p);setStep(3);}
   }catch(err){
     if(e===epoch.current&&err instanceof OrderSourceError&&err.code==='follow_up_required'){
       setAdopting(true);return;
     }
     throw err;
   }
 }
 if(adopting&&quoteContextId&&current&&revision)return <FollowUpAdoption
   order={{id:orderId,number:ranges.value?.contractNo??'',version:current.version,quoteId:quoteContextId}}
   revisionId={revisionId} from={state?.product?.revisionLabel||'原版'} to={revision.label}
   onClose={()=>setAdopting(false)}
   reload={()=>{setAdopting(false);ranges.reload();void run(load);}}
   onSaved={()=>{setAdopting(false);setOptions(null);setStep(1);setReason('');setPreview(null);setOpen(false);onSourceSaved?.();}}/>;
 const display=(v:{visibility:string;value?:{price:string|null;currency:string}}|undefined)=>!v?'待维护':v.visibility==='restricted'?'无权查看':v.value?.price===null?'按明细／不适用':`${v.value?.price} ${v.value?.currency} / 件`;
 return <><Button variant="secondary" size="compact" onClick={()=>{setOpen(true);setNotice('');void run(async e=>{await load(e);await searchQuotes(e);});}}>{quoteContextId?"更换报价依据":"维护来源"}</Button>
 <Modal open={open} title={matching?(step===2?"按颜色匹配价格方案":"核对逐色成交价"):"维护来源"} description={matching?[ranges.value?.contractNo&&"合同 "+ranges.value.contractNo,options?.quoteCode].filter(Boolean).join(" · "):state?.commercial.current&&!quoteContextId?'查看订单已采用的报价及价格依据。':`第 ${step} / 3 步 · 选择报价、匹配颜色、预览确认`} className={matching?"oc-source-modal oc-color-matching":"oc-source-modal"} onClose={close} footer={<><Button variant="secondary" disabled={busy||!!pending} onClick={close}>关闭</Button>{editable&&step>1&&!pending&&<Button variant="secondary" disabled={busy} onClick={()=>{setStep(step-1);setPreview(null);}}>上一步</Button>}{pending?<Button disabled={busy} onClick={()=>void run(e=>save(e,pending))}>原请求重试</Button>:editable&&step===3&&<Button disabled={busy||!preview||!reason.trim()} onClick={()=>preview&&void run(e=>save(e,{selection:selection(),requestId:crypto.randomUUID(),expectedVersion:preview.version,fingerprint:preview.fingerprint,reason}))}>确认维护来源</Button>}</>}>
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {state?.commercial.current&&!quoteContextId?<>
   <DescriptionList columns={2} items={[
     {key:'quote',label:'采用报价',value:state.product?.quoteCode??'历史报价'},
     {key:'revision',label:'报价版本',value:state.product?.revisionLabel??'—'},
     ...(!next||!current?.lines?.length?[
       ...(businessType==='processing'?[]:[{key:'sale',label:'实际成交价',value:display(state.commercial.current.sale)}]),
       {key:'labor',label:'确认工价',value:display(state.commercial.current.labor)}
     ]:[])
   ]}/>
   {next&&!!current?.lines?.length&&<div className="qc-fx fx5"><Grid label="已采用的逐色价格" heads={["颜色","件数","价格方案","实际成交价","确认工价"]}>
     {current.lines.map(line=><tr key={line.colorId??'whole'}>
       <td>{line.colorName??'全单'}</td>
       <td>{units(line.quantity)}</td>
       <td>{line.priceVersionName}</td>
       <td>{display(line.sale)}</td>
       <td>{display(line.labor)}</td>
     </tr>)}
   </Grid></div>}
   <p>{businessType==='processing'?'加工订单采用的报价与确认工价只读，新的客户下单请在报价中心登记加工批次。':'订单成交价与历史在此只读。调整成交价或更换报价依据，请进入报价中心的关联订单。'}</p>{next&&<Button onClick={()=>review(true)}>查看交期与成交依据</Button>} <a href={`/quote-center/detail?id=${encodeURIComponent(state.commercial.current.quoteId)}${next?'&prices=1&order='+encodeURIComponent(orderId):''}`}>打开关联报价 →</a></>:!editable?<p>{!permitted?'当前账号只可查看已授权的来源信息。':readOnly?'当前订单只读。':'正在核对操作状态…'}</p>:<fieldset disabled={busy||!!pending} className="oc-source-form">
 {step===1&&<>{intent.value?.selection&&(
   intent.value.followUp?<div className="oc-business-source-search">
     <span>原暂存 {intent.value.followUp.originalLabel} · 尚未采用</span>
     <Button onClick={()=>run(e=>restore(e,intent.value!.selection!,intent.value!.followUp!.revisionId))}>跟进 {intent.value.followUp.revisionLabel}</Button>
     <Button variant="secondary" onClick={()=>run(e=>restore(e,intent.value!.selection!))}>查看原暂存</Button>
   </div>:<Button variant="secondary" onClick={()=>run(e=>restore(e,intent.value!.selection!))}>继续上次暂存的报价选择</Button>
 )}{!quoteContextId&&businessType==="ainuoke_contract"&&session.hasPermission("quote.create")&&<Button variant="secondary" size="compact" onClick={()=>router.push(`/quote-center/new?sourceOrderId=${encodeURIComponent(orderId)}`)}>创建报价</Button>}<FormItem label="搜索报价"><div className="oc-business-source-search"><input className="qc-control" aria-label="搜索来源报价" placeholder="款号 品牌；空格表示同时包含" value={search} onChange={e=>setSearch(e.target.value)}/><Button onClick={()=>void run(e=>searchQuotes(e))}>搜索</Button></div></FormItem><div className="oc-source-table"><table><thead><tr>{(businessType==='processing'?['款号 / 报价','品牌','数量','确认工价','成衣交期','']:['款号 / 报价','品牌','数量','报价价格','确认工价','客户确认价','成衣交期','']).map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{rows.map(q=><tr key={q.id}><td>{q.styleNo}<small>{q.quoteCode}</small></td><td>{q.brand}</td><td>{q.business.quantity?.display??'—'}</td>{businessType!=='processing'&&<td>{q.business.garmentPrice?.display??'无权查看 / 不适用'}</td>}<td>{q.business.confirmedLabor?.display??'无权查看'}</td>{businessType!=='processing'&&<td>{q.business.confirmedGarment?.display??'无权查看'}</td>}<td>{q.deliveryDate??'—'}</td><td><Button size="compact" onClick={()=>void run(e=>choose(e,q.id))}>选择报价</Button></td></tr>)}</tbody></table></div><div className="oc-business-source-search"><Button variant="text" disabled={!offset} onClick={()=>void run(e=>searchQuotes(e,Math.max(0,offset-20)))}>上一页</Button><Button variant="text" disabled={!more} onClick={()=>void run(e=>searchQuotes(e,offset+20))}>下一页</Button></div></>}
 {step===2&&<>
   <FormItem label={matching?"报价版本":"报价修订"}>
     <select className="qc-control" value={revisionId} onChange={e=>{setRevisionId(e.target.value);initializePlans('');}}>
       {options?.revisions.filter(r=>r.type===(businessType==='processing'?'processing':'distribution')).map(r=><option key={r.id} value={r.id}>{r.label}</option>)}
     </select>
   </FormItem>
   {next&&state?.colors.length ? <div className="qc-fx fx5">
     <div className="fx5-bar">
       <span aria-live="polite">已匹配 {selectedPlans.filter(l=>l.priceVersionId).length} / {state.colors.length} 色</span>
       {state.colors.length>1&&<select className="qc-control fx5-end" aria-label="统一价格方案" value="" disabled={ambiguous}
         onChange={e=>assignAll(e.target.value)}>
         <option value="" disabled>批量应用到全部颜色</option>
         {planOptions}
       </select>}
     </div>
     <Grid label="按颜色匹配价格方案" heads={["合同颜色","件数",...(quoteContextId?["原方案"]:[]),"价格方案","客户确认价"]}>
       {state.colors.map(c=>{
         const selected=assignments[c.id]??'';
         const plan=revision?.versions.find(v=>v.id===selected);
         const applicable=price(selected);
         const amount=applicable ? applicable.price?.confirmed : plan?.salePrice;
         return <tr key={c.sourceLineIdentity}>
           <td>{c.colorName}{c.ambiguous&&<small>同名待核对</small>}</td>
           <td>{units(c.quantity)}</td>
           {quoteContextId&&<td>{state.commercial.current?.lines?.find(l=>l.colorId===c.id)?.priceVersionName??'—'}</td>}
           <td>
             <select className="qc-control" aria-label={c.colorName+'价格方案'} value={selected} disabled={c.ambiguous}
               onChange={e=>{setAssignments({...assignments,[c.id]:e.target.value});setPreview(null);}}>
               <option value="">待匹配</option>
               {planOptions}
             </select>
           </td>
           <td>{!plan?'—':!plan.confirmed?'待确认':applicable?.reason??(amount==null?'—':'¥'+money(amount))}</td>
         </tr>;
       })}
     </Grid>
     {ambiguous&&<p role="alert">合同中有同名颜色，请先核对颜色明细。</p>}
   </div> : <>
     <FormItem label={next?"全单价格方案":"统一应用价格方案"}>
       <select className="qc-control" aria-label="统一价格方案" value={wholeVersion} onChange={e=>assignAll(e.target.value)}>
         <option value="">{canRemember?'请选择方案':'请选择已确认方案'}</option>
         {next?planOptions:versions.map(v=><option key={v.id} value={v.id}>{v.name} · {businessType==='processing'?`工价 ${v.laborPrice}`:priceLabel(v)} </option>)}
       </select>
     </FormItem>
     {state?.colors.length?<div className="oc-source-table"><table><thead><tr><th>艾诺科颜色</th><th>数量</th><th>采用价格方案</th></tr></thead>
       <tbody>{state.colors.map(c=><tr key={c.sourceLineIdentity}>
         <td>{c.colorName}{c.ambiguous?'（同名待核对）':''}</td><td>{c.quantity}</td>
         <td><select className="qc-control" aria-label={c.colorName+'价格方案'} value={assignments[c.id]??''} onChange={e=>{setAssignments({...assignments,[c.id]:e.target.value});setPreview(null);}}>
           <option value="">待匹配</option>{versions.map(v=><option key={v.id} value={v.id}>{v.name} · {priceLabel(v)}</option>)}
         </select></td>
       </tr>)}</tbody></table></div>:<p>本订单暂无颜色明细，采用全单价格方案。</p>}
   </>}
   {next&&(ranges.value?<PriceRanges data={ranges.value} revisionId={revisionId} plans={revision?.versions??[]} onReview={()=>review(true)}/>:<Loading {...ranges}/>)}
   {unconfirmed&&<p role="status">{quoteContextId?"所选方案待客户确认，订单仍按原价计价。":"所选方案待客户确认，尚未采用价格。"}</p>}
   {allowSaveChoice&&<Button variant="secondary" onClick={()=>run(remember)}>暂存方案选择</Button>}
   <Button disabled={blocked} onClick={()=>void run(previewSelection)}>预览来源与价格</Button>
 </>}
 {step===3&&preview?.resets&&<div role="alert">
   {preview.resets.some(l=>l.negotiation)&&<p>改配后，<strong>{preview.resets.filter(l=>l.negotiation).map(l=>l.colorName||'全单').join('、')}</strong> 的议价差额将重置，按所选方案确认价成交。</p>}
   {preview.resets.some(l=>l.labor)&&<p>改配后，<strong>{preview.resets.filter(l=>l.labor).map(l=>l.colorName||'全单').join('、')}</strong> 的独立工价将被所选方案工价替代。</p>}
 </div>}
 {step===3&&preview&&<>{ranges.value&&<PriceTotal data={ranges.value} lines={preview.lines}/>}<p>{preview.quoteCode} · {preview.revisionLabel} · {businessType==='processing'?'确认工价':next&&new Set(preview.lines.map(l=>l.priceVersionId)).size>1?'按颜色匹配价格方案':preview.pricingMode==='uniform'?'统一成交价':'按颜色定价'}</p><div className="oc-source-table"><table><thead><tr><th>颜色</th><th>方案</th>{next&&<><th>件数</th><th>汇率</th><th>客人确认价</th></>}{businessType!=='processing'&&<th>成交价</th>}{matching&&<th>金额（元）</th>}<th>工价</th></tr></thead><tbody>{preview.lines.map((l,i)=><tr key={i}><td>{l.colorName??'全单'}</td><td>{l.priceVersionName}</td>{next&&<><td>{units(l.quantity??ranges.value?.quantity??null)}</td><td>{rate(price(l.priceVersionId)?.price?.rate)}</td><td>{money(price(l.priceVersionId)?.price?.confirmed??l.sale.value?.price)}</td></>}{businessType!=='processing'&&<td>{quoteContextId?`原成交 ${display(state?.commercial.current?.lines?.find(old=>old.colorId===l.colorId)?.sale??state?.commercial.current?.sale)} → `:""}{display(l.sale)}</td>}{matching&&<td>{l.quantity&&l.sale.value?.price!=null?money(extended(l.sale.value.price,l.quantity)):'—'}</td>}<td>{display(l.labor)}</td></tr>)}</tbody></table></div><FormItem label="维护说明" required><textarea className="qc-control" maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></FormItem></>}
 </fieldset>}
 </Modal>{reviewing&&<ReviewDialog orderId={orderId} fromOrder onSaved={()=>{ranges.reload();setPreview(null);if(step===3)setStep(2)}} onClose={()=>review(false)}/>}<Modal open={discard} title="放弃来源选择" onClose={()=>setDiscard(false)} footer={<><Button variant="secondary" onClick={()=>setDiscard(false)}>继续编辑</Button><Button onClick={()=>{setDiscard(false);setStep(1);setOptions(null);setPreview(null);setReason('');setOpen(false);}}>放弃并关闭</Button></>}><p>尚未保存的选择将被放弃。</p></Modal></>;
}
