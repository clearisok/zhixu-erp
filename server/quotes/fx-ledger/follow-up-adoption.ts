import type { PoolClient } from "pg";
import { requirePermission } from "../../auth/permissions.js";
import type { TrustedIdentity } from "../../auth/session.js";
import { HttpError } from "../../http/errors.js";
import type { CommercialLine } from "../../sales-orders/color-commercial.js";
import { identityUuid } from "../../sales-orders/identity-model.js";
import {
  difference, eligiblePrice, nextDeal, sourceKey,
  type FollowUpChoice, type FollowUpPreview, type FollowUpSelection, type QuoteOrder,
} from "../../../features/quote-center/model/fx-ledger.js";
import { loadBooks } from "./books.js";
import type { Plan } from "./calendar.js";
import { assertLedgerWrite, canPrice, conflict, ledgerEnabled } from "./common.js";
import { pricedDay, protectDeal } from "./delivery.js";
import { matchingColors } from "./intent.js";
import { orderHeads, readCandidates } from "./orders.js";
import { quoteOrders } from "./quote-orders.js";

function invalidChoice(): never {
  throw new HttpError(400, "invalid_follow_up_choice", "请逐色核对议价与独立工价选择");
}

function validateChoices(choices: FollowUpChoice[]) {
  if (!Array.isArray(choices) || choices.length > 1000) invalidChoice();
  const seen = new Set<string | null>();
  for (const choice of choices) {
    if (!choice || Object.keys(choice).sort().join() !== "colorId,mode" ||
        (choice.colorId !== null && (typeof choice.colorId !== "string" || !identityUuid.test(choice.colorId))) ||
        seen.has(choice.colorId) || (choice.mode !== "new" && choice.mode !== "keep")) invalidChoice();
    seen.add(choice.colorId);
  }
}

/** A follow-up is a same-quote replacement only. All mappings and prices come from the server. */
export function parseFollowUp(raw: Record<string, unknown>, quoteContextId?: string): FollowUpSelection {
  if (!ledgerEnabled() || !quoteContextId || quoteContextId !== raw.quoteId ||
      Object.keys(raw).sort().join() !== "followUp,kind,quoteId,revisionId" || raw.kind !== "quote" ||
      typeof raw.revisionId !== "string" || !raw.revisionId.trim() || raw.revisionId.length > 256)
    throw new HttpError(400, "invalid_business_source_selection", "报价或跟进版本无效");
  const input = raw.followUp as FollowUpSelection["followUp"];
  if (!input || !["choices,version", "choices,laborChoices,version"].includes(Object.keys(input).sort().join()) ||
      !Number.isSafeInteger(input.version) || input.version < 1) invalidChoice();
  validateChoices(input.choices);
  if ("laborChoices" in input) validateChoices(input.laborChoices!);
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
  return { source, order, books, basis, original: candidate.lines };
}

/** Re-selecting the inherited mapping is the same operation from either entry point.
 * Never trust the UI's cached revision or assignments to decide whether choices are required. */
export async function checkReassignment(
  c: PoolClient, actor: TrustedIdentity, id: string, lines: CommercialLine[],
) {
  const [head] = await orderHeads(c, { orders: [id] });
  if (!head?.head) conflict("原订单成交已变化");
  const [candidate] = await readCandidates(c, [head]);
  if (!candidate) conflict("原订单依据已变化");
  const original = new Map(candidate.lines.map(line => [line.colorId, line]));
  const target = lines[0].source;
  const books = await loadBooks(c, [head.quoteId], { published: true, allowDomestic: true, fullSnapshot: true });
  const [order] = await quoteOrders(c, head.quoteId, [candidate], books);
  if (head.quoteId === target.quoteId && order.followUp?.revisionId === target.revisionId &&
      matchingColors(candidate.colors, candidate.lines) && lines.length === original.size &&
      lines.every(line => original.get(line.colorId)?.priceVersionId === line.priceVersionId)) {
    requireFollowUpAccess(actor);
    throw new HttpError(409, "follow_up_required", "请通过采用新版价格逐色核对");
  }
  const basis = new Map(order.lines.map(line => [line.colorId, line.basis]));
  const resets = candidate.lines.flatMap(line => {
    const confirmed = basis.get(line.colorId) ?? line.baseSalePrice;
    const negotiation = confirmed !== null && line.salePrice !== null && difference(line.salePrice, confirmed) !== "0";
    const labor = !!line.laborConfirmationSource;
    if (labor) requirePermission(actor.permissions, "commercial.labor.edit");
    return negotiation || labor ? [{ colorName: line.colorName, negotiation, labor }] : [];
  });
  return resets.length ? resets : undefined;
}

/** Whitelist physical attributes only. Revision ids, copied row ids, prices,
 * markup and other internal costs never enter the comparison or the response. */
