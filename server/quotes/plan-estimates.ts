import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { sourceKey, type FxSource } from "../../features/quote-center/model/fx-ledger.js";
import {
  planInputs,
  planEstimateMetrics,
  type PlanEstimateInputs,
  type PlanEstimateDetail,
  type PlanEstimateRevision,
} from "../../features/quote-center/model/plan-estimate.js";
import { projectForBrowser } from "../../features/quote-center/model/exact-decimal-view.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { appendOperationLog } from "../operation-logs/repository.js";
import { canonicalDecimal, type ServerQuote } from "./model.js";
import { editable, editValues } from "./estimate-workflows.js";
import { readCostSnapshots } from "./repository.js";
import { confirmedPlans, pricingLocked } from "./pricing-lock.js";
import {
  command,
  conflict,
  exactKeys,
  has,
  invalid,
  ledgerEnabled,
  ledgerReadOnly,
  revisionAccess,
  textField,
} from "./fx-ledger/common.js";
import { original, ordinaryPriceId, type Plan, type Price, type Revision } from "./fx-ledger/calendar.js";

type StoredEstimate = FxSource & {
  estimateVersion: number;
  values: PlanEstimateInputs;
  source: PlanEstimateInputs;
  manuallyReviewed: boolean;
  frozen: Map<string, number | null>;
};
type Body = Record<string, unknown>;
const args = (s: FxSource) => [s.quoteId, s.revisionId, s.priceVersionId];
const identity = 'quote_id AS "quoteId",revision_id AS "revisionId",price_version_id AS "priceVersionId"';
const owner = "quote_id=$1 AND revision_id=$2 AND price_version_id=$3";

export const canViewPlanEstimate = (actor: TrustedIdentity) =>
  has(actor, "quote.view", "quote.cost.view", "estimate.view", "commercial.labor.view");
const canChange = (actor: TrustedIdentity) =>
  canViewPlanEstimate(actor) && has(actor, "quote.edit", "estimate.edit") && !ledgerReadOnly();

export { latest as latestPlanEstimates };
async function latest(c: PoolClient, ids: string[], ref?: FxSource, history = true) {
  const estimates = new Map<string, StoredEstimate>();
  if (!ids.length) return estimates;
  const rows = await c.query<StoredEstimate>(
    `SELECT DISTINCT ON (quote_id,revision_id,price_version_id) ${identity},
        version AS "estimateVersion",source_values AS source,estimate_values AS values,actor_id IS NOT NULL AS "manuallyReviewed"
     FROM quote_plan_estimates e
     WHERE ${ref ? owner : "quote_id=ANY($1::text[])"}
       ${history ? "" : "AND revision_id=(SELECT default_revision_id FROM quote_center_quotes WHERE id=e.quote_id)"}
     ORDER BY quote_id,revision_id,price_version_id,version DESC`,
    ref ? args(ref) : [ids],
  );
  for (const row of rows.rows) estimates.set(sourceKey(row), { ...row, frozen: new Map() });
  return estimates;
}

/** Two bounded round trips; historical inputs never leave the detail endpoint. */
export async function readPlanEstimates(c: PoolClient, actor: TrustedIdentity, quoteIds: string[]) {
  if (!canViewPlanEstimate(actor) || !quoteIds.length) return new Map<string, StoredEstimate>();
  const history = has(actor, "quote.revision.view");
  const current = await latest(c, quoteIds, undefined, history);
  if (!has(actor, "commercial.sale.view")) return current;
  const snapshots = await c.query<FxSource & { priceId: string; total: string | null }>(
    `SELECT DISTINCT ON(quote_id,revision_id,price_version_id,price_id)
      ${identity},price_id AS "priceId",total::text
     FROM quote_plan_estimate_confirmations f
     WHERE quote_id=ANY($1::text[])
       ${history ? "" : "AND revision_id=(SELECT default_revision_id FROM quote_center_quotes WHERE id=f.quote_id)"}
     ORDER BY quote_id,revision_id,price_version_id,price_id,seq DESC`,
    [quoteIds],
  );
  for (const row of snapshots.rows) {
    const key = sourceKey(row),
      estimate = current.get(key);
    if (!estimate) continue;
    const total = row.total == null ? null : Number(row.total);
    estimate.frozen.set(row.priceId, total);
  }
  return current;
}

