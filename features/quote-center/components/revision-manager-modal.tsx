"use client";

import { useMemo, useState } from "react";
import { Button, FormItem, Modal, SearchableSelect, StatusTag } from "@/components/foundation";
import { summarizeGarmentPrices, summarizeRevisionMetric } from "../model/quote-presentation";
import { getNextRevisionLabel, revisionLabelParts } from "../model/quote-revision-naming";
import { confirmationSummaryLabel } from "../model/quote-workflows";
import { BASE_PRICE_VERSION_NAME, type QuoteRevision, type QuoteRevisionReason, type SelectOption } from "../model/quote-view-model";
import type { EstimateCost } from "../model/quote-view-model";
import { readableEstimateQuote, type QuoteEditorData as Quote } from "../model/quote-editor-data";
import { EstimateCostPanel } from "./estimate-cost-panel";
import { nextDeskEnabled } from "../authority/quote-authority";
import { normalizeShortLabel } from "../model/quote-short-label";
import { QuoteShortLabelInput } from "./quote-short-label-input";
import { PermissionButton } from "@/features/permissions";
import type { RevisionOrderOptions, RevisionOrderSelection } from "../model/fx-ledger";
import { useLedger } from "./fx-ledger/shared";
import "./revision-follow-orders.css";

const reasonOptions: SelectOption[] = ["客户调价", "面料价格变化", "辅料价格变化", "工价调整", "交期变化", "基础信息调整", "其他"].map((label) => ({ value: label, label }));

function pieces(value: string | null) {
  return value == null ? "—" : Number(value).toLocaleString("zh-CN") + " 件";
}

export function RevisionLabel({ revision, className = "" }: { revision: QuoteRevision; className?: string }) {
  const parts = revisionLabelParts(revision);
  return <span className={`qc-revision-label ${className}`.trim()}>{parts.main}{parts.branch && <sup>{parts.branch}</sup>}{revision.note?.startsWith("汇率调整")&&<small>{revision.note}</small>}</span>;
}

function formatCreatedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

function confirmationText(revision: QuoteRevision) {
  const { confirmedCount, totalCount } = revision.confirmationSummary;
  return confirmedCount === 0 ? `0 / ${totalCount} 未确认` : `${confirmedCount} / ${totalCount} 已确认`;
}

type RevisionManagerModalProps = {
  serverError?: string;
  serverMode?: boolean;
  canViewSale?: boolean;
  selectOrders?: boolean;
  open: boolean;
  quote: Quote;
  viewedRevisionId: string;
  canUpdate: boolean;
  canViewEstimate: boolean;
  canEditEstimate: boolean;
  onClose: () => void;
  onSetDefault?: (revision: QuoteRevision) => void;
  onView: (revision: QuoteRevision) => void;
  onCanUpdate: (revision: QuoteRevision) => boolean;
  onCreate: (source: QuoteRevision, reason: QuoteRevisionReason, note: string, shortName?: string, followOrders?: RevisionOrderSelection) => Promise<void>;
  onEstimateChange: (estimate: EstimateCost) => void;
  onEstimateGenerate: (source: QuoteRevision, regenerate: boolean, sourcePriceVersionId?: string) => void;
  onEstimateSave?: () => Promise<void>;
  onEstimateIgnoreStale: () => void;
  onEstimateRestore: (historyId: string) => void;
};

export function RevisionManagerModal(props: RevisionManagerModalProps) {
  if (!props.open) return null;
  return <RevisionManagerDialog key={`${props.viewedRevisionId}-${props.quote.defaultRevisionId}`} {...props} />;
}

