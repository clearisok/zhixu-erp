import { lockAdoptionInputs } from "./delivery.js";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { freezePhysicalOrderGroups } from "../../sales-orders/effective-attribution.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { lockQuoteTermsContext } from "../../confirmed-commercial-terms/repository.js";
import {
  difference,
  sourceKey,
  type FxChange,
  type FxDraft,
  type FxPreviewV5,
} from "../../../features/quote-center/model/fx-ledger.js";
import { loadBooks } from "./books.js";
import { adjusted, priceRow, storePrice, type Price } from "./calendar.js";
import { conflict, canAdjust, invalid, has, revisionAccess, sourceOf, uuid } from "./common.js";
import { checkDraft, historicalQuotes, option, predecessor, saveDraft } from "./registry.js";
import { proposals, publishBrands } from "./policy.js";
import { orderHeads, propose, readCandidates } from "./orders.js";
import { writePrice, decide } from "./write.js";
import { canViewPlanEstimate, readPlanEstimates } from "../plan-estimates.js";

/** Only the dedicated single-plan command can choose this scope. Never infer
 * it from a reason, unchanged FX, unchecked order rows or an arbitrary draft. */
type PlanScope = { estimateVersion?: number };
export async function previewBatch(c: PoolClient, a: TrustedIdentity, draft: FxDraft, lock = false, plan?: PlanScope) {
  if (!draft.shortReason) invalid("请填写调价原因");
  if (plan && (draft.appendTo || draft.lines.length !== 1 || !draft.lines[0].ack || draft.lines[0].historicalEvent))
    invalid("方案调价只能选择一个已确认方案");
  await checkDraft(c, a, draft, !!plan);
  const eventId = draft.appendTo ?? draft.id;
  const included = draft.lines.filter((l) => l.ack);
  const ids = [...new Set(included.map((l) => l.quoteId))].sort();
  if (lock) {
    for (const l of [...included].sort((l, r) => (sourceKey(l) < sourceKey(r) ? -1 : 1)))
      await lockQuoteTermsContext(c, sourceOf(l));
    await c.query("SELECT id FROM quote_center_quotes WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE", [ids]);
  }
  const books = await loadBooks(c, [...new Set(draft.lines.map((l) => l.quoteId))], plan
      ? { revisionIds: [included[0].revisionId], published: true, allowDomestic: true, fullSnapshot: true } : undefined),
    legacy = await historicalQuotes(c, ids);
  const estimates = await readPlanEstimates(c, a, ids);
  const estimateVersions = included.map(line => canViewPlanEstimate(a) ? estimates.get(sourceKey(line))?.estimateVersion ?? 0 : undefined);
  if (plan && plan.estimateVersion !== estimateVersions[0]) conflict("方案估算已变化，请重新试算");
  const excluded = draft.lines
    .filter((l) => !l.ack)
    .map((l) => {
      const e = books.entries.get(sourceKey(l));
      const label =
        e && (e.current || has(a, "quote.revision.view"))
          ? [e.brand, e.revision.baseInfo.quoteStyleNo || e.code, e.revision.revisionLabel, e.plan.name].join(" · ")
          : "原方案不可用";
      return { ...sourceOf(l), label };
    });
  const additions = new Map<string, Price>(),
    brands = new Set<string>(),
    changes: FxChange[] = [];
  for (const l of included) {
    const key = sourceKey(l),
      entry = books.entries.get(key);
    if (!entry) conflict("找不到报价方案，请重新选择");
    if (plan && (!entry.current || entry.revision.readOnly)) conflict("当前修订已变化，请刷新工作台");
    revisionAccess(a, !entry.current);
    const o = option(entry, books, legacy, draft);
    if (!o) conflict("品牌、工价或客人原确认不再有效");
    if (plan && o.history) conflict("请先在汇率事件中核对旧报价依据");
    const before = predecessor(o, l, books.book.get(key)!.at(-1)!);
    const after = adjusted(before, l, draft.rate, draft.startsOn, eventId, plan ? "plan" : "brand");
    additions.set(key, after);
    brands.add(o.brandId);
    changes.push({
      ...sourceOf(l),
      brand: o.brand,
      style: o.style,
      revision: o.revision,
      name: o.name,
      before: priceRow(before),
      after: priceRow(after),
      suggested: after.snapshot.suggested!,
      delta: l.delta,
      evidence: l.evidence,
      historicalEvent: l.historicalEvent,
    });
  }
  const policies = plan ? [] : await proposals(c, [...brands].sort(), draft, lock);
  const adjust = !plan && canAdjust(a);
  let heads = adjust ? await orderHeads(c, { quotes: ids }) : [];
  if (!has(a, "quote.revision.view"))
    heads = heads.filter((h) =>
      [...books.entries.values()].some((e) => e.current && e.quoteId === h.quoteId && e.revisionId === h.revisionId),
    );
  if (heads.length > 500) invalid("一次最多复核 500 张订单，请缩小报价范围");
  if (lock && heads.length)
    await freezePhysicalOrderGroups(
      c,
      heads.map((h) => h.id),
    );
  if (lock)
    await lockAdoptionInputs(
      c,
      heads.map((h) => h.id),
    );
  const orders = (await readCandidates(c, heads)).map((candidate) => propose(candidate, books.book, additions));
  const publicPreview: FxPreviewV5 = {
    shortReason: draft.shortReason,
    reason: draft.reason.trim() ? draft.reason : draft.shortReason,
    changes,
    orders: orders.map((o) => o.proposal),
    excluded,
    brands: policies.map(({ name, before, after, enabled }) => ({ name, before, after, enabled })),
    canAdjust: adjust,
    fingerprint: productHash([draft, plan ? "plan" : "brand", estimateVersions, policies, changes, excluded, adjust, orders.map((p) => p.fingerprint)]),
  };
  return { publicPreview, orders, books, policies, additions, eventId };
}
export async function publish(c: PoolClient, a: TrustedIdentity, d: FxDraft, b: Record<string, unknown>, plan?: PlanScope) {
  const { publicPreview: preview, orders, books, policies, additions, eventId } = await previewBatch(c, a, d, true, plan);
  if (b.fingerprint !== preview.fingerprint) conflict("订单、交期、报价或权限已变化，请重新预览");
  if (!Array.isArray(b.selected)) invalid("请确认本次订单范围");
  const selected = b.selected.map(uuid);
  if (
    new Set(selected).size !== selected.length ||
    selected.some((id) => !orders.some((o) => o.proposal.id === id && !o.proposal.reason))
  )
    conflict("所选订单不在可执行范围内");
  const seqs = new Map<string, number>();
  for (const [key, p] of additions) {
    const previous = books.book.get(key)!.at(-1)!;
    if (previous.seq === 0) await storePrice(c, a.internalUserId, null, previous);
    await storePrice(c, a.internalUserId, d.id, p);
    seqs.set(previous.id, previous.seq);
    seqs.set(p.id, p.seq);
  }
  for (const ch of preview.changes) {
    ch.before.seq = seqs.get(ch.before.id)!;
    ch.after.seq = seqs.get(ch.after.id)!;
  }
  for (const order of orders)
    for (const line of order.proposal.lines)
      if (line.target) line.target.seq = seqs.get(line.target.id) ?? line.target.seq;
  const { changes, brands, excluded } = preview;
  await c.query(
    `INSERT INTO quote_fx_batches(id,event_id,rate,starts_on,reason,actor_id,result)
  VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [
      d.id,
      eventId,
      d.rate,
      d.startsOn,
      preview.reason,
      a.internalUserId,
      { shortReason: preview.shortReason, changes, orders: preview.orders, brands, selected, excluded,
        ...(plan ? { scope:"plan", kind: !changes[0].before.rate ||
          difference(changes[0].before.rate, changes[0].after.rate) === "0" ? "negotiation" : "exchange" } : {}) },
    ],
  );
  if (!plan) await publishBrands(c, a.internalUserId, policies, d);
  for (const p of orders) {
    if (selected.includes(p.proposal.id)) await writePrice(c, a, p, preview.reason, d.id);
    else if (!p.proposal.reason) await decide(c, a, p, "skip", p.proposal.target, "本次未选", { batchId: d.id });
  }
  const remaining = d.lines.filter((l) => !l.ack);
  const remainingId = remaining.length ? randomUUID() : undefined;
  if (remainingId)
    await saveDraft(c, a, {
      ...d,
      id: remainingId,
      version: 0,
      appendTo: eventId,
      lines: remaining.map((l) => {
        const entry = books.entries.get(sourceKey(l)),
          brand = policies.find((p) => p.id === entry?.revision.baseInfo.brandId);
        return {
          ...l,
          brandVersion: brand?.enabled && brand.version === l.brandVersion ? brand.version + 1 : l.brandVersion,
        };
      }),
    });
  return { batchId: d.id, updated: selected.length, remainingId };
}
