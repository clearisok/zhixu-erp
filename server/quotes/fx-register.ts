import type { Pool } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import type { FxBrand, FxCandidate, FxHistory, FxLine } from "../../features/quote-center/model/fx.js";
import { HttpError } from "../http/errors.js";

const eligible = `FROM quote_center_quotes q
 JOIN quote_center_revisions r ON r.quote_id=q.id AND r.id=q.default_revision_id
 JOIN quote_master_brands b ON b.id=r.metadata->'baseInfo'->>'brandId'
 WHERE b.status='active' AND q.metadata->>'deletedAt' IS NULL
 AND r.metadata->'baseInfo'->>'quoteType'='distribution'
 AND EXISTS(SELECT 1 FROM quote_center_cost_snapshots c
  WHERE c.quote_id=q.id AND c.revision_id=q.default_revision_id
    AND c.pricing_metadata->>'laborCurrency'='USD' AND c.labor_value IS NOT NULL AND c.usd_cny_rate>0)`;

export async function readFxRegister(pool: Pool, actor: TrustedIdentity, body: Record<string, unknown>) {
  const { action, offset = 0, brandIds, search = "" } = body;
  if (!Number.isSafeInteger(offset) || Number(offset) < 0) throw new HttpError(400, "invalid_page", "页码无效");
  if (action === "history") {
    const canReadOrders =
      actor.permissions.includes("order.view") && actor.permissions.includes("quote.order_price.adjust");
    const result = await pool.query<FxHistory & { lines: FxLine[] }>(
      `SELECT e.id::text,e.created_at AS date,u.display_name AS actor,e.new_rate::text AS rate,
   e.plan->'lines' AS lines,e.result->'changes' AS changes, CASE WHEN $1::boolean THEN e.result->'orders' END AS orders
   FROM quote_fx_events e JOIN app_users u ON u.id=e.actor_id
   ORDER BY e.created_at DESC,e.id DESC LIMIT 11 OFFSET $2`,
      [canReadOrders, offset],
    );
    // Older events stored the signed manual delta only in the submitted plan.
    const rows = result.rows.slice(0, 10).map(({ lines, ...event }) => ({
      ...event,
      changes: event.changes.map((v) => ({
        ...v,
        delta: v.delta ?? lines?.find((l) => l.id === v.id && l.plan === v.priceVersionId)?.delta,
      })),
    }));
    return { rows, more: result.rows.length > 10 };
  }
  if (action === "brands") {
    return (
      await pool.query<FxBrand>(
        `SELECT DISTINCT b.id,b.name,b.default_usd_cny_rate::text AS rate ${eligible} ORDER BY b.name,b.id`,
      )
    ).rows;
  }
  if (
    action !== "search" ||
    !Array.isArray(brandIds) ||
    !brandIds.length ||
    brandIds.some((v) => typeof v !== "string") ||
    typeof search !== "string" ||
    search.length > 200
  )
    throw new HttpError(400, "invalid_fx_search", "请先选择品牌并核对搜索条件");
  const result = await pool.query<FxCandidate>(
    `SELECT q.id,q.version,
  coalesce(nullif(r.metadata->'baseInfo'->>'quoteStyleNo',''),q.quote_code) AS style,
  r.metadata->'baseInfo'->>'styleName' AS name, b.id AS "brandId",b.name AS brand,
  r.metadata->>'revisionLabel' AS revision ${eligible}
  AND b.id=ANY($1::text[]) AND strpos(lower(concat_ws(' ',r.metadata->'baseInfo'->>'quoteStyleNo',
    r.metadata->'baseInfo'->>'styleName',q.quote_code)),lower($2::text))>0
  ORDER BY q.quote_code DESC,q.id LIMIT 11 OFFSET $3`,
    [brandIds, search.trim(), offset],
  );
  return { rows: result.rows.slice(0, 10), more: result.rows.length > 10 };
}
