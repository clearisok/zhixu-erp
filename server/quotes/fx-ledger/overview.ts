import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { requirePermission } from "../../auth/permissions.js";
import { nullablePriceVersionMetrics } from "../../../features/quote-center/model/quote-presentation.js";
import { projectForBrowser } from "../../../features/quote-center/model/exact-decimal-view.js";
import type { PriceVersion } from "../../../features/quote-center/model/quote-view-model.js";
import type { CalendarRow, FxOverview, PriceSummary } from "../../../features/quote-center/model/fx-ledger.js";
import { canViewPlanEstimate, readPlanEstimates } from "../plan-estimates.js";
import { currentTargets, labelPriceGroups, planEstimateAmounts } from "./price-summary.js";
import { canPublish } from "./common.js";
import { normalizeShortLabel } from "../../../features/quote-center/model/quote-short-label.js";
import type { QuotePriceGroup } from "../../../features/quote-center/model/quote-price-summary.js";
import { projectQuoteResponse } from "../quote-response.js";
import { quoteDeletionBlocked } from "../delete-guard.js";
import { shanghaiDate } from "../numbering.js";
import { readQuoteAggregateInTransaction } from "../repository.js";
import { canAdjust, canPrice, has, revisionAccess, ledgerReadOnly, sourceOf, conflict } from "./common.js";
import { orderHeads, readCandidates } from "./orders.js";
import { canVerify } from "./reviews.js";
import { quoteOrders } from "./quote-orders.js";
import { loadBooks } from "./books.js";
import { calendars, ordinaryPriceId, planQuote, priceRow } from "./calendar.js";