function specifications(line: CommercialLine) {
  const plan = line.product.priceVersion as Plan;
  const measurement = (name: string, value: string | null, unit: string) =>
    value == null ? "" : name + value + unit;
  const describe = (parts: string[]) => parts.filter(Boolean).join(" · ");
  return {
    "生产地": [plan.pricingParameters.manufacturingCountry].filter(Boolean),
    "加工": [plan.labor?.description].filter(Boolean),
    "面料": (plan.fabrics ?? []).map(f => describe([
      f.name, f.composition, measurement("段长 ", f.segmentLengthCm, " cm"), measurement("净幅 ", f.netWidthCm, " cm"),
      measurement("", f.gsm, " g/m²"), measurement("损耗 ", f.lossRate, "%"), f.purchaseUnit === "kg" ? "千克" : "米", f.supplier,
    ])),
    "辅料": (plan.trims ?? []).map(t => describe([
      t.name, t.specification, measurement("用量 ", t.usage, t.unit), measurement("损耗 ", t.lossRate, "%"), t.supplier,
    ])),
  };
}

function productionChanges(old: CommercialLine, line: CommercialLine) {
  const prior = specifications(old);
  const next = specifications(line);
  return (Object.keys(prior) as (keyof typeof prior)[]).flatMap(field => {
    // Compare multisets. Reordering or copying a row alone is not a production change.
    const after = [...next[field]];
    const before = prior[field].filter(value => {
      const index = after.indexOf(value);
      if (index < 0) return true;
      after.splice(index, 1);
      return false;
    });
    return before.length || after.length ? [{ field, before, after }] : [];
  });
}

function applyLaborChoice(actor: TrustedIdentity, old: CommercialLine, line: CommercialLine,
  choice: FollowUpChoice["mode"] | undefined, submit: boolean): FollowUpPreview["lines"][number]["labor"] {
  const independent = !!old.laborConfirmationSource;
  const canReplace = !independent || actor.permissions.includes("commercial.labor.edit");
  const mode = independent ? choice ?? null : "new";
  if (!independent && choice) invalidChoice();
  if (mode === null && submit)
    throw new HttpError(409, "follow_up_labor_required", "请逐色选择是否保留原独立工价");
  if (!canReplace && mode === "new") requirePermission(actor.permissions, "commercial.labor.edit");
  const proposed = { price: line.laborPrice, currency: line.laborCurrency };
  const before = { price: old.laborPrice, currency: old.laborCurrency };
  if (mode === "keep") {
    // Only retain the independently confirmed labor channel. Sale, FX and
    // production evidence must still point to the newly adopted quotation.
    line.laborPrice = old.laborPrice;
    line.laborCurrency = old.laborCurrency;
    line.laborConfirmationSource = old.laborConfirmationSource;
  }
  return { before, proposed, independent, mode, canReplace };
}

/** Only the actual sale changes when keeping the negotiated difference.
 * The new confirmation remains the basis for the next adjustment. */
export function applyFollowUpChoices(
  actor: TrustedIdentity, selection: FollowUpSelection, order: QuoteOrder, original: CommercialLine[],
  lines: CommercialLine[], submit: boolean,
): FollowUpPreview {
  const prior = new Map(order.lines.map(line => [line.colorId, line]));
  const originals = new Map(original.map(line => [line.colorId, line]));
  const choices = new Map(selection.followUp.choices.map(choice => [choice.colorId, choice.mode]));
  const laborChoices = new Map(selection.followUp.laborChoices?.map(choice => [choice.colorId, choice.mode]));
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
    const previous = originals.get(colorId);
    if (!previous) conflict("原成交颜色已变化");
    const labor = applyLaborChoice(actor, previous, line, laborChoices.get(colorId), submit);
    laborChoices.delete(colorId);
    return { colorId, colorName, name, quantity, before, basis, confirmed, after, labor,
      ...(canPrice(actor) && { changes: productionChanges(previous, line) }) };
  });
  if (choices.size || laborChoices.size) invalidChoice();
  return { day: order.date.day, lines: preview };
}

/** Keep the original reason intact. Very large contracts still retain each
 * line's base and actual price in the immutable commercial version. */
export function followUpReason(reason: string, preview?: FollowUpPreview) {
  const negotiated = preview?.lines.filter(line => difference(line.before, line.basis) !== "0");
  const labor = preview?.lines.filter(line => line.labor.independent);
  if (!negotiated || !labor || (!negotiated.length && !labor.length)) return reason;
  let kept = 0;
  const details = negotiated.map(line => {
    const keep = line.after !== null && difference(line.after, line.confirmed) !== "0";
    if (keep) kept++;
    return (line.colorName || "整单") + (keep ? " 保留差额" : " 按新版价");
  });
  for (const line of labor) {
    details.push((line.colorName || "整单") + (line.labor.mode === "keep" ? " 保留独立工价" : " 采用新版工价"));
  }
  const full = reason + " · " + details.join("、");
  if (full.length <= 2000) return full;
  const keptLabor = labor.filter(line => line.labor.mode === "keep").length;
  const summary = reason + " · 保留差额 " + kept + " 行，按新版价 " + (negotiated.length - kept) + " 行" +
    (labor.length ? "，保留独立工价 " + keptLabor + " 行，采用新版工价 " + (labor.length - keptLabor) + " 行" : "");
  return summary.length <= 2000 ? summary : reason;
}