function RevisionManagerDialog({ selectOrders = false, serverMode = false, canViewSale = true, serverError, quote, viewedRevisionId, canUpdate, canViewEstimate, canEditEstimate, onClose, onSetDefault, onView, onCanUpdate, onCreate, onEstimateChange, onEstimateGenerate, onEstimateIgnoreStale, onEstimateRestore, onEstimateSave }: RevisionManagerModalProps) {
  const [selectedId, setSelectedId] = useState<string>(viewedRevisionId || quote.defaultRevisionId);
  const [mode, setMode] = useState<"overview" | "update">("overview");
  const [reason, setReason] = useState<QuoteRevisionReason | "">("");
  const [note, setNote] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [labelDraft, setLabelDraft] = useState<string | null>(null);
  const [labelRequired, setLabelRequired] = useState(false);
  const [composing, setComposing] = useState(false);
  const [copyDecisionOpen, setCopyDecisionOpen] = useState(false);
  const [copyBeforeUpdate, setCopyBeforeUpdate] = useState(true);
  const [sourcePriceId, setSourcePriceId] = useState("");

  const revisions = useMemo(() => [...quote.revisions].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()), [quote.revisions]);
  const estimateSelected = selectedId === "estimate-cost";
  const selected = revisions.find((revision) => revision.revisionId === selectedId) ?? revisions.find((revision) => revision.revisionId === quote.defaultRevisionId) ?? revisions[0];
  const [formNumber, setFormNumber] = useState(0);
  const [omitted, setOmitted] = useState<Set<string>>(new Set());
  const chooseOrders = !!(selectOrders && mode === "update" && selected?.baseInfo.quoteType === "distribution");
  const showHistory = selectOrders && mode === "overview" && !estimateSelected && !!selected?.parentRevisionId;
  const history = useLedger<{ recorded: boolean; numbers: string[]; partial: boolean }>(
    "revisionFollowHistory", { quoteId: quote.id, revisionId: selected?.revisionId }, showHistory);
  const candidates = useLedger<RevisionOrderOptions>("revisionOrders",
    { quoteId: quote.id, revisionId: selected?.revisionId }, chooseOrders, formNumber);
  const orders = candidates.value?.orders ?? [];
  const included = orders.filter(order => !omitted.has(order.id));
  const loadingOrders = chooseOrders && !candidates.value;
  if (!selected) return null;
  const needsShortName = serverMode && nextDeskEnabled() && selected.baseInfo.quoteType === "distribution";
  const shortName = labelDraft ?? (needsShortName && reason !== "其他" ? normalizeShortLabel(reason) : "");
  const selectedSource = selected.priceVersions.find(p => p.id === sourcePriceId) ?? selected.priceVersions.find(p => p.name === BASE_PRICE_VERSION_NAME) ?? selected.priceVersions[0];
  const nextIdentity = getNextRevisionLabel({ selectedRevision: selected, allRevisions: revisions });
  const sourceRevision = selected.parentRevisionId ? revisions.find((revision) => revision.revisionId === selected.parentRevisionId) : null;

  const beginUpdate = () => {
    if (!serverMode) setSelectedId(quote.defaultRevisionId);
    setCopyDecisionOpen(true);
    if (!canUpdate) setCopyDecisionOpen(false);
  };

  const continueUpdate = (shouldCopy: boolean) => {
    setCopyDecisionOpen(false);
    if (!onCanUpdate(selected)) { onClose(); return; }
    setCopyBeforeUpdate(shouldCopy);
    setFormNumber(value => value + 1);
    setOmitted(new Set());
    setMode("update");
    setReason("");
    setNote("");
    setReasonError("");
    setLabelDraft(null);
    setLabelRequired(false);
    setComposing(false);
  };

  const submitUpdate = () => {
    if (composing || loadingOrders) return;
    if (!reason) { setReasonError("请选择更新原因"); return; }
    if (needsShortName && !normalizeShortLabel(shortName)) { setLabelRequired(true); return; }
    const selection = candidates.value && { ids: included.map(o => o.id), token: candidates.value.token };
    return onCreate(selected, reason, note, needsShortName ? normalizeShortLabel(shortName) : undefined, selection);
  };

  const footer = estimateSelected ? <Button variant="secondary" onClick={onClose}>关闭</Button> : mode === "overview" ? <>
    <Button variant="secondary" onClick={onClose}>关闭</Button>
    {!(serverMode && nextDeskEnabled()) && <PermissionButton permission="estimate.edit" disabled={!canEditEstimate} variant="secondary" onClick={() => onEstimateGenerate(selected, Boolean(quote.activeEstimateCost), serverMode ? selectedSource.id : undefined)}>生成估算成本</PermissionButton>}
    {onSetDefault && canUpdate && selected.revisionId!==quote.defaultRevisionId && <Button variant="secondary" onClick={()=>onSetDefault(selected)}>设为默认报价版本</Button>}
    <Button variant="secondary" onClick={() => { onView(selected); onClose(); }}>查看</Button>
    <PermissionButton permission="quote.revision.update" onClick={beginUpdate}>更新</PermissionButton>
  </> : <>
    <Button variant="secondary" onClick={() => setMode("overview")}>取消</Button>
    <Button type="submit" disabled={!reason || loadingOrders}>确认创建新报价版本</Button>
  </>;

  return <><Modal open className={estimateSelected && canViewEstimate ? "qc-revision-manager-modal qc-estimate-modal" : "qc-revision-manager-modal"} title={chooseOrders ? "更新报价版本" : "报价版本"}
    description={chooseOrders ? undefined : "集中查看、追溯并基于任意历史快照创建新的报价版本。"} onClose={onClose} onSubmit={mode === "update" ? submitUpdate : undefined} footer={footer}>
    <div className="qc-revision-manager">
      {serverError && <div role="alert">{serverError}<Button variant="secondary" onClick={onClose}>关闭并核对</Button></div>}
      {!chooseOrders && <div className="qc-revision-picker" aria-label="选择报价版本">{(!(serverMode && nextDeskEnabled()) || canViewEstimate) && <button type="button" disabled={!canViewEstimate} title={!canViewEstimate ? "暂无权限，请联系管理员" : undefined} className={`qc-revision-pill qc-estimate-pill ${estimateSelected ? "selected" : ""}`} onClick={() => { setSelectedId("estimate-cost"); setMode("overview"); }}><span>{serverMode && nextDeskEnabled()?"旧整单估算":"成本"}</span><span className="qc-revision-pill-badges">{!canViewEstimate ? <StatusTag tone="neutral">无查看权限</StatusTag> : quote.activeEstimateCost ? <StatusTag tone="active">已生成</StatusTag> : <StatusTag tone="neutral">未生成</StatusTag>}</span><small>{serverMode && nextDeskEnabled()?"历史留存 · 只读":"内部估算口径"}</small></button>}{revisions.map((revision) => {
        const isDefault = revision.revisionId === quote.defaultRevisionId;
        const confirmed = revision.confirmationSummary.confirmedCount > 0;
        const parent = revision.parentRevisionId ? revisions.find((item) => item.revisionId === revision.parentRevisionId) : null;
        return <button type="button" key={revision.revisionId} className={`qc-revision-pill ${!estimateSelected && revision.revisionId === selected.revisionId ? "selected" : ""}`} onClick={() => { setSelectedId(revision.revisionId); setMode("overview"); }}>
          <RevisionLabel revision={revision} />
          <span className="qc-revision-pill-badges">{isDefault && <StatusTag tone="success">当前默认</StatusTag>}{confirmed && <StatusTag tone="active">{revision.confirmationSummary.confirmedCount}/{revision.confirmationSummary.totalCount} 已确认</StatusTag>}{!isDefault && <StatusTag tone="neutral">历史</StatusTag>}</span>
          {parent && revision.branchSequence !== null && <small>源自 <RevisionLabel revision={parent} /></small>}
        </button>;
      })}<button type="button" disabled={!canUpdate} title={!canUpdate ? "暂无权限，请联系管理员" : undefined} className="qc-revision-pill qc-revision-add" onClick={beginUpdate}>＋ 更新报价版本</button></div>}

      {estimateSelected && canViewEstimate ? <EstimateCostPanel key={quote.activeEstimateCost?.id ?? "empty"} quote={readableEstimateQuote(quote)} readOnly={!canEditEstimate} onSave={canEditEstimate ? onEstimateSave : undefined} onChange={onEstimateChange} onGenerate={(regenerate) => onEstimateGenerate(revisions.find((item) => item.revisionId === quote.defaultRevisionId) ?? selected, regenerate)} onIgnoreStale={onEstimateIgnoreStale} onRestore={onEstimateRestore} /> : mode === "overview" ? <div className="qc-revision-overview">
        {serverMode && !nextDeskEnabled() && canViewEstimate && <FormItem label="估算来源价格版本"><select aria-label="估算来源价格版本" value={selectedSource.id} onChange={e => setSourcePriceId(e.target.value)}>{selected.priceVersions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></FormItem>}
        <header><div><small>报价版本</small><RevisionLabel revision={selected} className="large" /></div><span>{confirmationSummaryLabel(selected.confirmationSummary)}</span></header>
        <dl>
          <div><dt>更新原因</dt><dd>{selected.reason}</dd></div>
          <div><dt>补充说明</dt><dd>{selected.note || "—"}</dd></div>
          <div><dt>创建人</dt><dd>{selected.createdBy}</dd></div>
          <div><dt>创建时间</dt><dd>{formatCreatedAt(selected.createdAt)}</dd></div>
          <div><dt>价格版本</dt><dd>{selected.priceVersions.length} 个 · {selected.priceVersions.map((version) => version.name).join(" / ")}</dd></div>
          <div><dt>面料成本</dt><dd>{summarizeRevisionMetric(selected, (metrics) => metrics.fabricCost)} / 件</dd></div>
          <div><dt>辅料成本</dt><dd>{summarizeRevisionMetric(selected, (metrics) => metrics.trimCost)} / 件</dd></div>
          <div><dt>工价（折合 RMB）</dt><dd>{summarizeRevisionMetric(selected, (metrics) => metrics.laborRmb)} / 件</dd></div>
          <div><dt>其他费用</dt><dd>{summarizeRevisionMetric(selected, (metrics) => metrics.otherCost)} / 件</dd></div>
          <div><dt>成衣销售价</dt><dd>{canViewSale ? summarizeGarmentPrices(selected) : "无权查看"} / 件</dd></div>
          <div><dt>客户确认</dt><dd>{confirmationText(selected)}</dd></div>
          {showHistory && <div><dt>创建时跟进订单</dt><dd>
            {history.error ? <Button variant="text" onClick={history.reload}>读取失败，重试</Button>
              : !history.value ? "正在读取…"
              : !history.value.recorded ? "旧版未记录选择"
              : history.value.numbers.length ? <details>
                <summary>{history.value.partial ? "可见 " : ""}{history.value.numbers.length} 单</summary>
                {history.value.numbers.join("、")}
              </details> : history.value.partial ? "无可见订单" : "未跟进订单"}
          </dd></div>}
          <div><dt>来源关系</dt><dd>{sourceRevision ? <>基于 <RevisionLabel revision={sourceRevision} /></> : "初始报价版本"}</dd></div>
        </dl>
      </div> : <div className="qc-revision-update-form" data-select-orders={chooseOrders || undefined}>
        <div className="qc-revision-route"><RevisionLabel revision={selected} /><span>→</span><span className="qc-revision-label">V{nextIdentity.mainlineVersion}{nextIdentity.branchSequence !== null && <sup>{nextIdentity.branchSequence}</sup>}</span>
          {chooseOrders && <span>{selected.baseInfo.quoteStyleNo}　{selected.baseInfo.styleName}</span>}
        </div>
        {!chooseOrders && <p>{copyBeforeUpdate ? "将基于当前所选报价版本生成完整独立快照；来源报价版本永久保留只读。" : "将按现有更新流程创建最终报价快照，不预先生成中间副本；历史报价版本仍保持只读。"}</p>}
        {selected.confirmationSummary.confirmedCount > 0 && <div className="qc-revision-confirmation-note">{chooseOrders ? "原版保留客户确认，新版需重新确认。" : "该来源含客户确认。新报价版本会保留来源关系，但有效客户确认将重置为未确认。"}</div>}
        <div className="qc-modal-form">
          <FormItem label="更新原因" required><SearchableSelect value={reason} options={reasonOptions} placeholder="请选择更新原因" onChange={(value) => { setReason(value as QuoteRevisionReason); setReasonError(""); }} /></FormItem>
          {reasonError && <p className="qc-form-alert">{reasonError}</p>}
          {needsShortName && <QuoteShortLabelInput label="报价简称" value={shortName} onChange={setLabelDraft}
            placeholder="例如换面料" showError={labelRequired} onComposingChange={setComposing} />}
          <FormItem label="补充说明"><textarea className="qc-control" value={note} onChange={(event) => setNote(event.target.value)} placeholder="可选，例如：客户要求调整面料供应商" /></FormItem>
        </div>
        {needsShortName && !selectOrders && <p role="status">本次不跟进订单，原成交价保持不变。</p>}
        {loadingOrders && (candidates.error
          ? <div role="alert">无法读取跟进订单。<Button variant="text" onClick={candidates.reload}>重试</Button></div>
          : <div role="status">正在核对关联订单…</div>)}
        {!!orders.length && <section className="qr-follow" aria-label="跟进新版的订单">
          <header>
            <strong>跟进新版的订单</strong>
            <span aria-live="polite">已选 {included.length} / {orders.length} 单</span>
            <Button variant="text" size="compact" onClick={() =>
              setOmitted(new Set(included.length === orders.length ? orders.map(order => order.id) : []))}>
              {included.length === orders.length ? "取消全选" : "全选"}
            </Button>
          </header>
          <div className="qr-order-list">
            {orders.map(order => <section className="qr-order" key={order.id}>
              <label>
                <input type="checkbox" checked={!omitted.has(order.id)} aria-label={"跟进订单 " + order.number}
                  onChange={event => {
                    const next = new Set(omitted);
                    if (event.target.checked) next.delete(order.id);
                    else next.add(order.id);
                    setOmitted(next);
                  }}/>
                <span className="qr-identity">
                  <b>{order.contractNo ? "合同 " + order.contractNo : order.number}</b>
                  {order.contractNo && order.number !== order.contractNo && <small>{order.number}</small>}
                </span>
                <span>{pieces(order.quantity)}</span>
                <span>{order.kind === "intent" ? "已暂存" : "已采用"}</span>
              </label>
              <table aria-label={(order.contractNo || order.number) + " 逐色价格方案"}>
                <thead><tr><th>颜色</th><th>数量</th><th>价格方案</th></tr></thead>
                <tbody>{order.lines.map(line => <tr key={line.colorId ?? "whole"}>
                  <th scope="row">{line.colorName ?? "整单"}</th>
                  <td>{pieces(line.quantity)}</td>
                  <td>{line.planName}</td>
                </tr>)}</tbody>
              </table>
            </section>)}
          </div>
          <small>按整单跟进，逐色继承价格方案。未选订单留在原版，已成交价格不变。</small>
        </section>}
      </div>}
    </div>
  </Modal>
  <Modal open={copyDecisionOpen} className="qc-revision-copy-confirm-modal" title="更新报价版本"  onClose={() => setCopyDecisionOpen(false)} onSubmit={() => continueUpdate(true)} footer={<div className="qc-modal-footer-split"><Button variant="secondary" onClick={() => continueUpdate(false)}>直接更新</Button><Button type="submit">复制后更新</Button></div>}>
    <p className="qc-unsaved-message">是否复制当前报价版本后再进行更新？复制后将基于当前报价版本生成新的版本快照，历史版本保留只读。</p>
  </Modal></>;
}
