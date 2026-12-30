import type { PoolClient } from "pg";
import {
  sourceKey,
  validDay,
  type FxDraft,
  type FxSource,
  type PlanAdjustmentBasis,
} from "../../../features/quote-center/model/fx-ledger.js";
import { normalizeShortLabel } from "../../../features/quote-center/model/quote-short-label.js";
import { planInputs } from "../../../features/quote-center/model/plan-estimate.js";
import type { TrustedIdentity } from "../../auth/session.js";
import { appendOperationLog } from "../../operation-logs/repository.js";
import { canonicalDecimal } from "../model.js";
import { canViewPlanEstimate, readPlanEstimates } from "../plan-estimates.js";
import { loadBooks } from "./books.js";
import { canPublish, conflict, exactKeys, invalid, ledgerReadOnly, textField, uuid } from "./common.js";
import { previewBatch, publish } from "./events.js";
import { checkDraft, historicalQuotes, option, parseDraft } from "./registry.js";

type Body = Record<string, unknown>;

// Drafts are immutable, private to an actor and distinct from brand events.
// Select the last revision before filtering out withdrawals or publications.
async function pending(c: PoolClient, a: TrustedIdentity, quoteId: string) {
  const rows = await c.query<{ draft: FxDraft }>(
    `SELECT d.body - 'scope' AS draft FROM quote_fx_drafts d
     WHERE d.actor_id=$1 AND d.body->>'scope'='plan' AND d.body#>>'{lines,0,quoteId}'=$2
       AND NOT (d.body ? 'withdrawn')
       AND NOT EXISTS (SELECT FROM quote_fx_drafts newer WHERE newer.id=d.id AND newer.actor_id=d.actor_id
                        AND newer.version>d.version)
       AND NOT EXISTS (SELECT FROM quote_fx_batches b WHERE b.id=d.id)`,
    [a.internalUserId, quoteId],
  );
  return new Map(rows.rows.map(({ draft }) => [sourceKey(draft.lines[0]), draft]));
}

export async function pendingPlanKeys(c: PoolClient, a: TrustedIdentity, quoteId: string) {
  return canPublish(a) ? new Set((await pending(c, a, quoteId)).keys()) : new Set<string>();
}

function source(b: Body): FxSource {
  return { quoteId: textField(b.quoteId), revisionId: textField(b.revisionId), priceVersionId: textField(b.priceVersionId) };
}

async function basis(c: PoolClient, a: TrustedIdentity, ref: FxSource, draft?: FxDraft): Promise<PlanAdjustmentBasis> {
  const ids = [ref.quoteId],
    key = sourceKey(ref);
  const books = await loadBooks(c, ids, { revisionIds: [ref.revisionId], published: true, allowDomestic: true });
  const e = books.entries.get(key);
  if (!e?.current || e.deleted || e.revision.readOnly) conflict("报价或当前修订已变化，请刷新报价");
  const item = option(e, books, await historicalQuotes(c, ids));
  if (!item || item.conflict || item.history)
    conflict(item?.conflict || (item?.history ? "请先在汇率事件中核对旧报价依据" : "请核对品牌、工价和原确认依据"));
  const estimate = (await readPlanEstimates(c, a, ids)).get(key);
  return {
    option: item,
    currency: e.plan.pricingParameters.laborCurrency,
    draft,
    readOnly: ledgerReadOnly(),
    ...(canViewPlanEstimate(a)
      ? {
          estimateVersion: estimate?.estimateVersion ?? 0,
          values: estimate?.values ?? planInputs(e.plan),
        }
      : {}),
  };
}

async function save(c: PoolClient, a: TrustedIdentity, draft: FxDraft, withdraw = false) {
  await checkDraft(c, a, draft, true);
  const version = draft.version + 1;
  const body = withdraw ? { scope: "plan", withdrawn: true } : { ...draft, version, scope: "plan" };
  await c.query("INSERT INTO quote_fx_drafts(id,actor_id,version,body) VALUES($1,$2,$3,$4)", [
    draft.id,
    a.internalUserId,
    version,
    body,
  ]);
  return { draftId: draft.id, version };
}

