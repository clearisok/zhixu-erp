import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import { appendOperationLog } from "../operation-logs/repository.js";
import { canViewPlanEstimate, latestPlanEstimates } from "./plan-estimates.js";
import { confirmedPlans } from "./pricing-lock.js";
import { assertLedgerWrite, has, ledgerEnabled, verifiedActor } from "./fx-ledger/common.js";
import { readQuoteAggregateInTransaction } from "./repository.js";
import type { ServerQuote } from "./model.js";
import { projectForBrowser } from "../../features/quote-center/model/exact-decimal-view.js";
import { sourceKey, type FxSource } from "../../features/quote-center/model/fx-ledger.js";
import { planInputs, planEstimateMetrics, type PlanEstimateInputs } from "../../features/quote-center/model/plan-estimate.js";
import { validateRevisionUpdate } from "../../features/quote-center/model/quote-validation.js";
import { validException, type ConfirmationIssue, type ConfirmationReadiness } from "../../features/quote-center/model/confirmation-readiness.js";
import type { QuoteRevision } from "../../features/quote-center/model/quote-view-model.js";

type Revision = ServerQuote["revisions"][number];
type Stored = { values: PlanEstimateInputs; manuallyReviewed: boolean; estimateVersion: number };
const canExcept = (a: TrustedIdentity) => canViewPlanEstimate(a) &&
  has(a, "quote.confirm", "quote.revision.update", "estimate.edit", "quote.edit");
const incomplete = () => new HttpError(409, "confirmation_cost_incomplete", "本方案成本或报价资料不完整，请先补齐。");

/** Validate both independent calculations, including fields which are optional
 * for draft saves. Money and input values stay on the server. */
export function confirmationIssues(
  revision: Revision, ref: FxSource, estimates: ReadonlyMap<string, Stored>, first: boolean,
) {
  const issues: ConfirmationIssue[] = [];
  for (const plan of revision.priceVersions) {
    const current = plan.id === ref.priceVersionId;
    if (!current && !first) continue;
    const stored = estimates.get(sourceKey({ ...ref, priceVersionId: plan.id }));
    const reviewed = !!stored?.manuallyReviewed;
    const add = (page: ConfirmationIssue["page"], field: string, message: string, blocking = current) => {
      issues.push({ planId: plan.id, name: plan.shortName || plan.name, page, field, message, blocking });
    };
    const page = reviewed ? "price" : "cost";
    const view = projectForBrowser({ ...revision, priceVersions: [plan] }) as QuoteRevision;
    for (const issue of validateRevisionUpdate(view).issues) {
      if (issue.target === "base-info" && !current) continue;
      const base = issue.target === "base-info" || issue.target === "price-versions";
      add(base ? "base" : page, issue.code, issue.message.replace(plan.name + "：", ""));
    }
    const rate = plan.pricingParameters.laborCurrency === "USD" ? plan.pricingParameters.usdCnyRate : null;
    const check = (values: PlanEstimateInputs, where: "cost" | "price") => {
      if (planEstimateMetrics(values, rate).total !== null) return;
      const start = issues.length;
      if (values.labor.value === null && where === "cost" && reviewed) add(where, "labor.required", "请填写成本工价");
      if (values.pricingParameters.laborCurrency === "USD" && !(Number(rate) > 0))
        add(where, "rate", plan.pricingParameters.laborCurrency === "USD" ? "请核对工价汇率" : "成本工价仍为美元，请重新带入报价并复核");
      values.fabrics.forEach((line, i) => {
        const name = "面料 " + (i + 1);
        for (const [field, label] of [["segmentLengthCm", "段长"], ["netWidthCm", "净幅"], ["gsm", "克重"], ["unitPrice", "单价"]] as const) {
          if (field === "unitPrice" && !(where === "cost" && reviewed)) continue;
          if ((field === "netWidthCm" || field === "gsm") && line.purchaseUnit !== "kg") continue;
          if (line[field] === null) add(where, "fabric." + line.id + "." + field + ".required", name + " 缺少" + label);
        }
      });
      if (where === "cost" && reviewed) values.trims.forEach((line, i) => {
        if (line.unitPrice === null) add(where, "trim." + line.id + ".unitPrice.required", "辅料 " + (i + 1) + " 缺少单价");
        if (line.usage === null) add(where, "trim." + line.id + ".usage.required", "辅料 " + (i + 1) + " 缺少用量");
      });
      values.otherCosts.forEach((line, i) => {
        if (line.amount === null && (line.unitPrice === null || line.usage === null))
          add(where, "other." + line.id + ".amount.required", "其他费用 " + (i + 1) + " 缺少金额");
      });
      if (start === issues.length && !issues.some(i => i.planId === plan.id && i.page === where))
        add(where, "amount", where === "price" ? "报价无法计算" : "成本无法计算");
    };
    check(planInputs(plan), page);
    if (reviewed) check(stored.values, "cost");
    if (!reviewed && first) add("cost", "review", "成本尚未复核", false);
  }
  return issues;
}

