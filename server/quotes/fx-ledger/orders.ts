import type { PoolClient } from "pg";
import { commercialLineColumns, type CommercialLine } from "../../sales-orders/color-commercial.js";
import { identifyOrderColors } from "../../sales-orders/color-identities.js";
import { effectiveOrderJoins, sourceOwnerSql } from "../../sales-orders/effective-order-sql.js";
import { verifiedOrderBusinessSql } from "../../sales-orders/business-verification-sql.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import {
  difference,
  extended,
  total,
  sourceKey,
  nextDeal,
  eligiblePrice,
  type FxColor,
  type OrderProposal,
  type FxAssignment,
} from "../../../features/quote-center/model/fx-ledger.js";
import { priceRow, type Book, type Price } from "./calendar.js";
import { deliveryBases, type DateBasis } from "./delivery.js";
import { oldLinks, priorEvidence, scopeHash, structuralIssue, type Prior } from "./history.js";

type Head = {
  id: string;
  head: string | null;
  lifecycle?: string;
  version: number;
  quoteId: string;
  revisionId: string;
  business: string;
  adoptionId: string;
  legacy: boolean;
};
type Color = { orderId: string; sourceLineIdentity: string; colorName: string; quantity: string };
type Stored = CommercialLine & { orderId: string; linked: boolean };
type Proof = Awaited<ReturnType<typeof oldLinks>> extends Map<string, infer T> ? T : never;
export type Candidate = {
  head: Head;
  basis: DateBasis;
  lines: CommercialLine[];
  links: Proof;
  colors: ReturnType<typeof identifyOrderColors>;
  problem: string | null;
  scope: string;
};
export async function orderHeads(c: PoolClient, filter: { quotes?: string[]; orders?: string[] }) {
  return (
    await c.query<Head>(
      `SELECT so.id::text,so.lifecycle_state AS lifecycle,v.id::text AS head,coalesce(v.version,0) AS version,
   coalesce(v.quote_id,so.source_quote_id,'') AS "quoteId",coalesce(v.revision_id,so.source_revision_id,'') AS "revisionId",
   v.pricing_scope='legacy_uniform' AS legacy,(SELECT m.id::text FROM sales_order_commercial_versions m WHERE m.sales_order_id=so.id
    AND m.change_kind IN ('source_adoption','source_replacement') ORDER BY m.version DESC LIMIT 1) AS "adoptionId",
   ${verifiedOrderBusinessSql(true, true)} AS business
   FROM sales_orders so ${effectiveOrderJoins(true)} LEFT JOIN sales_order_commercial_heads h ON h.sales_order_id=so.id
   LEFT JOIN sales_order_commercial_versions v ON v.id=h.current_version_id
   WHERE so.id=attribution.effective_order_id
   AND ($1::text[] IS NULL OR coalesce(v.quote_id,so.source_quote_id)=ANY($1::text[]))
   AND ($2::uuid[] IS NULL OR so.id=ANY($2::uuid[]))
   ORDER BY so.id`,
      [filter.quotes ?? null, filter.orders ?? null],
    )
  ).rows;
}
function group<T extends { orderId: string }>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    let values = map.get(row.orderId);
    if (!values) {
      values = [];
      map.set(row.orderId, values);
    }
    values.push(row);
  }
  return map;
}
function check(head: Head, basis: DateBasis, lines: CommercialLine[], colors: Candidate["colors"]) {
  if (head.business !== "ainuoke_contract") return head.business === "processing" ? "加工批次不适用" : "缺少可信合同";
  if (!head.head || !lines.length || !head.adoptionId) return "缺少成交或产品证据，请先维护来源";
  const structural = lines.map((l) => structuralIssue(l, head)).find(Boolean);
  if (structural) return structural;
  if (!basis.quantity || Number(basis.quantity) <= 0) return "合同件数待核";
  if (colors.some((x) => x.ambiguous) || lines.length !== (colors.length || 1))
    return "颜色身份或数量已变化，请核对来源";
  for (const line of lines) {
    if (!colors.length && line.colorId === null) continue;
    const color = colors.find((v) => v.id === line.colorId);
    if (!color || !color.quantity || line.quantity === null || difference(color.quantity, line.quantity) !== "0")
      return "逐色件数与原成交不一致";
  }
  if (colors.length && difference(total(...colors.map((x) => x.quantity)), basis.quantity) !== "0")
    return "逐色合计与整单件数不一致";
  return null;
}
export async function readCandidates(c: PoolClient, heads: Head[]) {
  if (!heads.length) return [];
  const ids = heads.map((h) => h.id),
    bases = await deliveryBases(c, ids);
  const rows = group(
    (
      await c.query<Stored>(
        `SELECT ${commercialLineColumns},sales_order_id::text AS "orderId",
   EXISTS(SELECT 1 FROM quote_fx_adoptions a WHERE a.line_id=sales_order_commercial_lines.id AND a.price_id=source_snapshot#>>'{fx,priceId}'
    AND a.basis::text=source_snapshot#>>'{fx,confirmed}' AND a.evidence_hash=source_snapshot#>>'{fx,evidenceHash}') AS linked
   FROM sales_order_commercial_lines WHERE commercial_version_id=ANY($1::uuid[]) ORDER BY sales_order_id,position`,
        [heads.flatMap((h) => (h.head ? [h.head] : []))],
      )
    ).rows,
  );
  const shades = group(
    (
      await c.query<Color>(
        `SELECT so.id::text AS "orderId",cm.source_line_identity AS "sourceLineIdentity",
   cm.color_name AS "colorName",cm.quantity::text FROM sales_orders so ${effectiveOrderJoins(true)}
   JOIN ainuoke_sales_order_color_mirrors cm ON cm.sales_order_id=${sourceOwnerSql(true)}
   WHERE so.id=ANY($1::uuid[]) ORDER BY so.id,cm.color_name,cm.source_line_identity`,
        [ids],
      )
    ).rows,
  );
  const old = await oldLinks(c, ids);
  const legacy = await legacyUniform(c, heads);
  const result: Candidate[] = [];
  for (const head of heads) {
    const basis = bases.get(head.id);
    if (!basis) continue;
    const colors = identifyOrderColors(head.id, shades.get(head.id) ?? []);
    const stored = rows.get(head.id) ?? [];
    const single = legacy.get(head.id);
    const lines = single
      ? (colors.length ? colors : [null]).map((x) => ({
          ...single,
          colorId: x?.id ?? null,
          colorName: x?.colorName ?? null,
          quantity: x?.quantity ?? null,
        }))
      : stored;
    const problem =
      check(head, basis, lines, colors) ?? (stored.some((l) => !!l.source.fx !== l.linked) ? "成交价格关联缺失" : null);
    const scope = problem ? "" : scopeHash(basis.binding, head.adoptionId, lines);
    result.push({ head, basis, lines, links: old.get(head.id) ?? [], colors, problem, scope });
  }
  return result;
}
async function legacyUniform(c: PoolClient, heads: Head[]) {
  const legacy = heads.filter((x) => x.legacy),
    result = new Map<string, CommercialLine>();
  if (!legacy.length) return result;
  const rows = (
    await c.query(
      `SELECT v.*,confirmed_sale_price::text AS sale,confirmed_labor_price::text AS labor,s.product_snapshot,s.product_hash
   FROM sales_order_commercial_versions v JOIN sales_order_business_source_snapshots s ON s.commercial_version_id=v.id
   WHERE v.id=ANY($1::uuid[]) AND s.kind='quote'`,
      [legacy.map((x) => x.head)],
    )
  ).rows;
  for (const r of rows) {
    const product = r.product_snapshot;
    if (!product?.priceVersion || !r.source_confirmed_at || !r.sale || !r.labor) continue;
    const source = {
      quoteId: r.quote_id,
      revisionId: r.revision_id,
      priceVersionId: r.price_version_id,
      quoteVersion: r.source_quote_version,
      quoteType: r.quote_type,
      sourceKind: r.source_kind,
      sourceCctId: r.source_cct_id,
      sourceCctVersion: r.source_cct_version,
      sourceConfirmedAt: r.source_confirmed_at.toISOString(),
      fingerprint: r.source_fingerprint,
      salePrice: r.sale,
      saleCurrency: "CNY" as const,
      laborPrice: r.labor,
      laborCurrency: r.labor_currency,
    };
    result.set(r.sales_order_id, {
      colorId: null,
      colorName: null,
      quantity: null,
      priceVersionId: r.price_version_id,
      priceVersionName: String(product.priceVersion.name ?? "历史方案"),
      source,
      product,
      productHash: r.product_hash,
      baseSalePrice: r.sale,
      salePrice: r.sale,
      laborPrice: r.labor,
      laborCurrency: r.labor_currency,
    });
  }
  return result;
}
export function assignment(p: Price, date: DateBasis): FxAssignment {
  return {
    priceId: p.id,
    confirmed: p.confirmed,
    rate: p.rate,
    cost: p.snapshot.cost,
    deliveryDate: date.date.day!,
    evidenceHash: date.date.fingerprint,
  };
}
export type PlanOrder = {
  candidate: Candidate;
  proposal: OrderProposal;
  next: CommercialLine[];
  fingerprint: string;
  baselines: (Prior | null)[];
};
function sum(lines: FxColor[], field: "before" | "after") {
  return total(...lines.map((x) => extended(x[field], x.quantity)));
}
export function baselines(candidate: Candidate, book: Book) {
  const { basis, scope, links } = candidate;
  return candidate.lines.map((line) => {
    if (candidate.problem) return null;
    const manual =
      scope === basis.verified?.scope ? basis.verified.items.find((x) => x.colorId === line.colorId) : undefined;
    if (candidate.head.legacy && candidate.colors.length && !manual) return null;
    return priorEvidence(line, book.get(sourceKey(line.source)) ?? [], links, manual);
  });
}