async function append(
  c: PoolClient,
  ref: FxSource,
  version: number,
  estimateVersion: number,
  source: PlanEstimateInputs,
  values: PlanEstimateInputs,
  actorId: string | null,
  rate = values.pricingParameters.usdCnyRate,
) {
  await c.query(
    `INSERT INTO quote_plan_estimates(quote_id,revision_id,price_version_id,version,
       quote_version,source_values,estimate_values,actor_id,review_rate) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      ...args(ref),
      estimateVersion,
      version,
      source,
      values,
      actorId,
      values.pricingParameters.laborCurrency === "USD" && Number(rate) > 0 ? rate : null,
    ],
  );
}

/** Seed only the new/changed plan. Review overrides survive quote edits;
 * the two complete sources remain available for explicit reconciliation.
 * In particular an existing quote-wide estimate is never spread to plans. */
export async function trackPlanEstimates(c: PoolClient, quote: ServerQuote, version: number, before?: ServerQuote) {
  if (!ledgerEnabled() || ledgerReadOnly() || quote.deletedAt) return;
  const revision = quote.revisions.find((r) => r.revisionId === quote.defaultRevisionId);
  if (!revision || revision.baseInfo.quoteType !== "distribution") return;
  const previous = before?.revisions.find((r) => r.revisionId === revision.revisionId);
  const byId = new Map(previous?.priceVersions.map((p) => [p.id, p]));
  const changed = revision.priceVersions.filter((p) => {
    const old = byId.get(p.id);
    return !old || !isDeepStrictEqual(planInputs(old), planInputs(p));
  });
  if (!changed.length) return;
  const existing = await latest(c, [quote.id]);
  for (const plan of changed) {
    const ref = { quoteId: quote.id, revisionId: revision.revisionId, priceVersionId: plan.id };
    const active = existing.get(sourceKey(ref));
    if (active && !byId.has(plan.id)) conflict("已归档的方案标识不能复用，请重新创建方案");
    // A reviewed internal cost stays independent even if the first review
    // matched the draft exactly. Explicit re-import remains available.
    if (active && (active.manuallyReviewed || !isDeepStrictEqual(active.values, active.source))) continue;
    const source = planInputs(plan);
    if (!active && plan.labor.value === null && !plan.fabrics.length && !plan.trims.length && !plan.otherCosts.length)
      continue;
    if (!isDeepStrictEqual(source, active?.source)) {
      await append(c, ref, version, (active?.estimateVersion ?? 0) + 1, source, source, null);
    }
  }
}

type Basis = FxSource & { version: number; current: boolean; revision: Revision; plan: Plan };
async function readBasis(c: PoolClient, ref: FxSource, lock: boolean, sale = true): Promise<Basis | null> {
  const row = (
    await c.query(
      `SELECT q.version,q.default_revision_id=$2 AS current,r.metadata AS revision,
       p.metadata AS plan,p.quantity::text,s.id
     FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id
       JOIN quote_center_price_versions p ON p.quote_id=q.id AND p.revision_id=r.id
       JOIN quote_center_cost_snapshots s ON s.quote_id=q.id AND s.revision_id=r.id AND s.price_version_id=p.id
     WHERE q.id=$1 AND r.id=$2 AND p.id=$3 AND q.metadata->>'deletedAt' IS NULL
       AND r.metadata#>>'{baseInfo,quoteType}'='distribution' ${lock ? "FOR UPDATE OF q" : ""}`,
      args(ref),
    )
  ).rows[0];
  if (!row) return null;
  const costs = (await readCostSnapshots(c, [row.id], sale)).get(row.id);
  if (!costs) conflict("方案成本资料不完整");
  const plan: Plan = {
    ...row.plan,
    id: ref.priceVersionId,
    quantity: row.quantity === null ? null : canonicalDecimal(row.quantity),
    ...costs,
  };
  const revision = { ...row.revision, revisionId: ref.revisionId, priceVersions: [plan] };
  return { ...ref, version: row.version, current: row.current, plan, revision };
}

