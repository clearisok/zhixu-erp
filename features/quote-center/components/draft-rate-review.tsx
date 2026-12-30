"use client";

import { useState } from "react";
import { Button } from "@/components/foundation";
import { QuoteMasterServerError } from "../../basic-settings/server/quote-master-server-client";
import type { PriceVersion, QuoteRevision } from "../model/quote-view-model";
import { applyDraftBrandRate, rateReviewPlans, readDraftBrandRate } from "../server/quote-draft-recovery";
import { pricePlanLabel } from "./price-version-selector";

type Props = {
  message: string;
  revision: QuoteRevision;
  baseline: QuoteRevision;
  canEditRate: boolean;
  disabled: boolean;
  onChange: (next: QuoteRevision) => void;
  onClose: () => void;
};

export function DraftRateReview(props: Props) {
  const { revision, baseline, canEditRate, message } = props;
  const plans = canEditRate ? rateReviewPlans(revision, baseline) : [];
  const { brandId, salespersonId, quoteDate } = revision.baseInfo;
  // Discard in-flight reads or a stale preview if any reviewed rate or its source changes.
  const key = JSON.stringify([message, revision.revisionId, brandId, salespersonId, quoteDate,
    plans.map(plan => [plan.id, plan.pricingParameters.usdCnyRate])]);
  return <Review key={key} {...props} plans={plans} />;
}

function Review({ message, revision, baseline, disabled, onChange, onClose, plans }: Props & { plans: PriceVersion[] }) {
  const [loading, setLoading] = useState(false);
  const [rate, setRate] = useState<number | null>(null);
  const [error, setError] = useState("");
  const affected = plans.filter(plan => plan.pricingParameters.usdCnyRate !== rate);
  const check = async () => {
    if (disabled || loading || !plans.length) return;
    setLoading(true);
    setError("");
    try {
      const value = await readDraftBrandRate(revision);
      if (value === null) setError("该报价日没有可采用的品牌汇率，请核对品牌及报价日期。");
      setRate(value);
    } catch (cause) {
      setError(cause instanceof QuoteMasterServerError && cause.code === "fx_missing_policy"
        ? cause.message : "读取品牌汇率失败，草稿已保留。");
    } finally { setLoading(false); }
  };
  const apply = () => {
    if (disabled || rate === null || !affected.length) return;
    onChange(applyDraftBrandRate(revision, baseline, rate));
    onClose();
  };
  return <section className="qc-workspace-reference" aria-label="核对品牌汇率">
    <div role="status">
      <strong>{message}</strong>
      {error && <strong>{error}</strong>}
      {rate !== null && (affected.length ? <>
        {affected.map(plan => <strong key={plan.id}>
          {pricePlanLabel(revision.priceVersions, plan)} · USD/CNY {plan.pricingParameters.usdCnyRate ?? "未填"} → {rate}
        </strong>)}
        <strong>仅更新上述方案的汇率，采用后请手动保存。</strong>
      </> : <strong>已与品牌汇率 {rate} 一致，请重新保存。</strong>)}
    </div>
    <div>
      {plans.length > 0 && (rate !== null && affected.length
        ? <Button size="compact" disabled={disabled} onClick={apply}>确认采用 {rate}</Button>
        : <Button size="compact" variant="secondary" disabled={disabled || loading} onClick={check}>
            {loading ? "正在核对" : "核对品牌汇率"}
          </Button>)}
      <Button size="compact" variant="text" onClick={onClose}>关闭</Button>
    </div>
  </section>;
}
