import type { Pool, PoolClient } from "pg";
import { shanghaiToday, validDay, difference, type FxDraft } from "../../../features/quote-center/model/fx-ledger.js";
import { conflict, ledgerEnabled, assertLedgerWrite, verifiedActor } from "./common.js";
import type { ServerQuote } from "../model.js";
import { HttpError } from "../../http/errors.js";
import { getBrand } from "../../quote-masters/repository.js";
import type { TrustedIdentity } from "../../auth/session.js";
import type { QuoteMutation } from "../repository.js";
import { requirePermission } from "../../auth/permissions.js";

type Brand = { id: string; defaults: { defaultUsdCnyRate: string | null }; fxEventActive?: boolean };
type Observed = { rate: string | null; active: boolean; seq: string; day: string };
type Client = Pick<Pool | PoolClient, "query">;
export async function brandPolicy(c: Client, brand: Brand | null, day = shanghaiToday()) {
  if (!brand) return null;
  if (!ledgerEnabled())
    return { rate: brand.defaults.defaultUsdCnyRate, active: !!brand.fxEventActive, seq: null, day };
  if (!validDay(day)) throw new HttpError(400, "invalid_quote_date", "报价日期无效");
  const row = (
    await c.query<Observed>(
      `SELECT rate::text,active,seq::text,effective_on::text AS day FROM quote_fx_brand_rates
  WHERE brand_id=$1 AND effective_on<=$2 ORDER BY effective_on DESC,seq DESC LIMIT 1`,
      [brand.id, day],
    )
  ).rows[0];
  if (row) return row;
  if (day < shanghaiToday())
    throw new HttpError(409, "fx_missing_policy", "该报价日缺少品牌汇率依据，请核实历史汇率并在备注说明。");
  return { rate: brand.defaults.defaultUsdCnyRate, active: !!brand.fxEventActive, seq: null, day };
}
export async function rememberDefault(
  c: PoolClient,
  q: ServerQuote,
  actorId: string,
  seq: string | undefined,
  reason: string | null,
) {
  if (!seq) return;
  assertLedgerWrite();
  const r = q.revisions[0],
    p = r.priceVersions[0];
  if (!p.pricingParameters.usdCnyRate || Number(p.pricingParameters.usdCnyRate) <= 0)
    throw new HttpError(409, "fx_default_changed", "请核实品牌汇率。");
  await c.query(
    `INSERT INTO quote_fx_defaults(quote_id,revision_id,price_version_id,policy_seq,quote_day,actual_rate,override_reason,actor_id,brand_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      q.id,
      r.revisionId,
      p.id,
      seq,
      r.baseInfo.quoteDate,
      p.pricingParameters.usdCnyRate,
      reason,
      actorId,
      r.baseInfo.brandId,
    ],
  );
}
// The quick-create entry saves a neutral draft before the operator chooses a brand.
// Audit the first explicit selection or a later change, never recalculate untouched drafts.
export async function recordSavedDefaults(c: PoolClient, a: TrustedIdentity, m: QuoteMutation) {
  if (!ledgerEnabled() || !m.before) return;
  const q = m.after.quote;
  const r = q.revisions.find((v) => v.revisionId === q.defaultRevisionId)!;
  const previous = m.before.quote.revisions.find((v) => v.revisionId === q.defaultRevisionId);
  const { brandId, quoteType, quoteDate, note } = r.baseInfo;
  if (!previous || !brandId || quoteType !== "distribution") return;
  const changedBrand = previous.baseInfo.brandId !== brandId;
  const changes = r.priceVersions.filter((p) => {
    const old = previous.priceVersions.find((x) => x.id === p.id);
    return changedBrand || (old && p.pricingParameters.usdCnyRate !== old.pricingParameters.usdCnyRate);
  });
  if (!changes.length) return;
  const brand = await getBrand(c, brandId, true);
  if (!brand || brand.status !== "active") {
    if (changedBrand) throw new HttpError(409, "fx_default_changed", "品牌已停用，请重新选择。");
    return;
  }
  const day = quoteDate;
  if (!validDay(day)) {
    if (brand.fxEventActive) throw new HttpError(409, "fx_default_changed", "请先填写报价日期，再核对品牌汇率。");
    return;
  }
  let policy;
  try {
    policy = await brandPolicy(c, brand, day);
  } catch (error) {
    if (!(error instanceof HttpError && error.code === "fx_missing_policy")) throw error;
    // A backdated entry needs a reviewed manual rate. Never infer it from today's policy.
    if (!changedBrand && !brand.fxEventActive) return;
  }
  if (policy && (!policy.active || !policy.seq)) return;
  assertLedgerWrite();
  const trusted = await verifiedActor(c, a);
  requirePermission(trusted.permissions, "quote.edit");
  for (const p of changes) {
    const actual = p.pricingParameters.usdCnyRate;
    if (!actual || Number(actual) <= 0) throw new HttpError(409, "fx_default_changed", "请核实此方案的有效汇率。");
    const override = !policy?.rate || difference(actual, policy.rate) !== "0";
    if (override) {
      if (!trusted.permissions.includes("quote.settings.edit"))
        throw new HttpError(403, "fx_default_changed", "覆盖品牌汇率需要报价设置编辑权限。");
      if (!note.trim() || note.trim() === previous.baseInfo.note.trim())
        throw new HttpError(
          409,
          "fx_default_changed",
          policy?.rate
            ? "该报价日品牌汇率为 " + policy.rate + "。请核对汇率，或在备注补充保留其他汇率的原因。"
            : "缺少该报价日的品牌汇率依据，请核实历史汇率并在备注补充依据。",
        );
    }
    await c.query(
      `INSERT INTO quote_fx_defaults(quote_id,revision_id,price_version_id,quote_version,brand_id,policy_seq,quote_day,actual_rate,override_reason,actor_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        q.id,
        r.revisionId,
        p.id,
        m.after.version,
        brandId,
        policy?.seq ?? null,
        day,
        actual,
        override ? note.trim() : null,
        a.internalUserId,
      ],
    );
  }
}

