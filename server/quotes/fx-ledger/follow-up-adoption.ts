import type { PoolClient } from "pg";
import { requirePermission } from "../../auth/permissions.js";
import type { TrustedIdentity } from "../../auth/session.js";
import { HttpError } from "../../http/errors.js";
import type { CommercialLine } from "../../sales-orders/color-commercial.js";
import { identityUuid } from "../../sales-orders/identity-model.js";
import {
  difference, eligiblePrice, nextDeal, sourceKey,
  type FollowUpPreview, type FollowUpSelection, type QuoteOrder,
} from "../../../features/quote-center/model/fx-ledger.js";
import { loadBooks } from "./books.js";
import { assertLedgerWrite, conflict, ledgerEnabled } from "./common.js";
import { pricedDay, protectDeal } from "./delivery.js";
import { matchingColors } from "./intent.js";
import { orderHeads, readCandidates } from "./orders.js";
import { quoteOrders } from "./quote-orders.js";

function invalidChoice(): never {
  throw new HttpError(400, "invalid_follow_up_choice", "请逐色核对原订单的议价选择");
}

/** A follow-up is a same-quote replacement only. All mappings and prices come from the server. */
export function parseFollowUp(raw: Record<string, unknown>, quoteContextId?: string): FollowUpSelection {
  if (!ledgerEnabled() || !quoteContextId || quoteContextId !== raw.quoteId ||
      Object.keys(raw).sort().join() !== "followUp,kind,quoteId,revisionId" || raw.kind !== "quote" ||
      typeof raw.revisionId !== "string" || !raw.revisionId.trim() || raw.revisionId.length > 256)
    throw new HttpError(400, "invalid_business_source_selection", "报价或跟进版本无效");
  const input = raw.followUp as FollowUpSelection["followUp"];
  if (!input || Object.keys(input).sort().join() !== "choices,version" ||
      !Number.isSafeInteger(input.version) || input.version < 1 ||
      !Array.isArray(input.choices) || input.choices.length > 1000) invalidChoice();
  const seen = new Set<string | null>();
  for (const choice of input.choices) {
    if (!choice || Object.keys(choice).sort().join() !== "colorId,mode" ||
        (choice.colorId !== null && (typeof choice.colorId !== "string" || !identityUuid.test(choice.colorId))) ||
        seen.has(choice.colorId) || (choice.mode !== "new" && choice.mode !== "keep")) invalidChoice();
    seen.add(choice.colorId);
  }
  return { kind: "quote", quoteId: quoteContextId, revisionId: raw.revisionId, followUp: input };
}

export function requireFollowUpAccess(actor: TrustedIdentity) {
  assertLedgerWrite();
  requirePermission(actor.permissions, "order.view");
  requirePermission(actor.permissions, "quote.revision.view");
}

export async function followUpSource(c: PoolClient, id: string, selection: FollowUpSelection) {
  const { quoteId, revisionId, followUp } = selection;
  const [head] = await orderHeads(c, { orders: [id] });
  if (!head || head.quoteId !== quoteId || head.business !== "ainuoke_contract" || head.version !== followUp.version)
    throw new HttpError(409, "order_commercial_version_conflict", "原订单成交已变化");
  const [candidate] = await readCandidates(c, [head]);
  if (!candidate || candidate.problem || !matchingColors(candidate.colors, candidate.lines))
    conflict("订单颜色、件数或原采用依据已变化");
  const { basis } = candidate;
  protectDeal(basis);
  const books = await loadBooks(c, [quoteId], { published: true, allowDomestic: true, fullSnapshot: true });
  const [order] = await quoteOrders(c, quoteId, [candidate], books);
  if (order.followUp?.revisionId !== revisionId) conflict("订单已不再跟进该报价版本");
  if (order.followUp.awaitingConfirmation)
    throw new HttpError(409, "commercial_confirmation_required", "订单使用的新版方案尚未全部确认");

  const plans = order.lines.map(({ colorId, priceVersionId }) => {
    const prices = books.book.get(sourceKey({ quoteId, revisionId, priceVersionId }));
    if (!prices?.length) conflict("新版确认价依据不完整，请核对");
    const price = prices.length === 1 ? prices[0] : eligiblePrice(prices, pricedDay(basis));
    if (!price) conflict("请核对计价交期适用的价格");
    return { colorId, priceVersionId, priceId: price.id };
  });
  const source = {
    kind: "quote" as const, quoteId, revisionId,
    ...(candidate.colors.length
      ? { assignments: plans.map(({ colorId, ...plan }) => ({ colorId: colorId!, ...plan })) }
      : { priceVersionId: plans[0].priceVersionId, priceId: plans[0].priceId }),
  };
  return { source, order, books, basis };
}

/** Only the actual sale changes when keeping the negotiated difference.
 * The new confirmation remains the basis for the next adjustment. */
export function applyFollowUpChoices(
  selection: FollowUpSelection, order: QuoteOrder, lines: CommercialLine[], submit: boolean,
): FollowUpPreview {
  const prior = new Map(order.lines.map(line => [line.colorId, line]));
  const choices = new Map(selection.followUp.choices.map(choice => [choice.colorId, choice.mode]));
  if (lines.length !== prior.size) conflict("订单颜色已变化");
  const preview = lines.map(line => {
    const old = prior.get(line.colorId);
    const confirmed = line.baseSalePrice;
    if (!old || old.basis === null || confirmed === null || old.priceVersionId !== line.priceVersionId ||
        (line.colorId !== null && (line.quantity === null || difference(line.quantity, old.quantity) !== "0")))
      conflict("请核对颜色、数量和原成交依据");
    const { colorId, colorName, priceVersionName: name } = line;
    const { before, basis, quantity } = old;
    const negotiated = difference(before, basis) !== "0";
    const mode = choices.get(colorId);
    if (mode && !negotiated) invalidChoice();
    choices.delete(colorId);
    if (negotiated && !mode && submit)
      throw new HttpError(409, "follow_up_choice_required", "请先选择每个议价颜色的新成交价");
    const after = negotiated && !mode ? null : mode === "keep" ? nextDeal(before, basis, confirmed) : confirmed;
    if (after?.startsWith("-"))
      throw new HttpError(409, "follow_up_negative_price", "保留议价后成交价不能为负");
    line.salePrice = after;
    return { colorId, colorName, name, quantity, before, basis, confirmed, after };
  });
  if (choices.size) invalidChoice();
  return { day: order.date.day, lines: preview };
}

/** Keep the original reason intact. Very large contracts still retain each
 * line's base and actual price in the immutable commercial version. */
export function followUpReason(reason: string, preview?: FollowUpPreview) {
  const negotiated = preview?.lines.filter(line => difference(line.before, line.basis) !== "0");
  if (!negotiated?.length) return reason;
  let kept = 0;
  const details = negotiated.map(line => {
    const keep = line.after !== null && difference(line.after, line.confirmed) !== "0";
    if (keep) kept++;
    return (line.colorName || "整单") + (keep ? " 保留差额" : " 按新版价");
  });
  const full = reason + " · " + details.join("、");
  if (full.length <= 2000) return full;
  const summary = reason + " · 保留差额 " + kept + " 行，按新版价 " + (negotiated.length - kept) + " 行";
  return summary.length <= 2000 ? summary : reason;
}
