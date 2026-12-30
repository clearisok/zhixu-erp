import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { requirePermission } from "../../auth/permissions.js";
import { freezePhysicalOrderGroups } from "../../sales-orders/effective-attribution.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import {
  sourceKey,
  validDay,
  type FxReview,
  type FxRange,
  type FxActivity,
  type FxVerification,
  type FxQueueRow,
} from "../../../features/quote-center/model/fx-ledger.js";
import { loadBooks, type Books } from "./books.js";
import { choice, priceRow } from "./calendar.js";
import {
  canAdjust,
  has,
  conflict,
  exactKeys,
  invalid,
  ledgerReadOnly,
  revisionAccess,
  textField,
  uuid,
} from "./common.js";
import { deliveryBases, protectDeal, lockAdoptionInputs } from "./delivery.js";
import { orderHeads, readCandidates, type Candidate } from "./orders.js";
import { matchingColors } from "./intent.js";
import { currentPlan, quoteOrders } from "./quote-orders.js";
import { writePrice, decide } from "./write.js";

export { currentPlan };
export const canVerify = (a: TrustedIdentity) => canAdjust(a) && has(a, "quote.confirm", "commercial.labor.view");
export const directoryAdoption = () => process.env.WEAVEOPS_FX_CATALOG_PRICING === "1";
function inspect(a: TrustedIdentity) {
  for (const k of ["quote.view", "commercial.sale.view", "order.view"] as const) requirePermission(a.permissions, k);
}
function access(a: TrustedIdentity, head: { head: string | null }) {
  return head.head ? canAdjust(a) : has(a, "order.commercial.adopt", "commercial.labor.view");
}
async function inheritedPlans(c: PoolClient, candidate: Candidate, books: Books): Promise<FxRange["inherited"]> {
  const { head, lines, colors } = candidate;
  if (candidate.problem || !matchingColors(colors, lines)) return;
  // A domestic base price can establish the adoption evidence for a follow-up,
  // but must not add a new price choice to the existing exchange-rate ranges.
  const source = lines.some(l => l.source.laborCurrency === "CNY" && !books.book.has(sourceKey(l.source)))
    ? await loadBooks(c, [head.quoteId], { published: true, allowDomestic: true, fullSnapshot: true })
    : books;
  const [order] = await quoteOrders(c, head.quoteId, [candidate], source);
  if (!order.followUp) return;
  return {
    version: head.version,
    revisionId: order.followUp.revisionId,
    assignments: lines.map(({ colorId, priceVersionId }) => ({ colorId, priceVersionId })),
  };
}
export async function ranges(c: PoolClient, a: TrustedIdentity, orderId: string, quoteId: string): Promise<FxRange> {
  inspect(a);
  const h = (await orderHeads(c, { orders: [orderId] }))[0];
  if (!h || h.business !== "ainuoke_contract") conflict("有效成衣合同已变化");
  const canInherit = h.head && h.quoteId === quoteId && !ledgerReadOnly() && canAdjust(a)
    && has(a, "order.commercial.adopt", "commercial.labor.view", "quote.revision.view");
  const candidate = canInherit ? (await readCandidates(c, [h]))[0] : undefined;
  const basis = canInherit ? candidate?.basis : (await deliveryBases(c, [orderId])).get(orderId);
  if (!basis) conflict("有效成衣合同已变化");
  const books = await loadBooks(c, [quoteId]);
  const inherited = candidate && await inheritedPlans(c, candidate, books);
  const entries = [...books.entries.values()].filter((e) => !e.deleted && (e.current || has(a, "quote.revision.view")));
  const options = entries.flatMap((e) => {
    const prices = books.book.get(sourceKey(e)) ?? [];
    if (!prices.length) return [];
    const reason = e.conflict
      ? "报价成本或确认已变化"
      : prices.length > 1
        ? (basis.date.warning ?? (basis.date.pending ? "请先核实艾诺科交期" : null))
        : null;
    return [
      {
        quoteId: e.quoteId,
        revisionId: e.revisionId,
        priceVersionId: e.priceVersionId,
        price: reason ? null : choice(prices, basis.date.day ?? (prices.length === 1 ? "2000-01-01" : null)),
        all: prices.map(priceRow),
        reason,
      },
    ];
  });
  return {
    date: basis.date,
    quantity: basis.quantity,
    contractNo: basis.contractNo,
    ...(inherited && { inherited }),
    options,
    canDate: access(a, h) && !ledgerReadOnly(),
    directoryAdoption: directoryAdoption(),
  };
}
type History = {
  kind: string;
  at: Date;
  actor: string;
  reason: string;
  evidence: {
    lines?: { colorName: string | null; before: string; after: string }[];
    after?: string;
    date?: { day: string | null };
    items?: FxVerification[];
  };
};
async function activity(c: PoolClient, id: string, a: TrustedIdentity): Promise<FxActivity[]> {
  const rows = (
    await c.query<History>(
      `SELECT kind,d.created_at AS at,u.display_name AS actor,reason,evidence
 FROM quote_fx_decisions d JOIN app_users u ON u.id=d.actor_id WHERE sales_order_id=$1 ORDER BY d.seq DESC`,
      [id],
    )
  ).rows;
  const versions = (
    await c.query(
      `SELECT v.version,v.change_kind AS kind,v.id::text,v.adopted_at AS at,u.display_name AS actor,v.reason,
   COALESCE(string_agg(concat_ws(' ',l.color_name,l.price_version_name,l.actual_sale_price::text), ' / ' ORDER BY l.position),v.confirmed_sale_price::text) AS detail
 FROM sales_order_commercial_versions v JOIN app_users u ON u.id=v.actor_id LEFT JOIN sales_order_commercial_lines l ON l.commercial_version_id=v.id
 WHERE v.sales_order_id=$1 GROUP BY v.id,u.display_name ORDER BY v.version DESC`,
      [id],
    )
  ).rows;
  return [
    ...rows.map((r) => ({
      kind: r.kind,
      at: r.at.toISOString(),
      actor: r.actor,
      reason: canAdjust(a) && (r.kind !== "verify" || canVerify(a)) ? r.reason : "",
      detail:
        r.evidence.lines?.map((x) => [x.colorName, x.before, "→", x.after].filter(Boolean).join(" ")).join(" / ") ??
        r.evidence.date?.day ??
        undefined,
    })),
    ...versions
      .filter((v) => !rows.some((r) => r.evidence.after === v.id))
      .map((v) => ({
        kind: v.kind,
        at: v.at.toISOString(),
        actor: v.actor,
        reason: canAdjust(a) ? v.reason : "",
        detail: v.detail,
      })),
  ].sort((x, y) => y.at.localeCompare(x.at));
}
export async function review(c: PoolClient, a: TrustedIdentity, b: Record<string, unknown>, lock = false) {
  inspect(a);
  const id = uuid(b.orderId);
  const h = (await orderHeads(c, { orders: [id] }))[0];
  if (!h || h.business !== "ainuoke_contract") conflict("订单变更或非成衣合同");
  if (lock) {
    await freezePhysicalOrderGroups(c, [id]);
    await lockAdoptionInputs(c, [id]);
  }
  const books = await loadBooks(c, h.quoteId ? [h.quoteId] : []);
  const e = [...books.entries.values()].find((v) => v.revisionId === h.revisionId);
  if (h.head) revisionAccess(a, !e?.current);
  const candidate = (await readCandidates(c, [h]))[0];
  if (!candidate) conflict("有效订单归属已变化");
  const plan = currentPlan(candidate, books);
  const response: FxReview = {
    proposal: plan.proposal,
    fingerprint: productHash([plan.fingerprint, plan.proposal.reason, plan.proposal.target]),
    history: lock ? [] : await activity(c, id, a),
    canVerify:
      canVerify(a) &&
      !candidate.problem &&
      !candidate.basis.frozen &&
      (plan.proposal.needsBasis ||
        (candidate.basis.verified?.scope === candidate.scope && candidate.lines.some((l) => !l.source.fx))),
    canDate: access(a, h),
    canAdjust: canAdjust(a),
    directoryAdoption: directoryAdoption(),
    readOnly: ledgerReadOnly(),
  };
  return { plan, response };
}
function proofItems(input: unknown, c: Candidate): FxVerification[] {
  if (!Array.isArray(input) || input.length !== c.lines.length || !input.length) invalid("请核对每个颜色的接续依据");
  const items = input.map((row) => {
    exactKeys(row, ["colorId", "rate", "confirmed", "from", "evidence"]);
    const { colorId, rate, confirmed, from, evidence } = row;
    if (
      typeof rate !== "string" ||
      !/^\d{1,3}(?:\.\d{1,6})?$/.test(rate) ||
      Number(rate) <= 0 ||
      typeof confirmed !== "string" ||
      !/^\d{1,12}(?:\.\d{1,18})?$/.test(confirmed) ||
      !validDay(from)
    )
      invalid("请核对已含汇率、确认基准和向前生效日");
    return { colorId: colorId === null ? null : uuid(colorId), rate, confirmed, from, evidence: textField(evidence) };
  });
  if (c.lines.some((l) => items.filter((i) => i.colorId === l.colorId).length !== 1)) invalid("需逐色指定稳定来源");
  return items;
}
export async function decision(c: PoolClient, a: TrustedIdentity, b: Record<string, unknown>, preview = false) {
  exactKeys(
    b,
    preview
      ? ["action", "orderId", "quoteId", "kind", "fingerprint", "reason", "items"]
      : ["action", "orderId", "quoteId", "requestId", "kind", "fingerprint", "reason", "items", "proof"],
  );
  const { plan, response } = await review(c, a, b, !preview);
  const { proposal: p, candidate: k } = plan,
    { basis, head } = k;
  if (response.fingerprint !== b.fingerprint) conflict("订单、价格或交期已变化，请重新核对");
  const reason = textField(b.reason, 1000);
  if (b.kind === "date" || b.kind === "keep_date") {
    if (!response.canDate)
      requirePermission(a.permissions, head.head ? "quote.order_price.adjust" : "order.commercial.adopt");
    if (!response.canDate || !p.date.pending || p.date.warning || !p.date.directory) conflict("没有可核实的目录日");
    if (b.kind === "date" && !directoryAdoption()) conflict("目录日尚未完成业务核验，请等待合同详情");
    if (!preview)
      await decide(c, a, plan, b.kind, basis.directoryTarget, reason, {
        adopted: b.kind === "date" ? p.date.directory : p.date.contract,
      });
  } else {
    if (!canAdjust(a)) {
      requirePermission(a.permissions, "quote.order_price.adjust");
      requirePermission(a.permissions, "commercial.sale.edit");
    }
    if (!head.head || !head.quoteId || head.quoteId !== b.quoteId) conflict("请从当前报价复核该订单");
    if (b.kind === "verify") {
      requirePermission(a.permissions, "quote.confirm");
      requirePermission(a.permissions, "commercial.labor.view");
      protectDeal(basis);
      if (
        k.problem ||
        !k.scope ||
        (!p.needsBasis && basis.verified?.scope !== k.scope) ||
        k.lines.every((l) => l.source.fx)
      )
        conflict("当前成交不能直接接续");
      const items = proofItems(b.items, k);
      const proof = productHash([response.fingerprint, items, reason]);
      if (preview) return { proof, before: p.before, after: p.before };
      if (proof !== b.proof) conflict("请先预览历史依据");
      await decide(c, a, plan, "verify", k.scope, reason, { scope: k.scope, items, before: p.before, unchanged: true });
    } else if (b.kind === "lock" || b.kind === "unlock") {
      if (basis.locked !== (b.kind === "unlock")) conflict("锁价状态已变化");
      if (!preview) await decide(c, a, plan, b.kind, basis.binding, reason, {});
    } else if (b.kind === "keep") {
      protectDeal(basis);
      if (p.reason || !p.applicable) conflict(p.reason ?? "没有待复核价格");
      if (!preview) await decide(c, a, plan, "keep", p.target, reason, { lines: p.lines });
    } else if (b.kind === "apply") {
      if (!preview) await writePrice(c, a, plan, reason);
    } else invalid("未知决定");
  }
  return { updated: b.kind === "apply" ? 1 : 0 };
}
export async function queue(c: PoolClient, a: TrustedIdentity) {
  inspect(a);
  const heads = (await orderHeads(c, {})).filter((h) => h.head && h.quoteId && h.business === "ainuoke_contract");
  const rows: FxQueueRow[] = [];
  for (let i = 0; i < heads.length; i += 200) {
    const chunk = heads.slice(i, i + 200),
      books = await loadBooks(c, [...new Set(chunk.map((h) => h.quoteId))]);
    const byRevision = new Map([...books.entries.values()].map((e) => [JSON.stringify([e.quoteId, e.revisionId]), e]));
    for (const x of await readCandidates(c, chunk)) {
      const e = byRevision.get(JSON.stringify([x.head.quoteId, x.head.revisionId]));
      if (!e?.current && !has(a, "quote.revision.view")) continue;
      const p = currentPlan(x, books).proposal;
      const status = p.locked
        ? "长期锁价"
        : p.date.pending
          ? "交期待核"
          : p.classification !== "A"
            ? "历史待核"
            : p.pending
              ? "价格复核"
              : p.kept
                ? "本次保价"
                : p.skipped
                  ? "本次未选"
                  : p.date.warning
                    ? "交期待核"
                    : "";
      if (status)
        rows.push({
          id: p.id,
          number: p.number,
          style: e?.revision.baseInfo.quoteStyleNo ?? "",
          brand: e?.brand ?? "",
          revision: e?.revision.revisionLabel ?? "",
          quoteId: p.quoteId,
          revisionId: p.revisionId,
          status,
          reason: p.reason,
          date: p.date.day,
          delta: p.delta,
          version: p.version,
        });
    }
  }
  return rows;
}
