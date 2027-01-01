import type { BoardTask } from "../../features/quote-center/model/board-tasks.js";
import { boardTaskPage, readListSources } from "./board-tasks.js";
import { estimateRange } from "./plan-amounts.js";
import {ledgerEnabled} from "./fx-ledger/common.js";
import {readEstimates} from "./internal-summary.js";
import type { Pool } from "pg";
import { projectForBrowser } from "../../features/quote-center/model/exact-decimal-view.js";
import { nullablePriceVersionMetrics, quoteCostReady } from "../../features/quote-center/model/quote-presentation.js";
import { allowedBusinessColumns, businessValues, type CostSlice, type BusinessColumn, type BusinessSource } from "../../features/quote-center/model/quote-business-view.js";
import { authorizeBusinessColumns, parseBusinessColumns } from "./business-source.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { UnsafeServerQuoteDecimalError } from "../../features/quote-center/model/exact-decimal-view.js";
export type QuoteSummaryQuery = { limit: number; offset: number; search?: string; type?: string; status?: string; columns?: BusinessColumn[]; archived?: boolean; board?: boolean; task?: BoardTask | "all" };
/** Keep the order and gaps of the default revision's plans, including mixed
 * currencies. The list projection is already permission-filtered by the caller. */
export function boardAmounts(source: BusinessSource, fields: BusinessColumn[]) {
  const processing = source.baseInfo.quoteType === "processing";
  const sale = processing ? "labor" : "garmentPrice";
  const approved = processing ? "confirmedLabor" : "confirmedGarment";
  const keys = fields.filter(k => k === sale || k === approved);
  if (!keys.length) return {};
  const planAmounts = source.versions.map(v => {
    const values = businessValues(source, keys, v);
    const verified = v.confirmation?.linkage === "unknown" || v.confirmation?.confirmed;
    return {
      ...(values[sale] && { price: values[sale].display }),
      ...(values[approved] && { confirmed: verified ? values[approved].display : "—" }),
    };
  });
  return { planAmounts };
}
/** Display-only sequence for the Next list. Do not change underlying numeric
 * cells, export columns, order economics or the ordinary register. */
export function nextListValues(source: BusinessSource, fields: BusinessColumn[]) {
  const values = businessValues(source, fields);
  if (source.versions.length < 2) return values;
  for (const key of ["confirmedGarment", "confirmedLabor"] as const) {
    const cell = values[key];
    if (!cell || cell.display === "关联未核实") continue;
    // A linked plan may have only one CCT field set. Keep that field (including zero)
    // and let the existing business projection decide visibility and currency.
    const slots = source.versions.map(version => businessValues(source, [key], version)[key]?.display ?? "—");
    cell.display = slots.every(slot => slot === "—") ? "—" : slots.join(" / ");
  }
  return values;
}

function unitCosts(source: BusinessSource) {
  if (source.baseInfo.quoteType === "processing") return null;
  return source.versions.map(v => {
    if (!v.cost) return null;
    const cost = projectForBrowser(v.cost) as CostSlice;
    if (!quoteCostReady(cost)) return null;
    const value = nullablePriceVersionMetrics(cost).preMarkupTotal;
    return value !== null && Number.isFinite(value) ? value : null;
  });
}

