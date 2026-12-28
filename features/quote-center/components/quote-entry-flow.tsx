"use client";

import { Check, ChevronRight } from "lucide-react";
import { Button, NullableNumberInput } from "@/components/foundation";
import type { PriceVersion, QuoteRevision } from "../model/quote-view-model";
import { quoteCostReady } from "../model/quote-presentation";
import { validateQuoteCreation, validateRevisionUpdate } from "../model/quote-validation";
import { planEstimateMetrics, type PlanEstimateDetail } from "../model/plan-estimate";
import { send, call } from "./fx-ledger/shared";
import "./quote-entry-flow.css";

export type EntryStep = "base" | "cost" | "price";
export const entryKey = (revision: QuoteRevision, plan: PriceVersion) => JSON.stringify([revision.revisionId, plan.id]);

/** Only the selected price plan is being prepared. An incomplete sibling must not block it. */
export function entryReadiness(revision: QuoteRevision, plan: PriceVersion) {
  const single = { ...revision, priceVersions: [plan] };
  const base = validateQuoteCreation(single).issues[0];
  const cost = validateRevisionUpdate(single).issues[0];
  return {
    base: base?.message,
    cost: cost?.message ?? (plan.labor.value === null
      ? "请填写工价"
      : !quoteCostReady(plan) ? "请补全用量、单价和工价汇率" : undefined),
  };
}

const steps = [
  { id: "base", name: "基础资料" },
  { id: "cost", name: "填写成本" },
  { id: "price", name: "填写报价" },
] as const;

export function QuoteEntryFlow({ step, name, onStep, busy, issue, canAdvance }: {
  step: EntryStep;
  name: string;
  onStep: (step: EntryStep) => void;
  busy: boolean;
  issue?: string;
  canAdvance: boolean;
}) {
  const active = steps.findIndex(s => s.id === step);
  const next = steps[active + 1];
  return <section className="qe-flow" aria-label="方案录入">
    <div className="qe-track">
      <strong>{name}</strong>
      <nav aria-label="录入步骤">
        {steps.map(({ id, name }, index) => (
          <button key={id} type="button" aria-current={id === step ? "step" : undefined}
            disabled={busy || index > active + 1 || (!canAdvance && index > active)}
            onClick={() => onStep(id)}>
            <span aria-hidden="true">{index < active ? <Check size={14}/> : index + 1}</span>
            {name}
          </button>
        ))}
      </nav>
      {next && <Button size="compact" disabled={busy || !canAdvance} onClick={() => onStep(next.id)}>
        {step === "base" ? "下一步，填写成本" : "保存成本，填写报价"}<ChevronRight size={15} aria-hidden/>
      </Button>}
    </div>
    {issue && <div className="qe-warning" role="alert">{issue}</div>}
  </section>;
}

// Read the persisted cost basis after saving any material lines. Keep a separate
// review even when the starting quote happens to contain exactly the same values.
export async function keepEntryCost(ref: Pick<PlanEstimateDetail, "quoteId" | "revisionId" | "priceVersionId">, version: number, shownEstimate: number) {
  const detail = await call<PlanEstimateDetail>("planEstimate", ref);
  if (!detail.canEdit || detail.version !== version)
    throw new Error("方案已变化，请重新打开核对。");
  // Saving draft inputs can advance an automatic estimate. A new review, however,
  // was made separately and must be shown before it becomes the pricing basis.
  if (detail.manuallyReviewed && detail.estimateVersion !== shownEstimate)
    throw new Error("方案成本已更新，请核对后再填写报价。");
  if (planEstimateMetrics(detail.values, detail.rate).total === null)
    throw new Error("请补齐方案成本和适用汇率。");
  if (detail.manuallyReviewed) return;
  await send("savePlanEstimate", {
    ...ref, priceId: detail.priceId, expectedVersion: version, estimateVersion: detail.estimateVersion,
    values: detail.values, useSource: false,
  }, crypto.randomUUID());
}

export function QuoteEntryAmounts({ enteringCost, cost, price, markup, onChange, disabled, canSeePrice, onSettings, onBreakdown }: {
  enteringCost: boolean;
  cost?: number | null;
  price?: number | null;
  markup: number | null;
  onChange: (n: number | null) => void;
  disabled: boolean;
  canSeePrice: boolean;
  onSettings: () => void;
  onBreakdown: () => void;
}) {
  const markupLabel = enteringCost ? "成本加成率" : "报价加成率";
  const gap = price != null && cost != null ? Math.round(price*100) - Math.round(cost*100) : null;
  return <section className={enteringCost ? "qe-cost-input" : "qe-amounts"} aria-label={enteringCost ? "本方案成本" : "本方案报价"}>
    <div><span>估算总成本（含加成）</span><b>{cost == null ? "—" : "¥" + cost.toFixed(2)}</b></div>
    <label>{markupLabel}（%）
      <NullableNumberInput className="qc-control" aria-label={markupLabel} min="0" value={markup} disabled={disabled} onValueChange={onChange}/>
    </label>
    {!enteringCost && canSeePrice && <>
      <div><span>拟报价（元 / 件）</span><button type="button" className="qe-sale" aria-label="查看成衣销售价格构成" onClick={onBreakdown}>{price == null ? "—" : "¥" + price.toFixed(2)} ↗</button></div>
      <div><span>单件差额</span><b data-negative={gap != null && gap < 0}>{gap == null ? "—" : (gap < 0 ? "−" : gap ? "+" : "") + "¥" + (Math.abs(gap) / 100).toFixed(2)}</b></div>
    </>}
    {!disabled && <Button variant="secondary" size="compact" onClick={onSettings}>{enteringCost ? "成本设置" : "报价设置"}</Button>}
  </section>;
}
