import type { PoolClient } from "pg";
import { normalizeShortLabel } from "../../../features/quote-center/model/quote-short-label.js";
import {
  sourceKey,
  validDay,
  type FxDraft,
  type PriceOption,
  type FxSearch,
  type FxDesk,
  type EventRow,
  type FxBatch,
  type FxInput,
} from "../../../features/quote-center/model/fx-ledger.js";
import type { TrustedIdentity } from "../../auth/session.js";
import { canonicalDecimal } from "../model.js";
import { priceRow, type Price } from "./calendar.js";
import { loadBooks, type Books, type Entry } from "./books.js";
import {
  canAdjust,
  sourceOf,
  has,
  ledgerReadOnly,
  invalid,
  uuid,
  textField,
  conflict,
  exactKeys,
  revisionAccess,
} from "./common.js";

export function parseDraft(raw: unknown, strict: boolean): FxDraft {
  exactKeys(raw, ["id", "appendTo", "version", "shortReason", "reason", "rate", "startsOn", "lines"]);
  // Don't mutate the request used for the idempotency receipt.
  const d = { reason: "", ...raw } as FxDraft;
  d.id = uuid(d.id);
  if (d.appendTo !== undefined) d.appendTo = uuid(d.appendTo);
  if (
    !Number.isSafeInteger(d.version) ||
    d.version < 0 ||
    !Array.isArray(d.lines) ||
    d.lines.length > 300 ||
    typeof d.reason !== "string" ||
    d.reason.length > 1000 ||
    d.reason.includes("\0") ||
    (d.shortReason !== undefined &&
      (typeof d.shortReason !== "string" || d.shortReason.length > 1000 || d.shortReason.includes("\0"))) ||
    typeof d.rate !== "string" ||
    d.rate.length > 10 ||
    typeof d.startsOn !== "string" ||
    d.startsOn.length > 10
  )
    invalid("调整单格式错误");
  if (strict || d.rate) {
    if (!/^\d{1,3}(?:\.\d{1,6})?$/.test(d.rate) || Number(d.rate) <= 0) invalid("汇率须为正数，最多六位小数");
    d.rate = canonicalDecimal(d.rate);
  }
  if ((strict || d.startsOn) && !validDay(d.startsOn)) invalid("成衣交期起始日无效");
  // Keep unfinished input editable. Never infer a short reason from a legacy note.
  const shortReason = normalizeShortLabel(d.shortReason);
  if (strict && !shortReason) invalid("调价原因须为 1 至 5 个可见字符");
  if (shortReason) d.shortReason = shortReason;
  for (const l of d.lines) {
    exactKeys(l, [
      "quoteId",
      "revisionId",
      "priceVersionId",
      "version",
      "brandVersion",
      "originHash",
      "previousId",
      "delta",
      "confirmed",
      "confirmedOn",
      "evidence",
      "ack",
      "historicalEvent",
    ]);
    textField(l.quoteId);
    textField(l.revisionId);
    textField(l.priceVersionId);
    textField(l.originHash);
    textField(l.previousId);
    if (l.historicalEvent !== undefined) uuid(l.historicalEvent);
    if (
      !Number.isSafeInteger(l.version) ||
      !Number.isSafeInteger(l.brandVersion) ||
      typeof l.ack !== "boolean" ||
      [l.delta, l.confirmed, l.confirmedOn].some((x) => typeof x !== "string" || x.length > 30) ||
      typeof l.evidence !== "string" ||
      l.evidence.length > 256 ||
      /[\u0000-\u001f]|^(data:|javascript:)/i.test(l.evidence.trim())
    )
      invalid("请核对确认信息和凭据编号");
  }
  if (new Set(d.lines.map(sourceKey)).size !== d.lines.length) invalid("报价方案不能重复选择");
  if (new Set(d.lines.map((x) => x.quoteId)).size > 25) invalid("每次最多选择 25 张不同报价");
  if (strict && !d.lines.some((l) => l.ack)) invalid("请至少确认一个方案");
  return d;
}
export async function checkDraft(c: PoolClient, a: TrustedIdentity, d: FxDraft, planOnly = false) {
  const current = (
    await c.query<{ version: number; shortReason: string | null; scope: string | null; owned: boolean }>(
      `SELECT version, body->>'shortReason' AS "shortReason", body->>'scope' AS scope, actor_id=$2 AS owned
       FROM quote_fx_drafts WHERE id=$1 ORDER BY owned,version DESC LIMIT 1`,
      [d.id, a.internalUserId],
    )
  ).rows[0];
  // Published batch ids are global. Never consume a different user's draft,
  // even when reusing an id through a different command.
  if (current && !current.owned) conflict("草稿已变化，请重新打开");
  if (current && (current.scope === "plan") !== planOnly) conflict("调价草稿范围不符");
  if ((current?.version ?? 0) !== d.version) conflict("草稿已变化，请重新打开");
  const rows = (
    await c.query(
      "SELECT id::text,event_id::text,rate::text,starts_on::text,result->>'scope' AS scope FROM quote_fx_batches WHERE id=$1 OR id=$2",
      [d.id, d.appendTo ?? null],
    )
  ).rows;
  if (rows.some((x) => x.id === d.id)) conflict("该批次已生效");
  if (d.appendTo) {
    const root = rows.find((x) => x.id === d.appendTo && x.id === x.event_id);
    if (!root || root.scope === "plan" || canonicalDecimal(root.rate) !== d.rate || root.starts_on !== d.startsOn)
      conflict("追加批次须沿用原汇率及起始日");
  }
  return current;
}
export async function saveDraft(c: PoolClient, a: TrustedIdentity, d: FxDraft) {
  const current = await checkDraft(c, a, d);
  const body = { ...d, version: d.version + 1 };
  // Older editors omit the field. Only an explicit empty input clears it.
  if (body.shortReason === undefined && current?.shortReason != null) body.shortReason = current.shortReason;
  await c.query("INSERT INTO quote_fx_drafts(id,actor_id,version,body) VALUES($1,$2,$3,$4)", [
    d.id,
    a.internalUserId,
    body.version,
    body,
  ]);
  return { draftId: d.id, version: body.version };
}
type Historical = {
  event: string;
  rate: string;
  confirmed: string;
  quoted: string;
  quoteId: string;
  revisionId: string;
  priceVersionId: string;
};
export async function historicalQuotes(c: PoolClient, ids: string[]) {
  const rows = (
    await c.query<Historical>(
      `SELECT e.id::text AS event,e.new_rate::text AS rate,ch->>'adjusted' AS confirmed,ch->>'after' AS quoted,
   ch->>'id' AS "quoteId",s->>'revisionId' AS "revisionId",ch->>'priceVersionId' AS "priceVersionId"
   FROM quote_fx_events e CROSS JOIN LATERAL jsonb_array_elements(e.plan->'sourceRevisions') s
   CROSS JOIN LATERAL jsonb_array_elements(e.result->'changes') ch
   WHERE s->>'quoteId'=ANY($1::text[]) AND ch->>'id'=s->>'quoteId' AND ch->>'adjusted' IS NOT NULL
   AND EXISTS(SELECT 1 FROM operation_logs l WHERE l.metadata->>'eventId'=e.id::text AND l.quote_id=ch->>'id'
     AND l.before_data#>>'{values,revisionId}'=s->>'revisionId' AND l.entity_id IN (SELECT jsonb_array_elements_text(e.result->'revisions')))
    ORDER BY e.created_at,e.id`,
      [ids],
    )
  ).rows;
  const map = new Map<string, Historical[]>();
  for (const r of rows) {
    const key = sourceKey(r);
    map.set(key, [...(map.get(key) ?? []), r]);
  }
  return map;
}
export function option(
  entry: Entry,
  books: Books,
  history: Map<string, Historical[]>,
  d?: Pick<FxDraft, "startsOn" | "appendTo">,
): PriceOption | null {
  const key = sourceKey(entry),
    rows = books.book.get(key) ?? [],
    p = rows.at(-1);
  if (!p || !entry.active || entry.deleted || !entry.origin) return null;
  const old = p.eventId ? [] : (history.get(key) ?? []);
  const warn = entry.conflict
    ? "确认或成本已变化，请另建修订"
    : old.length > 1
      ? "历史前驱冲突，需核实"
      : d?.appendTo && rows.some((x) => x.eventId === d.appendTo)
        ? "该事件已选"
        : d?.startsOn && p.startsOn && d.startsOn < p.startsOn
          ? "已有更晚生效档"
          : undefined;
  return {
    ...sourceOf(entry),
    style: entry.revision.baseInfo.quoteStyleNo,
    quoteCode: entry.code,
    brand: entry.brand,
    brandId: entry.revision.baseInfo.brandId!,
    revision: entry.revision.revisionLabel,
    name: entry.plan.name,
    version: entry.version,
    brandVersion: entry.brandVersion,
    labor: entry.plan.labor.value!,
    previous: priceRow(p),
    originHash: p.originHash,
    conflict: warn,
    ...(old.length === 1 ? { history: old[0], original: priceRow(p) } : {}),
  };
}
export function predecessor(o: PriceOption, line: FxInput, p: Price) {
  if (line.version !== o.version || line.brandVersion !== o.brandVersion) conflict("报价或品牌版本已变化，请重新选择");
  if (o.conflict) conflict(o.conflict);
  if (line.historicalEvent) {
    if (line.historicalEvent !== o.history?.event) conflict("旧事件无法证明该报价的前驱");
    const { rate, quoted, confirmed } = o.history;
    return { ...p, rate, quoted, confirmed };
  }
  return p;
}
export async function search(c: PoolClient, a: TrustedIdentity, b: Record<string, unknown>): Promise<FxSearch> {
  const { brandIds = [], term = "", offset = 0, quoteIds, startsOn, appendTo } = b;
  if (
    !Array.isArray(brandIds) ||
    brandIds.length > 1000 ||
    brandIds.some((x) => typeof x !== "string") ||
    typeof term !== "string" ||
    term.length > 150 ||
    !Number.isSafeInteger(offset) ||
    Number(offset) < 0 ||
    (quoteIds !== undefined &&
      (!Array.isArray(quoteIds) || quoteIds.length > 25 || quoteIds.some((x) => typeof x !== "string")))
  )
    invalid("查询条件无效");
  const result = (
    await c.query(
      `SELECT q.id,count(*) OVER()::int AS n FROM quote_center_quotes q WHERE q.metadata->>'deletedAt' IS NULL
 AND ($1::text[] IS NULL OR q.id=ANY($1)) AND EXISTS(
 SELECT 1 FROM quote_center_revisions r JOIN quote_master_brands b ON b.id=r.metadata#>>'{baseInfo,brandId}' AND b.status='active'
 JOIN quote_center_cost_snapshots s ON s.quote_id=q.id AND s.revision_id=r.id AND s.labor_value IS NOT NULL AND s.usd_cny_rate>0
   AND s.pricing_metadata->>'laborCurrency'='USD' AND r.metadata#>>'{baseInfo,quoteType}'='distribution'
 WHERE r.quote_id=q.id AND ($2 OR r.id=q.default_revision_id) AND (cardinality($3::text[])=0 OR b.id=ANY($3))
 AND strpos(lower(concat_ws(' ',b.name,q.quote_code,r.metadata#>>'{baseInfo,quoteStyleNo}',r.metadata#>>'{baseInfo,styleName}')),lower($4))>0)
 ORDER BY q.quote_code DESC,q.id LIMIT $5 OFFSET $6`,
      [quoteIds ?? null, has(a, "quote.revision.view"), brandIds, term.trim(), quoteIds ? 25 : 10, offset],
    )
  ).rows;
  const ids = result.map((r) => r.id),
    books = await loadBooks(c, ids),
    legacy = await historicalQuotes(c, ids);
  const items: PriceOption[] = [],
    unavailable: FxSearch["unavailable"] = [];
  for (const e of books.entries.values()) {
    if (!e.current && !has(a, "quote.revision.view")) continue;
    const o = option(e, books, legacy, {
      startsOn: typeof startsOn === "string" ? startsOn : "",
      appendTo: appendTo ? uuid(appendTo) : undefined,
    });
    const { quoteStyleNo: style, styleName, brandId, quoteType } = e.revision.baseInfo;
    if (
      !e.active ||
      e.deleted ||
      quoteType !== "distribution" ||
      e.plan.pricingParameters.laborCurrency !== "USD" ||
      (brandIds.length && !brandIds.includes(brandId)) ||
      ![e.brand, style, e.code, styleName].join(" ").toLowerCase().includes(term.trim().toLowerCase())
    )
      continue;
    if (o) items.push(o);
    else
      unavailable.push({
        ...sourceOf(e),
        brand: e.brand,
        style,
        quoteCode: e.code,
        revision: e.revision.revisionLabel,
        name: e.plan.name,
        reason:
          e.plan.labor.value === null
            ? "缺工价"
            : !(Number(e.plan.pricingParameters.usdCnyRate) > 0)
              ? "缺有效汇率"
              : e.confirmed === null
                ? "待客人确认价"
                : "确认依据不完整",
      });
  }
  return { items, unavailable, total: result[0]?.n ?? 0 };
}
export async function desk(c: PoolClient, a: TrustedIdentity): Promise<FxDesk> {
  const drafts = (
    await c.query<{ body: FxDraft }>(
      `SELECT DISTINCT ON(d.id) d.body FROM quote_fx_drafts d
  WHERE d.actor_id=$1 AND d.body->>'scope' IS DISTINCT FROM 'plan'
    AND NOT EXISTS(SELECT 1 FROM quote_fx_batches b WHERE b.id=d.id) ORDER BY d.id,d.version DESC`,
      [a.internalUserId],
    )
  ).rows.map((x) => x.body);
  const brands = (await c.query("SELECT id,name FROM quote_master_brands WHERE status='active' ORDER BY name,id")).rows;
  const rows = (
    await c.query<EventRow>(`SELECT b.event_id::text AS "eventId",b.seq::float8,b.created_at::text AS at,u.display_name AS actor,
 b.rate::text,b.starts_on::text AS "startsOn",b.reason,count(*)::int AS count,count(DISTINCT l.id)::int AS batches,
 array_agg(DISTINCT ch->>'style') AS styles,array_agg(DISTINCT ch->>'brand') AS brands
 FROM quote_fx_batches b JOIN app_users u ON u.id=b.actor_id JOIN quote_fx_batches l ON l.event_id=b.id
 CROSS JOIN LATERAL jsonb_array_elements(l.result->'changes') ch
 WHERE b.id=b.event_id AND b.result->>'scope' IS DISTINCT FROM 'plan' GROUP BY b.id,u.display_name ORDER BY b.seq DESC`)
  ).rows;
  return { events: rows, brands, drafts, readOnly: ledgerReadOnly() };
}
export async function batches(c: PoolClient, a: TrustedIdentity, id: string) {
  const data = (
    await c.query(
      `SELECT b.id::text,b.event_id::text AS "eventId",b.seq::float8,
   CASE WHEN b.result#>>'{changes,0,after,rate}'='' THEN '' ELSE b.rate::text END AS rate,b.starts_on::text AS "startsOn",
   b.reason,b.created_at AS at,u.display_name AS actor,b.result FROM quote_fx_batches b JOIN app_users u ON u.id=b.actor_id
   WHERE b.event_id=$1 ORDER BY b.seq`,
      [id],
    )
  ).rows;
  const all: FxBatch[] = data.map(({ result, ...r }) => ({
    ...r,
    ...result,
    at: r.at.toISOString(),
    orders: canAdjust(a) ? result.orders : [],
    selected: canAdjust(a) ? result.selected : [],
  }));
  const ids = [...new Set(all.flatMap((b) => b.changes.map((x) => x.quoteId)))];
  if (!has(a, "quote.revision.view") && ids.length) revisionAccess(a, true);
  return all;
}
