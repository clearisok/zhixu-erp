import type { PoolClient } from "pg";
import { projectForBrowser } from "../../../features/quote-center/model/exact-decimal-view.js";
import { difference, sourceKey } from "../../../features/quote-center/model/fx-ledger.js";
import { columnPermissions } from "../../../features/quote-center/model/quote-business-view.js";
import { applyMarkup } from "../../../features/quote-center/model/quote-calculations.js";
import { nullablePriceVersionMetrics, quoteCostReady } from "../../../features/quote-center/model/quote-presentation.js";
import { normalizeShortLabel } from "../../../features/quote-center/model/quote-short-label.js";
import type { QuotePriceGroup, QuotePriceRow, QuotePriceSummary } from "../../../features/quote-center/model/quote-price-summary.js";
import type { PriceVersion } from "../../../features/quote-center/model/quote-view-model.js";
import { requirePermission } from "../../auth/permissions.js";
import type { TrustedIdentity } from "../../auth/session.js";
import { readEstimates } from "../internal-summary.js";
import { canViewPlanEstimate, readPlanEstimates } from "../plan-estimates.js";
import { planEstimateMetrics, planInputs } from "../../../features/quote-center/model/plan-estimate.js";
import { pendingPlanKeys } from "./plan-adjustments.js";
import { orderHeads, readCandidates } from "./orders.js";
import { quoteOrders } from "./quote-orders.js";
import { loadBooks, type Entry } from "./books.js";
import { ordinaryPriceId, planQuote, type Price } from "./calendar.js";
import { canPublish, conflict, has, sourceOf } from "./common.js";

export function planEstimateAmounts(
  saved: Awaited<ReturnType<typeof readPlanEstimates>>,
  entry: Entry,
  priceId: string,
  rate: string | null,
) {
  const current = saved.get(sourceKey(entry));
  const inputs = current?.values ?? planInputs(entry.plan);
  return {
    estimateTotal: planEstimateMetrics(inputs, rate).total,
    costNeedsReview: !current?.manuallyReviewed,
    frozenEstimate: current?.frozen.get(priceId) ?? null,
  };
}

export async function currentTargets(c: PoolClient, quoteId: string, revisionId: string) {
  const targets = new Map<string, string | null>();
  const rows = (await c.query<{ price_version_id: string; target: string | null }>(
    `SELECT DISTINCT ON (price_version_id) price_version_id,target::text FROM quote_price_records
     WHERE kind='target' AND quote_id=$1 AND revision_id=$2 ORDER BY price_version_id,id DESC`,
    [quoteId, revisionId],
  )).rows;
  for (const row of rows) targets.set(row.price_version_id, row.target);
  return targets;
}

export const SUMMARY_ROW_LIMIT = 500;
type Batch = { id: string; shortReason: string | null; seq: number };

function visibility(actor: TrustedIdentity) {
  const cost = has(actor, "quote.cost.view"), sale = has(actor, "commercial.sale.view");
  return {
    cost,
    sale,
    labor: cost && has(actor, "commercial.labor.view"),
    estimate: has(actor, ...columnPermissions("estimateTotal")),
    amounts: has(actor, ...columnPermissions("garmentPrice"), ...columnPermissions("confirmedGarment")),
    history: has(actor, "quote.revision.view"),
    reasons: canPublish(actor) && has(actor, "quote.revision.view"),
  };
}

/** A frozen row can outlive the live plan. Never repair it with today's inputs. */
function projectRow(
  entry: Entry, price: Price | undefined, until: string | null,
  access: ReturnType<typeof visibility>, batch?: Batch,
): QuotePriceRow {
  const plan = price ? price.snapshot?.plan : entry.plan;
  const currency = plan?.pricingParameters?.laborCurrency ?? "USD";
  const startsOn = price?.startsOn ?? null;
  const row: QuotePriceRow = {
    id: price?.id ?? ordinaryPriceId(sourceKey(entry)),
    startsOn, until, replaced: !!startsOn && startsOn === until,
    currency,
    rate: currency === "USD" ? price?.rate ?? plan?.pricingParameters.usdCnyRate ?? null : null,
  };
  if (price?.eventId && access.reasons) {
    row.shortReason = normalizeShortLabel(batch?.shortReason) || null;
    if (batch) row.batchSeq = batch.seq;
  }
  if (access.amounts) {
    row.quoted = price?.quoted ?? null;
    row.confirmed = price ? price.confirmed : entry.confirmedComplete ? entry.confirmed : null;
  }
  if (!access.cost) return row;
  if (!plan?.pricingParameters || !plan.labor || !plan.fabrics || !plan.trims || !plan.otherCosts) {
    row.cost = null;
    row.missingSnapshot = true;
    return row;
  }
  // Never convert customer confirmation decimals through the browser calculator.
  const { pricingParameters, fabrics, trims, labor, otherCosts } = plan;
  const inputs = projectForBrowser({ pricingParameters, fabrics, trims, labor, otherCosts }) as PriceVersion;
  const metrics = nullablePriceVersionMetrics(inputs);
  row.fabric = metrics.fabricCost;
  row.trim = metrics.trimCost;
  row.other = metrics.otherCost;
  row.markup = inputs.pricingParameters.markupRate;
  row.cost = quoteCostReady(inputs) && metrics.preMarkupTotal !== null
    ? applyMarkup(metrics.preMarkupTotal, row.markup) : null;
  if (access.labor) {
    row.labor = labor.value;
    row.laborCny = currency === "USD" && !Number(row.rate) ? null : metrics.laborRmb;
  }
  if (access.amounts && !price && metrics.garmentSellingPrice !== null) {
    row.quoted = planQuote(plan, metrics.garmentSellingPrice);
  }
  return row;
}

