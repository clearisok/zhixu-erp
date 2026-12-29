import { quoteCostReady } from "../../../features/quote-center/model/quote-presentation.js";
import type { PoolClient } from "pg";
import { canonicalDecimal, type ServerQuote } from "../model.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import { projectForBrowser } from "../../../features/quote-center/model/exact-decimal-view.js";
import { calculatePriceVersionMetrics } from "../../../features/quote-center/model/quote-calculations.js";
import { truncateFinalQuoteValue } from "../../../features/quote-center/model/final-quote-format.js";
import { suggestedReduction } from "../../../features/quote-center/model/fx.js";
import {
  difference,
  eligiblePrice,
  sourceKey,
  validDay,
  type CalendarRow,
  type FxInput,
  type FxSource,
  type PriceChoice,
} from "../../../features/quote-center/model/fx-ledger.js";
import type { PriceVersion } from "../../../features/quote-center/model/quote-view-model.js";
import { findTermsByQuoteProvenance } from "../../confirmed-commercial-terms/repository.js";
import { resolveConfirmationSource } from "../../confirmed-commercial-terms/confirmation-source.js";
import { conflict, invalid, sourceOf } from "./common.js";
import { freezePriceEstimate } from "../plan-estimates.js";

export type Revision = ServerQuote["revisions"][number];
export type Plan = Revision["priceVersions"][number];
export type Snapshot = {
  revision: Omit<Revision, "priceVersions">;
  plan: Plan;
  cost: string | null;
  confirmation: ReturnType<typeof resolveConfirmationSource>;
  delta?: string;
  suggested?: string;
};
export type Price = CalendarRow &
  FxSource & { originHash: string; snapshot: Snapshot; predecessor: string | null; evidence: string };