export async function manualPolicy(c: PoolClient, actorId: string, before: Brand | null, after: Brand) {
  if (!ledgerEnabled() || before?.defaults.defaultUsdCnyRate === after.defaults.defaultUsdCnyRate) return;
  assertLedgerWrite();
  const rate = after.defaults.defaultUsdCnyRate;
  const active = !!rate && !!after.fxEventActive;
  if (!active && after.fxEventActive)
    await c.query("UPDATE quote_master_brands SET fx_event_active=false WHERE id=$1", [after.id]);
  await c.query("INSERT INTO quote_fx_brand_rates(brand_id,rate,active,actor_id) VALUES ($1,$2,$3,$4)", [
    after.id,
    rate,
    active,
    actorId,
  ]);
}
export async function proposals(c: PoolClient, ids: string[], draft: FxDraft, lock: boolean) {
  const rows = (
    await c.query<{
      id: string;
      name: string;
      rate: string | null;
      version: number;
      previous: boolean;
      newer: boolean;
    }>(
      `SELECT b.id,b.name,b.default_usd_cny_rate::text AS rate,b.version,
 EXISTS(SELECT 1 FROM quote_fx_brand_rates h WHERE h.brand_id=b.id AND h.event_id=$2) AS previous,
 EXISTS(SELECT 1 FROM quote_fx_brand_rates h JOIN quote_fx_batches original ON original.id=$2
  LEFT JOIN quote_fx_batches earlier ON earlier.id=h.event_id
  WHERE h.brand_id=b.id AND ((h.event_id IS NULL AND h.created_at>=original.created_at) OR earlier.seq>original.seq)) AS newer
 FROM quote_master_brands b WHERE b.id=ANY($1::text[]) AND b.status='active' ORDER BY b.id ${lock ? "FOR UPDATE OF b" : ""}`,
      [ids, draft.appendTo ?? null],
    )
  ).rows;
  if (rows.length !== ids.length) conflict("品牌已停用或发生变化");
  return rows.map((b) => ({
    id: b.id,
    name: b.name,
    version: b.version,
    before: b.rate,
    after: b.previous || b.newer ? b.rate : draft.rate,
    enabled: !b.previous && !b.newer,
  }));
}
export async function publishBrands(
  c: PoolClient,
  actorId: string,
  items: Awaited<ReturnType<typeof proposals>>,
  draft: FxDraft,
) {
  for (const b of items) {
    if (!b.enabled) continue;
    const result = await c.query(
      `UPDATE quote_master_brands SET default_usd_cny_rate=$1,fx_event_active=true,version=version+1,updated_at=now()
   WHERE id=$2 AND version=$3 AND status='active'`,
      [draft.rate, b.id, b.version],
    );
    if (!result.rowCount) conflict("品牌默认值已更新，请重新预览");
    await c.query(
      `INSERT INTO quote_fx_brand_rates(brand_id,event_id,batch_id,rate,active,actor_id)
   VALUES ($1,$2,$3,$4,true,$5)`,
      [b.id, draft.appendTo ?? draft.id, draft.id, draft.rate, actorId],
    );
  }
}
