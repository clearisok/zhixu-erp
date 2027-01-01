"use client";

import { useState } from "react";
import { Button, FormItem } from "@/components/foundation";
import type { FxSource } from "../model/fx-ledger";
import { validException, type ConfirmationIssue, type ConfirmationReadiness } from "../model/confirmation-readiness";
import { Loading, useLedger } from "./fx-ledger/shared";
import "./confirmation-readiness.css";

export function useConfirmationReview(source: FxSource, version: number, enabled: boolean, busy: boolean,
  locate: (issue: ConfirmationIssue) => void, previousEstimate?: number) {
  const result = useLedger<ConfirmationReadiness>("confirmationReadiness", source, enabled, version);
  const [except, setExcept] = useState(false);
  const [reason, setReason] = useState("");
  const reset = () => { setExcept(false); setReason(""); result.reload(); };
  const check = result.value;
  const stale = check && (check.version !== version ||
    (previousEstimate !== undefined && check.estimateVersion !== previousEstimate));
  const blocked = check?.issues.some(i => i.blocking);
  const needsException = !!check?.issues.length && !blocked;
  const ready = !enabled || (!!check && !stale && !blocked &&
    (!needsException || (check.canExcept && except && validException(reason))));
  const panel = !enabled ? null : !check ? <Loading error={result.error} reload={result.reload} /> :
    stale ? <p role="alert">报价或成本已变化，请重新读取后确认。</p> :
    check.first || check.issues.length ? <section className="qc-first-check" aria-label="确认前核对">
      {check.first && <strong>首次确认后，整版报价和所有方案的成本明细将锁定。</strong>}
      {check.issues.length > 0 && <ul>{check.issues.map(issue => (
        <li key={JSON.stringify([issue.planId, issue.page, issue.field])}>
          <span>{issue.name && <b>{issue.name} · </b>}{issue.message}</span>
          {issue.field && <Button size="compact" variant="text" disabled={busy} onClick={() => locate(issue)}>
            {issue.page === "base" ? "补基础资料" : issue.page === "price" ? "补报价" : issue.field === "review" ? "复核成本" : "补成本"}
          </Button>}
        </li>
      ))}</ul>}
      {blocked && <p role="alert">请先补齐当前方案，再确认价格。</p>}
      {needsException && (check.canExcept ? <>
        <label><input type="checkbox" checked={except} disabled={busy} onChange={e => setExcept(e.target.checked)} />
          例外确认，锁定后需另建版本才能修改上述明细</label>
        {except && <FormItem label="例外原因" required>
          <input className="qc-control" aria-label="例外原因" required disabled={busy} maxLength={200}
            value={reason} onChange={e => setReason(e.target.value)} />
        </FormItem>}
      </> : <p role="alert">请先完成各方案复核，或联系有例外确认权限的人员。</p>)}
    </section> : null;
  return { panel, ready, reset, fields: enabled ? {
    ...(needsException && except ? { lockExceptionReason: reason.trim() } : {}),
    ...(check?.estimateVersion !== undefined ? {estimateVersion: check.estimateVersion} : {}),
  } : {} };
}

export type ConfirmationFocus = Pick<ConfirmationIssue, "planId" | "field" | "page">;

export function confirmationDestination(source: FxSource, issue: ConfirmationIssue) {
  const current = new URLSearchParams(window.location.search);
  const params = new URLSearchParams({ id: source.quoteId, revision: source.revisionId,
    plan: issue.planId, reviewPage: issue.page, reviewField: issue.field });
  for (const key of ["view", "filing", "back", "group", "row", "find"]) {
    const value = current.get(key);
    if (value) params.set(key, value);
  }
  if (current.get("prices") === "1") params.set("fromPrices", "1");
  return "/quote-center/detail?" + params.toString();
}

/** Called once after the chosen plan and page are mounted. Only fixed selectors
 * are used. A row identifier from the URL is matched by value. */
export function focusConfirmationField(field: string) {
  const display = (element?: HTMLElement | null) => {
    element?.scrollIntoView({block: "center"});
    element?.focus({ preventScroll: true });
  };
  const section = document.getElementById("quote-section-base-info");
  const baseLabels: Record<string,string> = {
    "brand.required": "品牌", "salesperson.required": "客户业务员", "styleNo.required": "报价款号", "styleName.required": "款式名称",
  };
  if (Object.hasOwn(baseLabels, field)) {
    const item = Array.from(section?.querySelectorAll<HTMLElement>(".qc-form-item") ?? [])
      .find(e => e.textContent?.includes(baseLabels[field]));
    return display(item?.querySelector<HTMLElement>("input,button,select") ?? section);
  }
  if (field === "review") return display(document.querySelector<HTMLElement>(".qe-advance button"));
  if (field === "labor.required") return display(document.querySelector<HTMLElement>("#quote-section-labor input"));
  if (field === "rate") return display(document.querySelector<HTMLElement>(".qe-context .plan-tools button:last-child, .qe-context > button"));
  const row = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-cost-key]"))
    .find(b => field.startsWith(field.split(".")[0] + "." + b.dataset.costKey + "."));
  row?.click();
  requestAnimationFrame(() => {
    const name = field.split(".").at(-2);
    const columns = new Map([["unitPrice", "price"], ["segmentLengthCm", "segment"], ["netWidthCm", "width"],
      ["gsm", "gsm"], ["name", "name"], ["usage", "usage"], ["amount", "price"]]);
    const panel = document.getElementById("quote-section-" + (field.startsWith("trim.") ? "trims" :
      field.startsWith("other.") ? "other-costs" : "fabrics"));
    display(panel?.querySelector<HTMLElement>(".ws-entry:not([hidden]) .is-" + columns.get(name ?? "") + " input") ?? row ?? panel);
  });
}