export type Book = Map<string, Price[]>;
export const ordinaryPriceId = (key: string) => "plan-" + productHash(key);
export function planQuote(plan: Plan, sellingPrice: number) {
  return (plan.pricingParameters.fxOffset === undefined ? truncateFinalQuoteValue(sellingPrice) : sellingPrice).toFixed(2);
}
export function priceRow(p: Price): CalendarRow {
  const { id, startsOn, confirmed, quoted, confirmedOn, eventId, seq } = p;
  return { id, startsOn, rate: displayRate(p), confirmed, quoted, confirmedOn, eventId, seq };
}
// A CNY-priced plan uses the domestic identity conversion internally. It is
// not a USD/CNY exchange rate, and must never appear as one on any document.
export function displayRate(p: Price) {
  return p.snapshot.plan?.pricingParameters?.laborCurrency === "CNY" ? "" : p.rate;
}
export function choice(book: Price[], day: string | null): PriceChoice | null {
  const p = eligiblePrice(book, day);
  if (!p) return null;
  const until =
    book
      .map((x) => x.startsOn)
      .filter((d): d is string => !!d && d > (p.startsOn ?? ""))
      .sort()[0] ?? null;
  return { id: p.id, confirmed: p.confirmed, startsOn: p.startsOn, until, rate: displayRate(p), seq: p.seq };
}
export async function calendars(c: PoolClient, quoteIds: string[], summaryRevisions?: string[], fullSnapshot = false): Promise<Book> {
  const result = new Map<string, Price[]>();
  if (!quoteIds.length) return result;
  const prices = await c.query<Price>(
    `SELECT id,quote_id AS "quoteId",revision_id AS "revisionId",price_version_id AS "priceVersionId",
   seq::float8,starts_on::text AS "startsOn",rate::text,confirmed::text,quoted::text,confirmed_on::text AS "confirmedOn",
   event_id::text AS "eventId",origin_hash AS "originHash",predecessor,
   ${summaryRevisions && !fullSnapshot ? "'' AS evidence,jsonb_build_object('plan',snapshot->'plan') AS snapshot" : "evidence,snapshot"}
   FROM quote_fx_prices WHERE quote_id=ANY($1::text[]) AND ($2::text[] IS NULL OR revision_id=ANY($2)) ORDER BY seq`,
    [quoteIds, summaryRevisions ?? null],
  );
  for (const p of prices.rows) {
    const key = sourceKey(p);
    if (!result.has(key)) result.set(key, []);
    result.get(key)!.push(p);
  }
  return result;
}
export function costIdentity(revision: Omit<Revision, "priceVersions">, p: Plan) {
  const { pricingParameters, fabrics, trims, labor, otherCosts, quantity } = p;
  const { brandId, quoteStyleNo, quoteType } = revision.baseInfo;
  return productHash({
    brandId,
    quoteStyleNo,
    quoteType,
    pricingParameters,
    fabrics,
    trims,
    labor,
    otherCosts,
    quantity,
  });
}
export async function original(
  c: PoolClient,
  quoteId: string,
  revision: Revision,
  p: Plan,
  known?: Awaited<ReturnType<typeof findTermsByQuoteProvenance>>,
  allowDomestic = false,
): Promise<Price | null> {
  const { priceVersions, ...header } = revision;
  void priceVersions;
  const source = { quoteId, revisionId: revision.revisionId, priceVersionId: p.id };
  const domestic = allowDomestic && p.pricingParameters.laborCurrency === "CNY";
  const rate = domestic ? "1" : p.pricingParameters.usdCnyRate;
  if (
    revision.baseInfo.quoteType !== "distribution" ||
    (!domestic && p.pricingParameters.laborCurrency !== "USD") ||
    p.labor.value === null ||
    !rate || Number(rate) <= 0
  )
    return null;
  const terms = known === undefined ? await findTermsByQuoteProvenance(c, source) : known;
  const confirmation = resolveConfirmationSource({
    terms: terms
      ? {
          id: terms.id,
          version: terms.version,
          labor: terms.confirmed_labor_price,
          sale: terms.customer_confirmed_price,
          currency: terms.labor_currency,
          confirmedAt: terms.updated_at.toISOString(),
        }
      : null,
    snapshot: p.confirmation
      ? {
          labor: p.confirmation.confirmedLaborPrice,
          sale: p.confirmation.confirmedGarmentPrice,
          currency: p.pricingParameters.laborCurrency,
          confirmedAt: p.confirmation.confirmedAt,
        }
      : null,
  });
  if (
    confirmation.currency !== p.pricingParameters.laborCurrency ||
    confirmation.sale === null ||
    confirmation.labor === null ||
    !confirmation.confirmedAt ||
    !Number.isFinite(Date.parse(confirmation.confirmedAt))
  )
    return null;
  const originHash = productHash([costIdentity(revision, p), confirmation]);
  const metrics = calculatePriceVersionMetrics(projectForBrowser(p) as PriceVersion);
  const confirmedOn = new Date(Date.parse(confirmation.confirmedAt) + 8 * 3600000).toISOString().slice(0, 10);
  const quoted = planQuote(p, metrics.garmentSellingPrice);
  return {
    ...source,
    originHash,
    id: "base-" + productHash([source, originHash]),
    predecessor: null,
    startsOn: null,
    seq: 0,
    eventId: null,
    rate,
    confirmed: confirmation.sale,
    quoted,
    confirmedOn,
    evidence: confirmation.cctId ?? confirmation.confirmedAt,
    snapshot: {
      revision: header,
      plan: p,
      cost: quoteCostReady(projectForBrowser(p) as PriceVersion) ? String(metrics.preMarkupTotal) : null,
      confirmation,
    },
  };
}
export function assertOrigin(book: Price[], base: Price | null) {
  if (book.length && book[0].originHash !== base?.originHash) conflict("原确认或成本依据已变化，须核实并重新选择修订");
}
export function adjusted(previous: Price, input: FxInput, rate: string, startsOn: string, eventId: string,
  scope: "plan" | "brand" = "brand"): Price {
  if (previous.startsOn && previous.startsOn > startsOn) conflict("已有更晚的价格档，不能插入旧调整");
  if (input.previousId !== previous.id || input.originHash !== previous.originHash)
    conflict("价格依据已变化，请重新选择");
  const sameRate = canonicalDecimal(rate) === canonicalDecimal(previous.rate);
  if (scope === "brand" && sameRate) conflict("汇率未变化");
  if (previous.snapshot.plan.pricingParameters.laborCurrency !== "USD" && (scope === "brand" || !sameRate))
    invalid("人民币工价只支持客户议价");
  if (
    !input.ack ||
    !validDay(input.confirmedOn) ||
    typeof input.evidence !== "string" ||
    !input.evidence.trim() ||
    input.evidence.length > 2000
  )
    invalid("请逐行核对客人确认价、确认日及凭据编号");
  if (
    typeof input.delta !== "string" ||
    !/^-?\d{1,9}(?:\.\d{1,2})?$/.test(input.delta) ||
    typeof input.confirmed !== "string" ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(input.confirmed)
  )
    invalid("请填写有效的调整差额及客人确认金额，最多两位小数");
  if (scope === "plan" && canonicalDecimal(input.delta) !== "0") invalid("方案调价不改原报出价");
  const quoted = scope === "plan" ? previous.quoted : difference(previous.quoted, input.delta);
  if (quoted.startsWith("-")) invalid("调整后的报价不能为负数");
  const plan = structuredClone(previous.snapshot.plan);
  const suggested = suggestedReduction(plan.labor.value!, previous.rate, rate);
  if (!sameRate) {
    plan.pricingParameters.usdCnyRate = rate;
    delete plan.pricingParameters.fxOffset;
  }
  const metrics = calculatePriceVersionMetrics(projectForBrowser(plan) as PriceVersion);
  if (!sameRate) plan.pricingParameters.fxOffset = difference(quoted, canonicalDecimal(String(metrics.garmentSellingPrice)));
  const confirmed = canonicalDecimal(input.confirmed);
  if (scope === "plan" && sameRate && confirmed === canonicalDecimal(previous.confirmed))
    invalid("请先修改汇率或确认价");
  if (plan.confirmation) {
    plan.confirmation.confirmedGarmentPrice = confirmed;
    plan.confirmation.quotedGarmentPrice = quoted;
    plan.confirmation.confirmedAt = input.confirmedOn;
  }
  return {
    ...sourceOf(previous),
    id: "fx-" + productHash([eventId, sourceKey(previous)]),
    eventId,
    seq: previous.seq + 1,
    originHash: previous.originHash,
    startsOn,
    rate,
    predecessor: previous.id,
    confirmed,
    quoted,
    confirmedOn: input.confirmedOn,
    evidence: input.evidence,
    snapshot: {
      ...previous.snapshot,
      plan,
      cost: quoteCostReady(projectForBrowser(plan) as PriceVersion) ? String(metrics.preMarkupTotal) : null,
      delta: input.delta,
      suggested,
    },
  };
}
export async function storePrice(c: PoolClient, actorId: string, batchId: string | null, p: Price) {
  const result = await c.query(
    `INSERT INTO quote_fx_prices(id,batch_id,event_id,quote_id,revision_id,price_version_id,predecessor,starts_on,rate,quoted,confirmed,confirmed_on,evidence,origin_hash,snapshot,actor_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING seq::float8`,
    [
      p.id,
      batchId,
      p.eventId,
      p.quoteId,
      p.revisionId,
      p.priceVersionId,
      p.predecessor,
      p.startsOn,
      p.rate,
      p.quoted,
      p.confirmed,
      p.confirmedOn,
      p.evidence,
      p.originHash,
      p.snapshot,
      actorId,
    ],
  );
  p.seq = result.rows[0].seq;
  if (p.eventId) await freezePriceEstimate(c, actorId, p);
}
export async function protectPublished(c: PoolClient, q: ServerQuote) {
  const rows = (
    await c.query(
      "SELECT revision_id,price_version_id,snapshot FROM quote_fx_prices WHERE quote_id=$1 AND batch_id IS NULL",
      [q.id],
    )
  ).rows;
  for (const row of rows) {
    const rev = q.revisions.find((r) => r.revisionId === row.revision_id);
    const pv = rev?.priceVersions.find((x) => x.id === row.price_version_id);
    if (!rev || !pv || costIdentity(rev, pv) !== costIdentity(row.snapshot.revision, row.snapshot.plan))
      conflict("已有汇率调价，变更用料、工价或费用请另建报价版本");
  }
}
