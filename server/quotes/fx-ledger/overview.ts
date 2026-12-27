import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { requirePermission } from "../../auth/permissions.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { calculatePriceVersionMetrics } from "../../../features/quote-center/model/quote-calculations.js";
import { projectForBrowser } from "../../../features/quote-center/model/exact-decimal-view.js";
import { truncateFinalQuoteValue } from "../../../features/quote-center/model/final-quote-format.js";
import type { PriceVersion } from "../../../features/quote-center/model/quote-view-model.js";
import type { CalendarRow, FxOverview, PriceSummary } from "../../../features/quote-center/model/fx-ledger.js";
import { projectQuoteResponse } from "../quote-response.js";
import { readQuoteAggregateInTransaction } from "../repository.js";
import { canAdjust, canPrice, has, revisionAccess, ledgerReadOnly, sourceOf, conflict } from "./common.js";
import { orderHeads, readCandidates } from "./orders.js";
import { canVerify, currentPlan } from "./reviews.js";
import { loadBooks } from "./books.js";
import { calendars, priceRow } from "./calendar.js";

export async function overview(c: PoolClient, a: TrustedIdentity, id: string): Promise<FxOverview> {
  requirePermission(a.permissions, "quote.view");
  const books = await loadBooks(c, [id]),
    prices: PriceSummary[] = [];
  const first = [...books.entries.values()].find((e) => e.current);
  if (!first) conflict("找不到报价版本");
  const cost = has(a, "quote.cost.view"),
    sale = has(a, "commercial.sale.view"),
    labor = has(a, "commercial.labor.view");
  const canSeeOrders = sale && has(a, "order.view");
  const batches = (
    await c.query(
      `SELECT DISTINCT b.id::text,b.seq::float8 FROM quote_fx_batches b JOIN quote_fx_prices p ON p.event_id=b.id WHERE p.quote_id=$1`,
      [id],
    )
  ).rows;
  const allowed = new Set<string>();
  for (const [key, e] of books.entries) {
    if (!e.current && !has(a, "quote.revision.view")) continue;
    allowed.add(e.revisionId);
    const all = books.book.get(key) ?? [];
    for (const p of all.length ? all : [null]) {
      const plan = p?.snapshot.plan ?? e.plan;
      const m = calculatePriceVersionMetrics(projectForBrowser(plan) as PriceVersion);
      const row: CalendarRow = p
        ? priceRow(p)
        : {
            id: "plan-" + productHash(key),
            seq: 0,
            eventId: null,
            startsOn: null,
            rate: plan.pricingParameters.usdCnyRate ?? "",
            confirmed: e.confirmed ?? "",
            quoted: (plan.pricingParameters.fxOffset === undefined
              ? truncateFinalQuoteValue(m.garmentSellingPrice)
              : m.garmentSellingPrice
            ).toFixed(2),
            confirmedOn: plan.confirmation?.confirmedAt?.slice(0, 10) ?? "",
          };
      const until = all.find((x) => x.seq > row.seq && x.startsOn)?.startsOn ?? null;
      if (!sale) {
        row.confirmed = "";
        row.quoted = "";
        row.confirmedOn = "";
      }
      if (!cost && !sale) row.rate = "";
      prices.push({
        ...sourceOf(e),
        revision: e.revision.revisionLabel,
        name: e.plan.name,
        current: e.current,
        price: row,
        until,
        labor: labor && cost ? plan.labor.value : null,
        currency: plan.pricingParameters.laborCurrency,
        fabric: cost ? m.fabricCost : null,
        trim: cost ? m.trimCost : null,
        other: cost ? m.otherCost : null,
        archived: e.deleted,
        eligible: !!p && !e.conflict,
        ...(canPrice(a) && has(a, "quote.confirm") ? { evidence: p?.evidence } : {}),
        batchSeq: batches.find((b) => b.id === row.eventId)?.seq,
        conflict: e.conflict ? "原确认或成本已变化，请重新核实" : undefined,
      });
    }
  }
  const heads = canSeeOrders ? (await orderHeads(c, { quotes: [id] })).filter((h) => allowed.has(h.revisionId)) : [];
  const orders = (await readCandidates(c, heads)).map((x) => currentPlan(x, books).proposal);
  return {
    prices,
    orders,
    canAdjust: canAdjust(a),
    canVerify: canVerify(a),
    canEdit: has(a, "quote.edit") && !first.deleted,
    readOnly: ledgerReadOnly(),
    quoteCode: first.code,
    style: first.revision.baseInfo.quoteStyleNo,
    brand: first.brand,
    version: first.version,
    canSeeOrders,
  };
}
export async function frozenSheet(c: PoolClient, a: TrustedIdentity, id: string, priceId: string) {
  requirePermission(a.permissions, "quote.view");
  const record = await readQuoteAggregateInTransaction(c, id),
    p = [...(await calendars(c, [id])).values()].flat().find((v) => v.id === priceId);
  if (!record || !p) conflict("找不到该报价价格快照");
  revisionAccess(a, record.quote.defaultRevisionId !== p.revisionId);
  const plan = structuredClone(p.snapshot.plan);
  const fact = p.snapshot.confirmation;
  plan.confirmation = {
    ...plan.confirmation,
    note: "",
    confirmedAt: p.confirmedOn,
    confirmedGarmentPrice: p.confirmed,
    quotedGarmentPrice: p.quoted,
    confirmedLaborPrice: fact.labor,
    quotedLaborPrice: plan.confirmation?.quotedLaborPrice ?? plan.labor.value!,
  };
  const revision = { ...p.snapshot.revision, priceVersions: [plan] };
  return projectQuoteResponse(a, {
    version: record.version,
    quote: {
      ...record.quote,
      revisions: [revision],
      activeEstimateCost: null,
      estimateCostHistory: [],
      defaultRevisionId: p.revisionId,
      currentRevisionId: p.revisionId,
    },
  });
}
