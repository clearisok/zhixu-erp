"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, StatusTag } from "@/components/foundation";
import { formatMoney, nullablePriceVersionMetrics } from "../model/quote-presentation";
import { formatFinalGarmentPrice } from "../model/final-quote-format";
import type { PriceVersion, QuoteRevision } from "../model/quote-view-model";
import { Loading, useLedger } from "./fx-ledger/shared";
import { unitGap, type QuotePriceSummary } from "../model/quote-price-summary";
import { PermissionButton } from "@/features/permissions";

type PriceVersionSelectorProps = {
  revision: QuoteRevision;
  activeId: string;
  nextPlans?: boolean;
  queuedId?: string | null;
  savedComparison?: { quoteId: string; version: number; dirty: boolean };
  canViewCost?: boolean;
  readOnly?: boolean;
  canEdit?: boolean;
  canViewSale?: boolean;
  beforeEdit?: ReactNode;
  sectionId?: string;
  activeConfirmation?: { label: string; detail?: string };
  snapshotLabels?: boolean;
  onSelect: (id: string) => void;
  onEdit: (version: PriceVersion) => void;
};

export function pricePlanLabel(plans: readonly PriceVersion[], plan: PriceVersion) {
  return plans.some(other => other.id !== plan.id && other.name === plan.name)
    ? `${plan.name} (${plans.findIndex(other => other.id === plan.id) + 1})`
    : plan.name;
}

function planQuantity(plan: PriceVersion) {
  return plan.quantity === null ? "数量未填" : `${plan.quantity.toLocaleString("zh-CN")} 件`;
}

function SavedPlanComparison({ revision, activeId, select, source }: {
  revision: QuoteRevision;
  activeId: string;
  select: (id: string) => void;
  source: NonNullable<PriceVersionSelectorProps["savedComparison"]>;
}) {
  const { value, error, reload } = useLedger<QuotePriceSummary>(
    "priceSummary", { quoteId: source.quoteId }, true, source.version,
  );
  if (!value) return <Loading error={error} reload={reload} />;
  if (value.limited || value.version !== source.version || value.quoteId !== source.quoteId)
    return <p role="alert">{value.limited ? "价格记录过多，请到版本与价格核对" : "报价已更新，请刷新后对比"}</p>;
  const groups = value.groups.filter(g => g.revisionId === revision.revisionId);
  const amount = (n?: string | number | null) =>
    n === undefined ? "无权查看" : n == null ? "—" : "¥" + Number(n).toFixed(2);
  return <table aria-label="价格方案对比">
    {source.dirty && <caption>对比已保存数据，未包含本次修改</caption>}
    <thead><tr>
      <th scope="col">方案</th><th scope="col">数量</th><th scope="col">成本价</th>
      <th scope="col">报价</th><th scope="col">确认价</th><th scope="col">单件差额</th>
      <th scope="col"><span className="sr-only">操作</span></th>
    </tr></thead>
    <tbody>{revision.priceVersions.map(plan => {
      const label = pricePlanLabel(revision.priceVersions, plan);
      const group = groups.find(g => g.priceVersionId === plan.id);
      const row = group?.rows[0];
      const active = plan.id === activeId;
      const gap = unitGap(row?.confirmed, row?.estimateTotal);
      return <tr key={plan.id} aria-current={active || undefined}>
        <td>{label}
          {!source.dirty && <small>{[plan.pricingParameters.manufacturingPresetName || plan.pricingParameters.manufacturingCountry,
            plan.description].filter(Boolean).join(" · ")}</small>}
          {row?.startsOn && <small>{row.startsOn} 起</small>}</td>
        <td>{group?.quantity == null ? "—" : Number(group.quantity).toLocaleString("zh-CN") + " 件"}</td>
        {!row || group?.conflict ? <td colSpan={4}>价格待核对</td> : <>
          <td>{row.estimateTotal === null ? "待补" : amount(row.estimateTotal)}
            {row.estimateTotal != null && <small>{row.costNeedsReview ? "报价带入 · 未复核" : "已复核"}</small>}
          </td>
          <td>{amount(row.quoted)}
            {row.labor != null && <small>报价工价 {row.currency} {row.labor}</small>}
          </td>
          <td>{row.confirmed === null ? "待确认" : amount(row.confirmed)}</td>
          <td>{gap == null ? "—" : (gap > 0 ? "+" : gap < 0 ? "−" : "") + amount(Math.abs(gap))}</td>
        </>}
        <td>{active ? "当前方案" : <Button variant="text" aria-label={`切换到${label}`} onClick={() => select(plan.id)}>切换</Button>}</td>
      </tr>;
    })}</tbody>
  </table>;
}