export async function planAdjustment(c: PoolClient, a: TrustedIdentity, b: Body) {
  if (b.action === "v5.planAdjustment" || b.action === "v5.planAdjustmentDiscard") {
    const read = b.action === "v5.planAdjustment";
    exactKeys(b, [
      "action",
      "quoteId",
      "revisionId",
      "priceVersionId",
      ...(read ? [] : ["requestId", "draftId", "version"]),
    ]);
    const ref = source(b);
    const draft = (await pending(c, a, ref.quoteId)).get(sourceKey(ref));
    if (read) return basis(c, a, ref, draft);
    if (!draft || draft.id !== uuid(b.draftId) || draft.version !== b.version) conflict("暂存已变化，请重新打开");
    return save(c, a, draft, true);
  }
  const hold = b.action === "v5.planAdjustmentSave",
    release = b.action === "v5.planAdjustmentPublish";
  if (!hold && !release && b.action !== "v5.planAdjustmentPreview") invalid("不支持的调价操作");
  exactKeys(b, [
    "action",
    "draft",
    "estimateVersion",
    ...(release ? ["fingerprint"] : []),
    ...(release || hold ? ["requestId"] : []),
  ]);
  const d = parseDraft(b.draft, !hold);
  const l = d.lines[0];
  if (d.lines.length !== 1 || d.appendTo || l.historicalEvent || l.ack === hold || l.delta !== "0")
    invalid("仅可对一个方案调价，原报出价保持不变");
  if (
    !normalizeShortLabel(d.shortReason) ||
    !d.rate ||
    !validDay(d.startsOn) ||
    !validDay(l.confirmedOn) ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(l.confirmed)
  )
    invalid("请核对调价原因、汇率、金额及日期");
  const prior = (await pending(c, a, l.quoteId)).get(sourceKey(l));
  if (prior ? prior.id !== d.id || prior.version !== d.version : d.version !== 0) conflict("暂存已变化，请重新打开");
  if (b.estimateVersion !== undefined && (!Number.isSafeInteger(b.estimateVersion) || Number(b.estimateVersion) < 0))
    invalid("估算版本无效");
  const scope = { estimateVersion: b.estimateVersion as number | undefined };
  if (hold) {
    const { option: o, currency, estimateVersion } = await basis(c, a, l);
    if (
      o.previous.id !== l.previousId ||
      l.originHash !== o.originHash ||
      estimateVersion !== scope.estimateVersion ||
      o.version !== l.version ||
      o.brandVersion !== l.brandVersion
    )
      conflict("报价或成本依据已变化，请重新试算");
    if (o.previous.startsOn && o.previous.startsOn > d.startsOn) conflict("已有更晚的价格档，不能插入旧调整");
    const same = d.rate === (currency === "CNY" ? "1" : canonicalDecimal(o.previous.rate));
    if (currency === "CNY" && !same) invalid("人民币工价只支持客户议价");
    if (same && canonicalDecimal(l.confirmed) === canonicalDecimal(o.previous.confirmed)) invalid("请先修改汇率或确认价");
    return save(c, a, d);
  }
  if (!release) return (await previewBatch(c, a, d, false, scope)).publicPreview;
  // No order, attribution, brand policy or other plan can be selected here.
  const result = await publish(c, a, d, { fingerprint: b.fingerprint, selected: [] }, scope);
  await appendOperationLog(c, a, {
    module: "报价中心",
    action: "修改客户确认",
    entityType: "Quote",
    entityId: l.quoteId,
    quoteId: l.quoteId,
    beforeData: null,
    afterData: { values: { batchId: result.batchId } },
    metadata: { workflowAction: "plan.adjustment", revisionId: l.revisionId, priceVersionId: l.priceVersionId },
  });
  return result;
}