async function inspect(c: PoolClient, actor: TrustedIdentity, revision: Revision, ref: FxSource) {
  // The ordinary confirmation hook runs after writing the target inside the
  // locked transaction. Only OTHER plans determine whether it is the first.
  const locked = await confirmedPlans(c, ref.quoteId, revision.revisionId);
  locked.delete(ref.priceVersionId);
  const first = locked.size === 0;
  const estimates = await latestPlanEstimates(c, [ref.quoteId], undefined, false);
  const issues = confirmationIssues(revision, ref, estimates, first);
  return { first, issues, canExcept: canExcept(actor),
    estimateVersion: estimates.get(sourceKey(ref))?.estimateVersion ?? 0 };
}

export async function readConfirmationReadiness(c: PoolClient, actor: TrustedIdentity, ref: FxSource): Promise<ConfirmationReadiness> {
  requirePermission(actor.permissions, "quote.confirm");
  const record = await readQuoteAggregateInTransaction(c, ref.quoteId);
  const revision = record?.quote.revisions.find(r => r.revisionId === ref.revisionId);
  if (!record || record.quote.deletedAt || !revision || revision.readOnly || record.quote.defaultRevisionId !== ref.revisionId ||
      revision.baseInfo.quoteType !== "distribution" || !revision.priceVersions.some(p => p.id === ref.priceVersionId))
    throw new HttpError(404, "quote_plan_not_found", "未找到可确认的当前方案");
  const review = await inspect(c, actor, revision, ref);
  if (canViewPlanEstimate(actor)) return { ...review, version: record.version };
  return { first: review.first, version: record.version, canExcept: false,
    issues: review.issues.length ? [{ planId: ref.priceVersionId, name: "", page: "cost", field: "",
      message: "请联系有成本权限的人员完成核对。", blocking: true }] : [] };
}

/** Both confirmation writers already hold the parent quote lock. Do not
 * trust the preview, a stale UI flag, or an older client's missing fields. */
export async function protectFirstConfirmation(
  c: PoolClient, actor: TrustedIdentity, ref: FxSource, revision: Revision, reason?: string,
) {
  if (!ledgerEnabled() || revision.baseInfo.quoteType !== "distribution") return;
  assertLedgerWrite();
  const review = await inspect(c, actor, revision, ref);
  if (review.issues.some(i => i.blocking)) throw incomplete();
  if (!review.issues.length) return;
  if (!validException(reason)) throw new HttpError(409, "confirmation_review_required", "本次确认会锁定整版，请先复核各方案成本，或由有权限人员填写例外原因。");
  if (!review.canExcept || !canExcept(await verifiedActor(c, actor)))
    throw new HttpError(403, "confirmation_exception_denied", "无权例外确认，请先复核各方案。");
  await appendOperationLog(c, actor, {
    module: "报价中心", action: "确认报价", entityType: "PriceVersion", entityId: ref.priceVersionId,
    quoteId: ref.quoteId, context: { revisionId: ref.revisionId, priceVersionId: ref.priceVersionId },
    afterData: { values: { "整版锁定例外原因": reason.trim() } },
    metadata: { workflowAction: "estimate.confirmation.lockException", ...ref,
      issues: review.issues.map(({planId, page, field}) => ({planId, page, field})) },
  });
}