export function projectPriceGroup(
  actor: TrustedIdentity, entry: Entry, calendar: Price[],
  targets: ReadonlyMap<string, string | null>, batches: ReadonlyMap<string, Batch>,
): QuotePriceGroup {
  const access = visibility(actor);
  const prices = access.sale ? [...calendar].sort((a, b) =>
    (a.startsOn ?? "").localeCompare(b.startsOn ?? "") || a.seq - b.seq) : [];
  const key = sourceKey(entry);
  const broken = prices.some((price, index) => {
    const previous = prices[index - 1];
    return sourceKey(price) !== key || price.originHash !== prices[0].originHash ||
      (previous ? price.predecessor !== previous.id || price.seq <= previous.seq || !price.startsOn
        : !!price.predecessor || !!price.startsOn);
  });
  const rows = prices.length
    ? prices.map((p, i) => projectRow(entry, p, prices[i + 1]?.startsOn ?? null, access, batches.get(p.id)))
    : [projectRow(entry, undefined, null, access)];
  const mismatch = (access.sale && entry.conflict) || broken || rows.some(r => r.missingSnapshot);
  if (!mismatch) {
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i], prev = rows[i - 1];
      row.previousRate = prev.rate;
      if (row.quoted != null && prev.quoted != null) row.quoteDelta = difference(row.quoted, prev.quoted);
      if (row.cost != null && prev.cost != null) {
        row.costDelta = Number(difference(row.cost.toFixed(2), prev.cost.toFixed(2)));
      }
    }
  }
  return {
    ...sourceOf(entry), current: entry.current,
    revision: entry.revision.revisionLabel,
    revisionShortName: normalizeShortLabel(entry.revision.shortName),
    name: entry.plan.name,
    shortName: normalizeShortLabel(entry.plan.shortName) || normalizeShortLabel(entry.plan.name) || "历史方案",
    quantity: entry.plan.quantity,
    ...(access.sale && entry.current ? { target: targets.get(entry.priceVersionId) ?? null } : {}),
    conflict: mismatch, rows: rows.reverse(),
  };
}

/** Disambiguate within visible revisions only. Numbering is local to the plan list. */
export function labelPriceGroups(groups: QuotePriceGroup[]) {
  const revisions = new Map<string, QuotePriceGroup[]>();
  for (const g of groups) {
    if (!revisions.has(g.revisionId)) revisions.set(g.revisionId, []);
    revisions.get(g.revisionId)!.push(g);
  }
  function frequencies(names: string[]) {
    const counts = new Map<string, number>();
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    return counts;
  }
  const labels = frequencies([...revisions.values()].map(([g]) => g.revisionShortName || g.revision));
  for (const list of revisions.values()) {
    const plans = frequencies(list.map(g => g.shortName));
    for (const [i, g] of list.entries()) {
      if (!g.revisionShortName && revisions.size > 1) g.revisionShortName = g.revision;
      else if (g.revisionShortName && labels.get(g.revisionShortName)! > 1) g.revisionShortName += " · " + g.revision;
      if (plans.get(g.shortName)! > 1) g.shortName += " · " + (i + 1);
    }
  }
  return (revisionId: string, priceVersionId: string) => {
    const list = revisions.get(revisionId);
    if (!list) return "";
    const revision = list[0].revisionShortName;
    const plan = list.length > 1 && list.find(g => g.priceVersionId === priceVersionId);
    return plan ? [revision, plan.shortName].filter(Boolean).join(" · ") : revision;
  };
}

/** Run in the ledger's repeatable read-only transaction. Bound the visible result
 * before reading cost lines. An oversized quote is never partially displayed. */