function targetIdentity(c: Candidate, lines: (Price | null)[]) {
  return productHash([c.basis.binding, c.head.head, lines.map((p) => p?.id ?? null)]);
}
function blocked(c: Candidate) {
  const { basis: b } = c;
  if (c.problem) return c.problem;
  if (b.frozen) return "存在已确认或锁定的月份";
  if (b.lifecycle === "completed" || b.lifecycle === "cancelled") return "订单已完成或取消";
  if (b.locked) return "长期锁价";
  return b.date.warning ?? (b.date.pending ? "艾诺科交期待核实" : null);
}
export function propose(c: Candidate, book: Book, additions?: Map<string, Price>): PlanOrder {
  const { head, basis } = c,
    day = basis.date.day,
    priors = baselines(c, book);
  const needsBasis = !c.problem && priors.some((x) => !x);
  const oldTargets: (Price | null)[] = [],
    targets: (Price | null)[] = [],
    lines: FxColor[] = [];
  let reason = blocked(c) ?? (needsBasis ? "原确认或已含调价待核实" : null);
  let applies = false,
    negative = false;
  const next = c.lines.map((l, i) => {
    if (!l.source || l.salePrice === null) return l;
    const key = sourceKey(l.source),
      prior = priors[i],
      prices = book.get(key) ?? [];
    const original = eligiblePrice(prices, day);
    // Never invent the date range of a historical adjustment. Until a dated
    // successor applies, it remains the individual order's sole baseline.
    const current =
      prior?.priceId === null && (!original?.startsOn || (prior.from && original.startsOn < prior.from))
        ? null
        : original;
    oldTargets.push(current);
    const selected = additions?.get(key);
    const eligible =
      selected && day && selected.startsOn! <= day && (!prior?.from || prior.from <= selected.startsOn!)
        ? selected
        : null;
    const p = additions ? eligible : current;
    targets.push(p ?? current);
    const change = !!p && !!prior && p.id !== prior.priceId && !c.problem;
    applies ||= change;
    const sale = change ? nextDeal(l.salePrice, prior.confirmed, p.confirmed) : l.salePrice;
    negative ||= sale.startsWith("-");
    lines.push({
      colorId: l.colorId,
      colorName: l.colorName,
      quantity: l.quantity ?? basis.quantity ?? "",
      name: l.priceVersionName,
      priceVersionId: l.priceVersionId,
      priceId: prior?.priceId ?? null,
      before: l.salePrice,
      basis: prior?.confirmed ?? null,
      rate: l.source.laborCurrency === "CNY" ? null : prior?.rate ?? null,
      legacyEvent: prior?.event,
      target: p ? priceRow(p) : null,
      after: sale,
      difference: difference(sale, l.salePrice),
    });
    return change
      ? { ...l, salePrice: sale, baseSalePrice: p.confirmed, source: { ...l.source, fx: assignment(p, basis) } }
      : l;
  });
  const current = targetIdentity(c, oldTargets),
    target = targetIdentity(c, targets);
  const kept = basis.keep === target,
    skipped = basis.skipped === target;
  const diff = oldTargets.some((p, i) => p && priors[i] && p.id !== priors[i]!.priceId);
  const pending = !!(!reason && diff && !basis.locked && basis.keep !== current && basis.skipped !== current);
  if (!reason && negative) reason = "调整后成交价为负数";
  if (!reason && additions && pending) reason = "已有价格待复核，请单独处理";
  if (!reason && !applies)
    reason = additions
      ? c.lines.some((l) => additions.has(sourceKey(l.source)))
        ? "未到起始日或历史起点"
        : "其他修订或方案"
      : "当前采用价适用";
  if (!reason && kept) reason = "本次已保价";
  const calculable = !c.problem && lines.length > 0;
  const before = calculable ? sum(lines, "before") : "",
    after = calculable ? sum(lines, "after") : "";
  const proposal: OrderProposal = {
    id: head.id,
    number: basis.number,
    version: head.version,
    quoteId: head.quoteId,
    revisionId: head.revisionId,
    date: basis.date,
    locked: basis.locked,
    lines,
    reason,
    months: basis.months,
    pending,
    target,
    needsBasis,
    before,
    after,
    delta: calculable ? difference(after, before) : "",
    previousDay: c.lines.find((l) => l.source?.fx)?.source.fx?.deliveryDate ?? null,
    classification: c.problem ? "C" : needsBasis ? "B" : "A",
    kept,
    skipped,
    applicable: applies,
    frozen: basis.frozen,
  };
  return {
    candidate: c,
    proposal,
    next,
    baselines: priors,
    fingerprint: productHash([
      head,
      basis.date.fingerprint,
      basis.financeHash,
      basis.lastDecision,
      c.scope,
      priors,
      proposal.reason,
      proposal.target,
      proposal.delta,
      c.colors,
    ]),
  };
}
