"use client";

import { useState } from "react";
import { Button, Modal } from "@/components/foundation";
import type { QuoteRevision } from "../model/quote-view-model";
import type { CostSyncCandidate, CostSyncDecision, CostSyncValue } from "../model/price-version-cost-sync";
import { pricePlanLabel } from "./price-version-selector";

type Props = {
  revision: QuoteRevision;
  baseline?: QuoteRevision;
  saving: boolean;
  switchTo?: string;
  candidates: CostSyncCandidate[];
  onClose: () => void;
  onConfirm: (decisions: Record<string, CostSyncDecision>) => Promise<void>;
};

function displayValue(field: string, value: CostSyncValue, unit: string) {
  if (value === null || value === "") return "空";
  if (typeof value !== "number") return value;
  const number = value.toLocaleString("zh-CN", {
    minimumFractionDigits: field === "unitPrice" ? 2 : 0,
    maximumFractionDigits: 12,
  });
  if (field === "unitPrice") return "¥" + number + (unit ? "/" + unit : "");
  const suffix: Record<string, string> = {
    lossRate: "%", usage: unit, netWidthCm: " cm", segmentLengthCm: " cm", gsm: " g/m²",
  };
  return number + (suffix[field] ?? "");
}

export function NextPricePlanSaveModal({
  revision, baseline, saving, switchTo, candidates, onClose, onConfirm,
}: Props) {
  const [selection, setSelection] = useState<Record<string, string[]>>({});
  const plans = revision.priceVersions;
  const source = plans.find(plan => plan.id === candidates[0]?.sourcePriceVersionId);
  if (!source) return null;
  const label = (id: string) => {
    const plan = plans.find(item => item.id === id);
    return plan ? pricePlanLabel(plans, plan) : "";
  };
  const selected = new Set(Object.values(selection).flat());
  // Saving still commits the whole quote, including other manual changes.
  const extra = plans.filter(plan => plan.id !== source.id && (selected.has(plan.id) ||
    (baseline && JSON.stringify(plan) !== JSON.stringify(baseline.priceVersions.find(item => item.id === plan.id)))))
    .map(plan => label(plan.id));
  if (baseline && JSON.stringify(baseline.baseInfo) !== JSON.stringify(revision.baseInfo)) extra.push("基本信息");
  const summary = extra.length ? "同时修改" + extra.join("、") : "只改" + label(source.id);

  const toggle = (fieldId: string, planId: string, checked: boolean) => {
    setSelection(current => {
      const ids = new Set(current[fieldId]);
      if (checked) ids.add(planId);
      else ids.delete(planId);
      return { ...current, [fieldId]: [...ids] };
    });
  };
  const submit = () => onConfirm(Object.fromEntries(candidates.map(candidate => [
    candidate.id,
    {scope: "selected" as const, selectedVersionIds: selection[candidate.id] ?? []},
  ])));

  return <Modal open closeDisabled={saving} title={"保存" + label(source.id) + "的修改"}
    onClose={onClose} onSubmit={submit} className="plan-save"
    footer={<div className="qc-modal-footer-split">
      <span role="status">{summary}</span>
      <div>
        <Button variant="secondary" onClick={onClose} disabled={saving}>取消</Button>
        <Button type="submit" disabled={saving}>{saving ? "保存中…" : switchTo ? "保存并切换到" + label(switchTo) : "保存"}</Button>
      </div>
    </div>}>
    {candidates.map(candidate => {
      const row = source[candidate.category].find(item => item.lineGroupId === candidate.lineGroupId);
      const unit = row && "purchaseUnit" in row ? (row.purchaseUnit === "meter" ? "米" : "kg") : row?.unit ?? "";
      const format = (value: CostSyncValue) => displayValue(candidate.field, value, unit);
      const after = format(candidate.afterValue);
      const original = candidate.field === "unitPrice" ? "原价" : "原值";
      return <div className="plan-change" key={candidate.id} role="group"
        aria-label={[candidate.categoryLabel, candidate.rowName, candidate.fieldLabel].join(" ")}>
        <div className="plan-change-top">
          <div><small>{candidate.categoryLabel.replace("成本", "")} · {candidate.fieldLabel}</small><strong>{candidate.rowName}</strong></div>
          <div className="plan-delta"><span>{format(candidate.beforeValue)}</span><span>→</span><b>{after}</b></div>
        </div>
        {candidate.versions.filter(peer => peer.priceVersionId !== source.id).map(peer => {
          const checked = selection[candidate.id]?.includes(peer.priceVersionId) ?? false;
          const different = !Object.is(peer.value, candidate.beforeValue);
          return <label key={peer.priceVersionId} className="plan-option" data-on={checked}>
            <input type="checkbox" disabled={saving} checked={checked}
              onChange={event => toggle(candidate.id, peer.priceVersionId, event.target.checked)}/>
            <span>{label(peer.priceVersionId)}也改为 {after}</span>
            <small data-warn={different}>{different && checked ? "将覆盖" : ""}{original} {format(peer.value)}</small>
          </label>;
        })}
      </div>;
    })}
  </Modal>;
}