export async function listQuoteSummaries(pool: Pool, query: QuoteSummaryQuery, actor?: TrustedIdentity) {
  if (query.columns) {
    parseBusinessColumns(query.columns);
    if (!actor) throw new HttpError(401, "authentication_required", "Authentication is required");
    authorizeBusinessColumns(actor, query.columns);
  }
  const personal = query.archived !== undefined;
  if (personal && !actor) throw new HttpError(401, "authentication_required", "Authentication is required");
  if (query.task && (!query.board || query.archived !== false))
    throw new HttpError(400, "invalid_quote_list_query", "Invalid board task");
  // Workbench fields must not depend on columns the user hid in the detail table.
  if (personal && query.board && actor) {
    const fields = allowedBusinessColumns(actor.permissions).filter(k =>
      ["styleImage", "fabricCost", "trimCost", "labor", "confirmedLabor", "garmentPrice", "confirmedGarment", "quantity"].includes(k));
    query = { ...query, columns: [...new Set([...(query.columns ?? []), ...fields])] };
  }
  const client = await pool.connect();
  const search = `%${(query.search ?? "").replace(/[\\%_]/gu, "\\$&")}%`;
  const from = `FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id AND r.id=q.default_revision_id
    ${personal ? `LEFT JOIN LATERAL (
      SELECT revision, archived FROM wo_quote_archive_events
      WHERE user_id=$4 AND quote_id=q.id ORDER BY revision DESC LIMIT 1
    ) filing ON true` : ""}`;
  const where = `WHERE q.metadata->>'deletedAt' IS NULL
    AND ($1='%%' OR concat_ws(' ',q.quote_code,r.metadata->'baseInfo'->>'quoteStyleNo',r.metadata->'baseInfo'->>'styleName',r.metadata->'baseInfo'->>'brandName',r.metadata->'baseInfo'->>'salespersonName') ILIKE $1)
    AND ($2::text IS NULL OR r.metadata->'baseInfo'->>'quoteType'=$2)
    AND ($3::text IS NULL OR q.metadata->>'aggregateStatus'=$3)
    ${personal ? "AND coalesce(filing.archived, false) = $5" : ""}`;
  const params = [search, query.type ?? null, query.status ?? null, ...(personal ? [actor!.internalUserId, query.archived] : [])];
  const imageSelected = query.columns?.includes("styleImage") === true;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const tasks = query.task
      ? await boardTaskPage(client, actor!, query.columns!, from + " " + where, params, query.task, query.offset, query.limit)
      : undefined;
    const total = tasks?.total ?? (await client.query<{ n: number }>(`SELECT count(*)::int AS n ${from} ${where}`, params)).rows[0].n;
    const selection = tasks
      ? `AND q.id=ANY($${params.length + 1}::text[]) ORDER BY q.quote_code DESC,q.id ASC`
      : `ORDER BY q.quote_code DESC,q.id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    const rows = await client.query(`SELECT q.id,q.quote_code,q.default_revision_id,q.version,${personal ? "coalesce(filing.revision, 0) AS filing_revision," : ""}q.metadata->>'aggregateStatus' AS status,
      r.metadata->>'revisionLabel' AS revision_label,r.metadata->'baseInfo' AS base_info,
      ${imageSelected ? `(SELECT jsonb_build_object('attachmentId',a.id::text,'mimeType',a.mime_type,'byteSize',a.byte_size,'sha256',a.sha256)
        FROM quote_revision_attachments ra JOIN quote_attachments a ON a.quote_id=ra.quote_id AND a.id=ra.attachment_id
        WHERE ra.quote_id=q.id AND ra.revision_id=r.id AND ra.is_style_image=true AND ra.kind='image'
          AND a.id::text=r.metadata->>'styleImageAttachmentId' AND a.kind='image' AND a.lifecycle='available'
          AND a.mime_type IN ('image/png','image/jpeg','image/webp')) AS style_image,` : ""}
      (SELECT count(*)::int FROM quote_center_price_versions p WHERE p.quote_id=q.id AND p.revision_id=r.id) AS price_versions
      ${from} ${where} ${selection}`, tasks ? [...params, [...tasks.page.keys()]] : [...params, query.limit, query.offset]);
    const projections = tasks ? [...tasks.page.values()] :
      query.columns ? await readListSources(client, rows.rows, query.columns, actor!) : [];
    const sources = projections.map(p => p.source);
    const canEstimate=actor?.permissions.includes("estimate.view")&&actor.permissions.includes("quote.cost.view");
    const estimates=!ledgerEnabled()&&canEstimate&&query.columns?await readEstimates(client,sources.filter(s=>s.baseInfo.quoteType!=="processing"),["estimateTotal","estimateRevision"]):new Map();
    const targets=actor?.permissions.includes("commercial.sale.view")&&query.columns?(await client.query(`SELECT DISTINCT ON (t.quote_id,t.price_version_id) t.quote_id,t.price_version_id,t.target::text
      FROM quote_price_records t JOIN quote_center_quotes q ON q.id=t.quote_id AND q.default_revision_id=t.revision_id
      WHERE t.kind='target' AND t.quote_id=ANY($1::text[]) ORDER BY t.quote_id,t.price_version_id,t.id DESC`,[sources.map(s=>s.id)])).rows:null;
    const priceCounts = new Map<string, number>();
    if(ledgerEnabled()&&actor?.permissions.includes("commercial.sale.view")&&rows.rowCount){
      const counts=await client.query(`SELECT p.quote_id,count(*)::int AS n FROM quote_fx_prices p
        JOIN quote_center_quotes q ON q.id=p.quote_id WHERE p.quote_id=ANY($1::text[]) AND p.event_id IS NOT NULL
        AND ($2 OR p.revision_id=q.default_revision_id) GROUP BY p.quote_id`,
        [rows.rows.map(r=>r.id),actor.permissions.includes("quote.revision.view")]);
      for(const r of counts.rows)priceCounts.set(r.quote_id,r.n);
    }
    const planTotals = new Map<string, {estimate:number|null; estimateDisplay:string; estimateSource:string}>();
    for (const { source, amounts } of projections) {
      if (!amounts) continue;
      const range = estimateRange(amounts.map(x => x.total));
      planTotals.set(source.id, { estimate: typeof range.value === "number" ? range.value : null,
        estimateDisplay: range.display, estimateSource: source.revisionLabel + " · 各方案内估" });
    }
    const quotes = rows.rows.map((row) => ({ id: row.id as string, quoteCode: row.quote_code as string, defaultRevisionId: row.default_revision_id as string, version: row.version as number,
      ...(priceCounts.has(row.id)?{fxCount:priceCounts.get(row.id)}:{}),
      ...(personal ? { filingRevision: row.filing_revision as number } : {}),
      ...(personal && query.board && actor?.permissions.includes("quote.cost.view")
        ? {
            unitCosts: unitCosts(sources.find(s => s.id === row.id)!),
            ...boardAmounts(sources.find(s => s.id === row.id)!, query.columns!),
          } : {}),
      ...planTotals.get(row.id),
      ...(tasks?.page.get(row.id)?.nextTask && {
        nextTask: tasks.page.get(row.id)!.nextTask, nextAction: tasks.page.get(row.id)!.nextAction,
      }),
      ...(estimates.has(row.id)?{estimate:estimates.get(row.id)?.estimateTotal?.value??null,estimateSource:estimates.get(row.id)?.estimateRevision?.display}:{}),
      ...(targets?{plans:sources.find(s=>s.id===row.id)!.versions.map(p=>({id:p.id,name:p.name,target:targets.find(t=>t.quote_id===row.id&&t.price_version_id===p.id)?.target??null}))}:{}),
      ...(query.columns?.includes("quantity") ? { schemeQuantities: sources.find(s=>s.id===row.id)?.versions.map(p=>p.quantity) } : {}),
      ...(imageSelected ? { styleImage: row.style_image ? { ...row.style_image, byteSize: Number(row.style_image.byteSize) } : null } : {}),
      ...(query.columns ? { business: (personal ? nextListValues : businessValues)(sources.find(s => s.id === row.id)!, query.columns) } : {}),
      ...(sources.find(s => s.id === row.id)?.versions.some(v => v.confirmation) ? { confirmationSources: sources.find(s => s.id === row.id)!.versions.map(v => ({ priceVersionId: v.id, linkage: v.confirmation!.linkage, termsVersion: v.confirmation!.termsVersion })) } : {}),
      summary: { status: row.status as string, revisionLabel: row.revision_label as string, quoteStyleNo: String(row.base_info.quoteStyleNo), styleName: String(row.base_info.styleName), brandName: String(row.base_info.brandName), salespersonName: String(row.base_info.salespersonName), quoteType: String(row.base_info.quoteType), quoteDate: row.base_info.quoteDate as string | null, priceVersionCount: row.price_versions as number } }));
    await client.query("COMMIT");
    return { quotes, ...(query.task && { taskCounts: tasks?.counts ?? { all: total } }), page: { limit: query.limit, offset: query.offset, count: quotes.length, total } };
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof UnsafeServerQuoteDecimalError) throw new HttpError(409, "unsafe_quote_business_decimal", "Selected business value cannot be represented safely");
    throw error;
  } finally { client.release(); }
}