export async function overview(c: PoolClient, a: TrustedIdentity, id: string): Promise<FxOverview> {
  requirePermission(a.permissions, "quote.view");
  const books = await loadBooks(c, [id], {published:true, allowDomestic:true, fullSnapshot:true}),
    prices: PriceSummary[] = [];
  const first = [...books.entries.values()].find((e) => e.current);
  if (!first) conflict("找不到报价版本");
  const cost = has(a, "quote.cost.view"),
    sale = has(a, "commercial.sale.view"),
    labor = has(a, "commercial.labor.view");
  const showPrices = sale && (cost || first.revision.baseInfo.quoteType !== "distribution");
  // Keep a legacy order with an incomplete source in the same review state
  // as the workbench. A published price history has its own exact sources.
  const unknownSource = showPrices && first.revision.baseInfo.quoteType === "distribution" &&
    (await c.query(`SELECT 1 FROM sales_orders WHERE source_quote_id=$1
       AND (source_revision_id IS NULL OR source_price_version_id IS NULL) LIMIT 1`, [id])).rows.length > 0;
  const canSeeOrders = sale && has(a, "order.view");
  const estimates = canViewPlanEstimate(a) ? await readPlanEstimates(c, a, [id]) : undefined;
  const targets = sale ? await currentTargets(c, id, first.revisionId) : undefined;
  const labels = new Map<string, QuotePriceGroup>();
  for (const [key, e] of books.entries) {
    if (e.current || has(a, "quote.revision.view")) labels.set(key, {
      ...sourceOf(e), current: e.current, revision: e.revision.revisionLabel, name: e.plan.name,
      shortName: normalizeShortLabel(e.plan.shortName) || normalizeShortLabel(e.plan.name) || "历史方案",
      revisionShortName: normalizeShortLabel(e.revision.shortName), quantity: e.plan.quantity, conflict: e.conflict, rows: [],
    });
  }
  labelPriceGroups([...labels.values()]);
  const batches = (
    await c.query(
      `SELECT p.id,b.seq::float8,b.result->>'shortReason' AS reason FROM quote_fx_batches b
       JOIN quote_fx_prices p ON p.batch_id=b.id AND p.event_id=b.event_id WHERE p.quote_id=$1`,
      [id],
    )
  ).rows;
  const canReadBasis = canPrice(a) && has(a, "quote.confirm");
  const confirmations = new Map<string, {evidence:string|null; confirmedOn:string}>();
  if (canReadBasis) {
    const confirmed = await c.query(`SELECT DISTINCT ON (f.price_id)
          f.price_id,f.evidence,r.business_date::text AS "confirmedOn"
        FROM quote_plan_estimate_confirmations f JOIN quote_price_records r ON r.id=f.record_id
        WHERE f.quote_id=$1 AND r.quote_id=f.quote_id AND r.revision_id=f.revision_id AND r.price_version_id=f.price_version_id
        ORDER BY f.price_id,f.seq DESC`,[id]);
    for (const record of confirmed.rows) confirmations.set(record.price_id,record);
  }
  const revisionDates = new Map<string, string | null>();
  for (const [key, e] of books.entries) {
    if (!e.current && !has(a, "quote.revision.view")) continue;
    if (!revisionDates.has(e.revisionId)) {
      const created = new Date(e.revision.createdAt || "");
      revisionDates.set(e.revisionId, Number.isFinite(created.getTime()) ? shanghaiDate(created).isoDate : null);
    }
    const all = books.book.get(key) ?? [];
    for (const p of all.length ? all : [null]) {
      const plan = p?.snapshot.plan ?? e.plan;
      const m = nullablePriceVersionMetrics(projectForBrowser(plan) as PriceVersion);
      const row: CalendarRow = p
        ? priceRow(p)
        : {
            id: ordinaryPriceId(key),
            seq: 0,
            eventId: null,
            startsOn: null,
            rate: plan.pricingParameters.usdCnyRate ?? "",
            confirmed: e.revision.baseInfo.quoteType === "distribution" && !e.confirmedComplete ? "" : e.confirmed ?? "",
            quoted: m.garmentSellingPrice === null ? "" : planQuote(plan, m.garmentSellingPrice),
            confirmedOn: plan.confirmation?.confirmedAt?.slice(0, 10) ?? "",
          };
      const confirmation = confirmations.get(row.id);
      if (confirmation) row.confirmedOn = confirmation.confirmedOn;
      const until = all.find((x) => x.seq > row.seq && x.startsOn)?.startsOn ?? null;
      const confirmedStatus = !!row.confirmed;
      if (!showPrices) {
        row.confirmed = "";
        row.quoted = "";
        row.confirmedOn = "";
      }
      if ((!cost && !sale) || plan.pricingParameters.laborCurrency === "CNY") row.rate = "";
      const batch = batches.find(b => b.id === row.id);
      const label = labels.get(key)!;
      prices.push({
        ...sourceOf(e),
        ...(sale && !showPrices ? { confirmedStatus } : {}),
        ...(e.current && targets ? { target: targets.get(e.priceVersionId) ?? null } : {}),
        shortName: label.shortName, revisionShortName: label.revisionShortName, quantity: label.quantity,
        ...(estimates && e.current && !p && canReadBasis ? { estimateVersion: estimates.get(key)?.estimateVersion ?? 0 } : {}),
        ...(estimates ? planEstimateAmounts(estimates, e, row.id, row.rate || null) : {}),
        ...(batch && canPublish(a) && has(a, "quote.revision.view") ? { shortReason: normalizeShortLabel(batch.reason) || null } : {}),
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
        ...(canReadBasis ? { evidence: confirmation?.evidence ?? p?.evidence } : {}),
        batchSeq: batch?.seq,
        conflict: e.conflict ? "原确认或成本已变化，请重新核实"
          : unknownSource && e.current && all.length <= 1 ? "关联订单的报价版本或价格方案待核对" : undefined,
      });
    }
  }
  const heads = canSeeOrders ? (await orderHeads(c, { quotes: [id] })).filter((h) => revisionDates.has(h.revisionId)) : [];
  const orders = await quoteOrders(c, id, await readCandidates(c, heads), books);
  const image = (await c.query(
    `SELECT a.id::text AS "attachmentId",a.mime_type AS "mimeType",a.byte_size::float8 AS "byteSize",a.sha256
       FROM quote_revision_attachments ra JOIN quote_attachments a ON a.quote_id=ra.quote_id AND a.id=ra.attachment_id
       JOIN quote_center_revisions r ON r.quote_id=ra.quote_id AND r.id=ra.revision_id
      WHERE r.quote_id=$1 AND r.id=$2 AND ra.is_style_image AND ra.kind='image'
        AND a.id::text=r.metadata->>'styleImageAttachmentId' AND a.kind='image' AND a.lifecycle='available'
        AND a.mime_type IN ('image/png','image/jpeg','image/webp')`, [id, first.revisionId])).rows[0];
  const readOnly = ledgerReadOnly();
  return {
    prices,
    quoteType: first.revision.baseInfo.quoteType,
    revisionDates: Object.fromEntries(revisionDates),
    styleName: first.revision.baseInfo.styleName,
    styleImage: image ?? null,
    orders,
    activeOrderIds: heads.filter(h =>
      h.adoptionId && h.head && h.lifecycle !== "cancelled" && h.lifecycle !== "completed"
    ).map(h => h.id),
    canAdjust: canAdjust(a),
    canVerify: canVerify(a),
    canEdit: has(a, "quote.edit") && !first.deleted,
    readOnly,
    ...(has(a, "quote.delete") && !readOnly ? { deleteBlocked: first.deleted || await quoteDeletionBlocked(c, id) } : {}),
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
