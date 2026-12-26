import type { Pool, PoolClient } from "pg";
import { shanghaiToday, type FxDraft } from "../../../features/quote-center/model/fx-ledger.js";
import { conflict, ledgerEnabled, assertLedgerWrite } from "./common.js";
import type { ServerQuote } from "../model.js";

type Brand = { id: string; defaults: { defaultUsdCnyRate: string | null }; fxEventActive?: boolean };
type Observed = { rate: string | null; active: boolean; seq: string; day: string };
type Client = Pick<Pool | PoolClient, "query">;
export async function brandPolicy(c: Client, brand: Brand | null, day = shanghaiToday()) {
  if (!brand) return null;
  if (!ledgerEnabled())
    return { rate: brand.defaults.defaultUsdCnyRate, active: !!brand.fxEventActive, seq: null, day };
  const row = (
    await c.query<Observed>(
      `SELECT rate::text,active,seq::text,effective_on::text AS day FROM quote_fx_brand_rates
  WHERE brand_id=$1 AND effective_on<=$2 ORDER BY effective_on DESC,seq DESC LIMIT 1`,
      [brand.id, day],
    )
  ).rows[0];
  if (row) return row;
  if (day < shanghaiToday()) conflict("该报价日缺少品牌汇率依据，请人工核实");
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
  const r = q.revisions[0],
    p = r.priceVersions[0];
  await c.query(
    `INSERT INTO quote_fx_defaults(quote_id,revision_id,price_version_id,policy_seq,quote_day,actual_rate,override_reason,actor_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [q.id, r.revisionId, p.id, seq, r.baseInfo.quoteDate, p.pricingParameters.usdCnyRate, reason, actorId],
  );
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
