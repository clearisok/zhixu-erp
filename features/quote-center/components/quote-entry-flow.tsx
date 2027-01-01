"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Button, NextHeader } from "@/components/foundation";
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

const pages = [
  { id: "base", name: "基础资料" },
  { id: "cost", name: "成本" },
  { id: "price", name: "报价" },
] as const;

export function QuoteEntryFlow({ step, name, onPage, onAdvance, issue, editable, canAdvance, busy }: {
  step: EntryStep;
  name: string;
  onPage: (page: EntryStep) => void;
  onAdvance: (page: EntryStep) => void;
  issue?: string;
  editable: boolean;
  canAdvance: boolean;
  busy: boolean;
}) {
  return <>
    <NextHeader slot="views">
      <div className="qe-flow qe-track">
        <nav aria-label="报价页面">
          {pages.map(page => (
            <button key={page.id} type="button" aria-current={page.id === step ? "page" : undefined}
              disabled={busy} onClick={() => onPage(page.id)}>
              {page.name}
            </button>
          ))}
        </nav>
        <strong title={name}>{name}</strong>
      </div>
    </NextHeader>
    {editable && step !== "price" && <div className="qe-flow qe-advance">
      <Button size="compact" disabled={busy || !canAdvance} onClick={() => onAdvance(step === "base" ? "cost" : "price")}>
        {step === "base" ? "下一步，填写成本" : "保存成本，填写报价"}<ChevronRight size={15} aria-hidden/>
      </Button>
    </div>}
    {issue && <div className="qe-warning" role="alert">{issue}</div>}
  </>;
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

export function QuoteEntryAmounts({ cost, costAction, price, preMarkup, canSeePrice, onBreakdown }: {
  cost?: number | null;
  costAction: ReactNode;
  price?: number | null;
  preMarkup: number | null;
  canSeePrice: boolean;
  onBreakdown: () => void;
}) {
  const money = (n?: number | null) => n == null ? "—" : "¥" + n.toFixed(2);
  return <div className="qe-amounts">
    <div>
      <span>成本价（含加成）</span>
      <b>{money(cost)}</b>
      {costAction}
    </div>
    <div>
      {canSeePrice && <>
        <span>报价（元 / 件）</span>
        <button type="button" className="qe-sale" aria-label="查看报价构成" onClick={onBreakdown}>
          {money(price)} ↗
        </button>
      </>}
      <small>报价加成前 {money(preMarkup)}</small>
    </div>
  </div>;
}