async function freeze(
  c: PoolClient,
  actorId: string,
  basis: Basis,
  priceId: string,
  rate: string | null,
  expected?: number,
  recordId?: string,
  evidence?: string,
) {
  const active = (await latest(c, [basis.quoteId], basis)).get(sourceKey(basis));
  if (expected !== undefined && expected !== (active?.estimateVersion ?? 0))
    conflict("该方案估算已复核，请刷新价格后再确认");
  const values = active?.values ?? planInputs(basis.plan);
  if (!active) await append(c, basis, basis.version, 1, values, values, null);
  // The ledger stores a conversion identity for domestic prices. Never
  // use that value to price a retained USD estimate after a currency change.
  const effective =
    basis.plan.pricingParameters.laborCurrency === "USD" &&
    values.pricingParameters.laborCurrency === "USD" &&
    Number(rate) > 0
      ? rate
      : null;
  const { total } = planEstimateMetrics(values, effective);
  await c.query(
    `INSERT INTO quote_plan_estimate_confirmations
      (quote_id,revision_id,price_version_id,price_id,estimate_version,rate,total,actor_id,record_id,evidence)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [...args(basis), priceId, active?.estimateVersion ?? 1, effective, total, actorId, recordId, evidence],
  );
}

/** Both confirmation writers call this inside their existing transaction.
 * Lack of historical evidence does not justify creating a past snapshot. */
export async function freezeConfirmationEstimate(
  c: PoolClient,
  actorId: string,
  ref: FxSource,
  expected?: number,
  recordId?: string,
  evidence?: string,
) {
  if (!ledgerEnabled() || ledgerReadOnly()) return;
  const basis = await readBasis(c, ref, true);
  if (!basis) return;
  const price = await original(c, ref.quoteId, basis.revision, basis.plan, undefined, true);
  await freeze(
    c,
    actorId,
    basis,
    price?.id ?? ordinaryPriceId(sourceKey(ref)),
    basis.plan.pricingParameters.usdCnyRate,
    expected,
    recordId,
    evidence,
  );
}

export async function freezePriceEstimate(c: PoolClient, actorId: string, price: Price) {
  // A first ledger publication may materialize a legacy original. Its original
  // estimate was never recorded and must not be fabricated retroactively.
  if (!price.eventId) return;
  const basis = await readBasis(c, price, true);
  if (!basis) conflict("未找到调价对应的报价方案");
  await freeze(c, actorId, basis, price.id, price.rate);
}

/** Only validated cost fields are editable. Never accept client-authored ids,
 * ownership, source metadata, new line structure, currency or sales offsets. */
function editInputs(base: PlanEstimateInputs, input: unknown): PlanEstimateInputs {
  exactKeys(input, ["fabrics", "trims", "otherCosts", "labor", "pricingParameters"]);
  const result = structuredClone(base);
  for (const section of ["fabrics", "trims", "otherCosts"] as const) {
    const rows = input[section];
    if (!Array.isArray(rows) || rows.length !== base[section].length) invalid("成本明细已变化，请重新读取");
    for (const [i, line] of base[section].entries()) {
      const fields = section === "otherCosts" ? ["name", "amount"] : editable[section];
      Object.assign(result[section][i], editValues(line, rows[i], fields));
    }
  }
  Object.assign(result.labor, editValues(base.labor, input.labor as object, editable.labor));
  Object.assign(
    result.pricingParameters,
    editValues(base.pricingParameters, input.pricingParameters as object, ["markupRate"]),
  );
  try {
    projectForBrowser(result);
  } catch {
    invalid("估算数值精度超限，请检查明细");
  }
  return result;
}

async function readPrice(c: PoolClient, basis: Basis, sale: boolean, priceId?: string) {
  if (!sale) {
    // A cost reader may inspect the labor conversion, never the sales id,
    // confirmation record, or history of published price changes.
    const id = ordinaryPriceId(sourceKey(basis));
    if (priceId !== undefined && priceId !== id) conflict("请重新读取方案成本");
    const rate =
      basis.plan.pricingParameters.laborCurrency === "USD"
        ? ((
            await c.query<{ rate: string }>(
              `SELECT rate::text FROM quote_fx_prices WHERE ${owner}
        ORDER BY starts_on DESC NULLS LAST,seq DESC LIMIT 1`,
              args(basis),
            )
          ).rows[0]?.rate ?? basis.plan.pricingParameters.usdCnyRate)
        : null;
    return { priceId: id, rate };
  }
  const row = (
    await c.query<{ id: string; rate: string }>(
      `SELECT id,rate::text FROM quote_fx_prices WHERE ${owner}
       AND ($4::text IS NULL OR id=$4) ORDER BY starts_on DESC NULLS LAST,seq DESC LIMIT 1`,
      [...args(basis), priceId ?? null],
    )
  ).rows[0];
  const price = row ?? (await original(c, basis.quoteId, basis.revision, basis.plan, undefined, true));
  const id = price?.id ?? ordinaryPriceId(sourceKey(basis));
  if (priceId !== undefined && id !== priceId) conflict("价格依据已变化，请重新核对");
  return {
    priceId: id,
    rate:
      basis.plan.pricingParameters.laborCurrency === "USD" ? (price?.rate ?? basis.plan.pricingParameters.usdCnyRate) : null,
  };
}

async function detail(c: PoolClient, a: TrustedIdentity, basis: Basis, priceId?: string): Promise<PlanEstimateDetail> {
  const { quoteId, revisionId, priceVersionId, version } = basis;
  const source = planInputs(basis.plan);
  const stored = (await latest(c, [quoteId], basis)).get(sourceKey(basis));
  const sale = has(a, "commercial.sale.view");
  const price = await readPrice(c, basis, sale, priceId);
  const historyAccess = has(a, "quote.revision.view");
  const history =
    historyAccess && stored
      ? (
          await c.query<PlanEstimateRevision>(
            `SELECT version AS "estimateVersion",created_at AS "createdAt",jsonb_set(estimate_values,'{pricingParameters,usdCnyRate}',coalesce(to_jsonb(review_rate::text),'null'::jsonb)) AS values
     FROM quote_plan_estimates WHERE ${owner} AND version<$4 ORDER BY version DESC LIMIT 50`,
            [...args(basis), stored.estimateVersion],
          )
        ).rows
      : [];
  const result: PlanEstimateDetail = {
    quoteId,
    revisionId,
    priceVersionId,
    version,
    ...price,
    source,
    values: stored?.values ?? source,
    estimateVersion: stored?.estimateVersion ?? 0,
    canExport: has(a, "quote.export"),
    manuallyReviewed: stored?.manuallyReviewed ?? false,
    sourceChanged: !!stored && !isDeepStrictEqual(stored.source, source),
    history,
    canEdit: canChange(a) && basis.current && !basis.revision.readOnly &&
      !(await confirmedPlans(c, quoteId, revisionId)).size &&
      (!priceId || (await readPrice(c, basis, sale)).priceId === priceId),
  };
  if (sale) {
    const snapshot = (
      await c.query<{ values: PlanEstimateInputs; rate: string | null; version: number }>(
        `SELECT e.estimate_values AS values,f.rate::text,e.version
       FROM quote_plan_estimate_confirmations f JOIN quote_plan_estimates e
         ON (f.quote_id,f.revision_id,f.price_version_id,f.estimate_version)=(e.quote_id,e.revision_id,e.price_version_id,e.version)
       WHERE f.quote_id=$1 AND f.revision_id=$2 AND f.price_version_id=$3
         AND price_id=$4 ORDER BY seq DESC LIMIT 1`,
        [...args(basis), price.priceId],
      )
    ).rows[0];
    if (snapshot) snapshot.values.pricingParameters.usdCnyRate = snapshot.rate;
    if (snapshot) result.confirmationVersion = snapshot.version;
    result.atConfirmation = snapshot?.values ?? null;
  }
  return result;
}

export async function planEstimateAction(c: PoolClient, a: TrustedIdentity, b: Body) {
  const save = b.action === "v5.savePlanEstimate";
  const keys = ["action", "quoteId", "revisionId", "priceVersionId", "priceId"];
  exactKeys(b, save ? [...keys, "requestId", "expectedVersion", "estimateVersion", "values", "useSource"] : keys);
  for (const p of ["quote.view", "quote.cost.view", "commercial.labor.view", "estimate.view"] as const)
    requirePermission(a.permissions, p);
  if (save) {
    requirePermission(a.permissions, "quote.edit");
    requirePermission(a.permissions, "estimate.edit");
  }
  const ref = {
    quoteId: textField(b.quoteId),
    revisionId: textField(b.revisionId),
    priceVersionId: textField(b.priceVersionId),
  };
  const priceId = b.priceId === undefined ? undefined : textField(b.priceId);
  const sale = has(a, "commercial.sale.view");
  const basis = await readBasis(c, ref, save, sale);
  if (!basis) conflict("报价方案不存在或已删除");
  revisionAccess(a, !basis.current);
  if (!save) return detail(c, a, basis, priceId);
  return command(c, a, b, async () => {
    if (!basis.current || basis.revision.readOnly) conflict("历史报价版本不可修改");
    if ((await confirmedPlans(c, ref.quoteId, ref.revisionId)).size) pricingLocked();
    if (
      !Number.isSafeInteger(b.expectedVersion) ||
      !Number.isSafeInteger(b.estimateVersion) ||
      (b.useSource !== undefined && typeof b.useSource !== "boolean")
    )
      invalid("请核对估算版本");
    const stored = (await latest(c, [basis.quoteId], basis)).get(sourceKey(ref));
    const price = await readPrice(c, basis, sale);
    if (
      b.expectedVersion !== basis.version ||
      b.estimateVersion !== (stored?.estimateVersion ?? 0) ||
      (priceId && price.priceId !== priceId)
    )
      conflict("报价或方案成本已变化，请重新核对");
    const source = planInputs(basis.plan);
    const base = b.useSource || !stored ? source : stored.values;
    if (base.pricingParameters.laborCurrency !== source.pricingParameters.laborCurrency)
      conflict("工价币种已变化，请重新带入报价并复核");
    const values = editInputs(base, b.values);
    const estimateVersion = (stored?.estimateVersion ?? 0) + 1;
    await append(c, ref, basis.version, estimateVersion, source, values, a.internalUserId, price.rate);
    await appendOperationLog(c, a, {
      module: "报价中心",
      action: "生成估算成本",
      entityType: "Quote",
      entityId: ref.quoteId,
      quoteId: ref.quoteId,
      context: { revisionId: ref.revisionId, priceVersionId: ref.priceVersionId },
      beforeData: { values: { estimateVersion: estimateVersion - 1 } },
      afterData: { values: { estimateVersion } },
      metadata: {
        ...ref,
        workflowAction: "estimate.plan.review",
        quoteVersion: basis.version,
        useSource: b.useSource === true,
      },
    });
    return { estimateVersion };
  });
}