function NextPricePlans({
  revision, activeId, readOnly, canEdit, canViewSale, canViewCost, sectionId,
  activeConfirmation, snapshotLabels, onSelect, onEdit, beforeEdit, savedComparison, queuedId,
}: PriceVersionSelectorProps) {
  const [compare, setCompare] = useState(false);
  const plans = revision.priceVersions;
  const current = plans.find(plan => plan.id === activeId);
  if (!current) return null;
  const processing = revision.baseInfo.quoteType === "processing";
  const compact = plans.length > 3 || plans.some(plan => plan.name.length > 7);
  const choose = (id: string) => {
    if (id !== activeId || queuedId) onSelect(id);
  };
  return <section id={sectionId} className="qc-version-section qc-page-section-anchor plan-pick" data-validation-anchor="price-versions">
    <div className="plan-bar">
      <strong>价格方案</strong>
      <div className={compact ? "plan-switch compact" : "plan-switch"} role="group" aria-label="价格方案">
        {plans.map(plan => <button key={plan.id} type="button" aria-pressed={plan.id === activeId} onClick={() => choose(plan.id)}>
          {plan.id === activeId && <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" width="15" height="15">
            <path d="M2 8l4 4L14 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>}
          {pricePlanLabel(plans, plan)} <span>{planQuantity(plan)}</span>
        </button>)}
        <select className="qc-control" aria-label="切换价格方案" value={activeId} onChange={event => choose(event.target.value)}>
          {plans.map(plan => <option key={plan.id} value={plan.id}>{pricePlanLabel(plans, plan)} · {planQuantity(plan)}</option>)}
        </select>
      </div>
      <div className="plan-tools">
        {queuedId && <Button variant="text" onClick={() => onSelect(activeId)}>取消切换</Button>}
        <Button variant="text" aria-expanded={compare} onClick={() => setCompare(!compare)}>
          {compare ? "收起对比" : "对比方案"}
        </Button>
        {beforeEdit}
        {!readOnly && (canEdit
          ? <Button variant="secondary" onClick={() => onEdit(current)}>编辑{pricePlanLabel(plans, current)}</Button>
          : <PermissionButton variant="secondary" permission="quote.edit" disabled>编辑方案</PermissionButton>)}
      </div>
    </div>
    {compare && <div className="plan-table">
      {savedComparison ? <SavedPlanComparison source={savedComparison} revision={revision} activeId={activeId} select={choose} /> :
      <table aria-label="价格方案对比">
        <thead><tr>
          <th scope="col">方案</th><th scope="col">数量</th><th scope="col">制作方案</th>
          {!processing && <th scope="col">报价加成前</th>}
          <th scope="col">{processing ? "报价工价" : "测算销售单价"}</th>
          <th scope="col">客户确认</th><th scope="col"><span className="sr-only">操作</span></th>
        </tr></thead>
        <tbody>{plans.map(plan => {
          const label = pricePlanLabel(plans, plan);
          const active = plan.id === activeId;
          const live = active ? activeConfirmation : undefined;
          const snapshot = plan.confirmation;
          const metrics = !processing && canViewCost ? nullablePriceVersionMetrics(plan) : null;
          const { manufacturingPresetName, manufacturingCountry, laborCurrency, fxOffset } = plan.pricingParameters;
          return <tr key={plan.id} aria-current={active || undefined}>
            <td>{label}{plan.description && <small>{plan.description}</small>}</td>
            <td>{planQuantity(plan)}</td>
            <td>{manufacturingPresetName || manufacturingCountry || "—"}</td>
            {!processing && <td>{metrics ? formatMoney(metrics.preMarkupTotal) : "无权查看"}</td>}
            <td>{processing
              ? canViewCost ? `${plan.labor.value ?? "—"} ${laborCurrency}` : "无权查看"
              : canViewSale && metrics ? formatFinalGarmentPrice(metrics.finalGarmentPrice, "¥", fxOffset === undefined ? 1 : 2) : "无权查看"}
            </td>
            <td>{!canViewCost ? "无权查看" : live ? <>{live.label}{live.detail && <small>{live.detail}</small>}</> : <>
              {snapshot ? "已确认" : "未确认"}{snapshotLabels && "（快照）"}
              {snapshot && <small>
                工价 {snapshot.confirmedLaborPrice === undefined ? "无权查看" : snapshot.confirmedLaborPrice === null ? "—"
                  : `${snapshot.confirmedLaborPrice} ${snapshot.laborCurrencyAtConfirmation ?? "币种未记录"}`}
                {!processing && <> · 成衣 {canViewSale && snapshot.confirmedGarmentPrice !== undefined
                  ? formatMoney(snapshot.confirmedGarmentPrice) : "无权查看"}</>}
              </small>}
            </>}</td>
            <td>{active ? "当前方案" : <Button variant="text" aria-label={`切换到${label}`} onClick={() => choose(plan.id)}>切换</Button>}</td>
          </tr>;
        })}</tbody>
      </table>}
    </div>}
  </section>;
}

export function PriceVersionSelector(props: PriceVersionSelectorProps) {
  if (props.nextPlans) return <NextPricePlans key={props.revision.revisionId} {...props} />;
  const { revision, activeId, readOnly = false, canEdit = true, canViewSale = true, sectionId, activeConfirmation, snapshotLabels = false, onSelect, onEdit } = props;
  const keySelect = (event: KeyboardEvent<HTMLElement>, id: string) => {
    if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onSelect(id); }
  };
  return <section id={sectionId} className={`qc-version-section ${sectionId ? "qc-page-section-anchor" : ""}`.trim()} data-validation-anchor="price-versions"><header><div><span className="eyebrow">PRICE VERSION</span><h2>价格版本</h2><p>素色、彩条等并列价格口径；整张卡片用于切换当前查看内容。</p></div></header><div className="qc-version-scroll">{revision.priceVersions.map((version) => {
    const active = version.id === activeId;
    const metrics = nullablePriceVersionMetrics(version);
    const confirmation = version.confirmation;
    const productionLabel = version.pricingParameters.manufacturingPresetName || version.pricingParameters.manufacturingCountry || "未设置制作国家";
    return <article key={version.id} className={`qc-version-card ${active ? "active" : ""}`} role="button" tabIndex={0} aria-pressed={active} onClick={() => onSelect(version.id)} onKeyDown={(event) => keySelect(event, version.id)}>
      <div className="qc-version-actions">{!readOnly ? canEdit ? <button type="button" onClick={(event) => { event.stopPropagation(); onEdit(version); }}>编辑</button> : <PermissionButton permission="quote.edit" variant="text" onClick={(event) => event.stopPropagation()}>编辑</PermissionButton> : <span>只读快照</span>}<StatusTag tone={active ? "success" : "neutral"}>{active ? "当前查看" : "可切换"}</StatusTag></div>
      <h3>{version.name}<span>· {productionLabel}</span></h3>
      <div className="qc-version-facts"><span><small>数量</small><strong>{version.quantity === null ? "—" : `${version.quantity.toLocaleString()} 件`}</strong></span><span><small>{revision.baseInfo.quoteType==='processing'?'报价工价':'测算销售单价'}</small><strong>{revision.baseInfo.quoteType==='processing'?`${version.labor.value??'—'} ${version.pricingParameters.laborCurrency}`:canViewSale ? formatFinalGarmentPrice(metrics.finalGarmentPrice,"¥",version.pricingParameters.fxOffset===undefined?1:2) : "无权查看"}</strong></span></div>
      {active && activeConfirmation ? <div className="qc-version-confirmation"><span>{activeConfirmation.label}</span>{activeConfirmation.detail && <small>{activeConfirmation.detail}</small>}</div> : <div className={`qc-version-confirmation ${confirmation ? "confirmed" : ""}`}><span>{confirmation ? "已客户确认" : "未客户确认"}{snapshotLabels ? "（快照）" : ""}</span>{confirmation && <small>工价 {(confirmation.confirmedLaborPrice === undefined ? "无权查看" : formatMoney(confirmation.confirmedLaborPrice))}{revision.baseInfo.quoteType === "distribution" ? ` · 成衣 ${(confirmation.confirmedGarmentPrice === undefined ? "无权查看" : formatMoney(confirmation.confirmedGarmentPrice))}` : ""}</small>}</div>}
      <p>{version.description || "暂无说明"}</p>
    </article>;
  })}</div></section>;
}