export async function priceSummary(c: PoolClient, actor: TrustedIdentity, quoteId: string, includeOrders = false): Promise<QuotePriceSummary> {
  requirePermission(actor.permissions, "quote.view");
  const access = visibility(actor);
  const root = (await c.query<{ version: number; revisionId: string }>(
    `SELECT q.version,q.default_revision_id AS "revisionId"
     FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id AND r.id=q.default_revision_id
     WHERE q.id=$1 AND q.metadata->>'deletedAt' IS NULL AND r.metadata#>>'{baseInfo,quoteType}'='distribution'`,
    [quoteId],
  )).rows[0];
  if (!root) conflict("找不到经销报价，请刷新列表");
  const result: QuotePriceSummary = { quoteId, version: root.version, groups: [], limited: false };
  if (!access.sale && !access.cost) return result;
  const visible = (await c.query<{ revision_id: string; id: string }>(
    `SELECT p.revision_id,p.id FROM quote_center_price_versions p
     JOIN quote_center_revisions r ON r.quote_id=p.quote_id AND r.id=p.revision_id
     LEFT JOIN quote_fx_prices f ON $4 AND f.quote_id=p.quote_id AND f.revision_id=p.revision_id AND f.price_version_id=p.id
     WHERE p.quote_id=$1 AND (p.revision_id=$2 OR $3) AND r.metadata#>>'{baseInfo,quoteType}'='distribution'
     LIMIT $5`, [quoteId, root.revisionId, access.history, access.sale, SUMMARY_ROW_LIMIT + 1],
  )).rows;
  result.limited = visible.length > SUMMARY_ROW_LIMIT;
  if (!result.limited) {
    const revisionIds = [...new Set(visible.map(p => p.revision_id))];
    const { book, entries } = await loadBooks(c, [quoteId], { revisionIds, published: access.sale, allowDomestic: true, fullSnapshot: includeOrders && access.sale && has(actor, "order.view") });
    if (!entries.size || visible.some(p => !entries.has(sourceKey({ quoteId, revisionId: p.revision_id, priceVersionId: p.id })))) {
      conflict("方案成本资料不完整，请打开报价核对");
    }
    const targets = access.sale ? await currentTargets(c, quoteId, root.revisionId) : new Map<string, string | null>();
    const batches = new Map<string, Batch>();
    if (access.reasons) {
      const rows = (await c.query<Batch>(
        `SELECT p.id,b.seq::float8,b.result->>'shortReason' AS "shortReason"
         FROM quote_fx_prices p JOIN quote_fx_batches b ON b.id=p.batch_id AND b.event_id=p.event_id
         WHERE p.quote_id=$1 AND p.revision_id=ANY($2::text[])`,
        [quoteId, revisionIds],
      )).rows;
      for (const row of rows) batches.set(row.id, row);
    }
    const estimates = canViewPlanEstimate(actor) ? await readPlanEstimates(c, actor, [quoteId]) : undefined;
    const rates = new Map<string,string>();
    if (estimates && !access.sale) {
      const result = await c.query(`SELECT DISTINCT ON (revision_id,price_version_id)
        quote_id AS "quoteId", revision_id AS "revisionId", price_version_id AS "priceVersionId", rate::text
        FROM quote_fx_prices WHERE quote_id=$1 AND revision_id=ANY($2::text[])
        ORDER BY revision_id,price_version_id,starts_on DESC NULLS LAST,seq DESC`, [quoteId,revisionIds]);
      for (const r of result.rows) rates.set(sourceKey(r), r.rate);
    }
    const pending = includeOrders && canPublish(actor) ? await pendingPlanKeys(c, actor, quoteId) : undefined;
    for (const [key, entry] of entries) {
      const group = projectPriceGroup(actor, entry, book.get(key) ?? [], targets, batches);
      if (estimates) {
        group.estimateVersion = estimates.get(key)?.estimateVersion ?? 0;
        for (const row of group.rows) {
          if (row.currency === "USD" && rates.has(key)) row.rate = rates.get(key);
          Object.assign(row, planEstimateAmounts(estimates, entry, row.id, row.rate ?? null));
        }
      }
      if (group.current && pending?.has(key)) group.pendingAdjustment = true;
      result.groups.push(group);
    }
    if (includeOrders && access.sale && has(actor, "order.view")) {
      const heads = (await orderHeads(c, { quotes: [quoteId] })).filter(h =>
        revisionIds.includes(h.revisionId) && h.adoptionId && h.head && h.lifecycle !== "cancelled" && h.lifecycle !== "completed");
      result.orders = await quoteOrders(c, quoteId, await readCandidates(c, heads), { book, entries });
    }
    result.groups.sort((a, b) => Number(b.current) - Number(a.current));
  }
  const sourceName = labelPriceGroups(result.groups);
  if (access.estimate) {
    const values = (await readEstimates(c, [{ id: quoteId, revisionId: root.revisionId }],
      ["estimateTotal", "estimateRevision"], sourceName)).get(quoteId)!;
    const source = values.estimateRevision!.value, total = values.estimateTotal!.value;
    result.estimate = source === null ? null : {
      total: typeof total === "number" ? total : null,
      source: source ? String(source) : null,
    };
  }
  return result;
}
