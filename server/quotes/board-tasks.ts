import type { PoolClient } from "pg";
import { boardTasks, type BoardTask, type BoardTaskCounts } from "../../features/quote-center/model/board-tasks.js";
import { projectForBrowser, UnsafeServerQuoteDecimalError } from "../../features/quote-center/model/exact-decimal-view.js";
import { sourceKey } from "../../features/quote-center/model/fx-ledger.js";
import type { BusinessColumn, BusinessSource, BusinessVersion, CostSlice } from "../../features/quote-center/model/quote-business-view.js";
import { quoteCostReady } from "../../features/quote-center/model/quote-presentation.js";
import { normalizeShortLabel } from "../../features/quote-center/model/quote-short-label.js";
import { validateRevisionUpdate } from "../../features/quote-center/model/quote-validation.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { canSeeAdoptionTasks, canSeeFxTasks, readBoardOrderTasks } from "./board-order-tasks.js";
import { readBusinessSources } from "./business-source.js";
import { ledgerEnabled } from "./fx-ledger/common.js";
import { planAmountsForSummary } from "./plan-amounts.js";
import { canViewPlanEstimate, latestPlanEstimates } from "./plan-estimates.js";

type ListRow = {
  id: string; quote_code: string; version: number; default_revision_id: string;
  status: string; revision_label: string; base_info: BusinessSource["baseInfo"];
};
type Projection = {
  source: BusinessSource;
  amounts?: ReturnType<typeof planAmountsForSummary>;
  nextTask?: BoardTask;
  nextAction?: string;
};

/** Share the same current-revision price, rate and estimate projection between
 * the task scan and ordinary paged lists. Never load confirmation history here. */
export async function readListSources(
  client: PoolClient, rows: ListRow[], fields: BusinessColumn[], actor: TrustedIdentity, tasks = false,
) {
  const planMode = ledgerEnabled() && canViewPlanEstimate(actor);
  const readSale = actor.permissions.includes("commercial.sale.view") &&
    fields.some(key => key === "garmentPrice" || key === "confirmedGarment");
  const { sources } = await readBusinessSources(client, rows.map(row => ({
    id: row.id, quoteCode: row.quote_code, revisionId: row.default_revision_id, version: row.version,
    status: row.status, revisionLabel: row.revision_label, baseInfo: row.base_info,
  })), planMode ? [...fields, "fabricCost"] : fields);
  const ids = sources.filter(s => s.baseInfo.quoteType === "distribution").map(s => s.id);
  const saved = planMode ? await latestPlanEstimates(client, ids, undefined, false) : new Map();
  const latest = new Map<string, { rate: string; confirmed: string; quoted: string }>();
  if (ledgerEnabled() && ids.length && (planMode || readSale)) {
    const prices = await client.query(`SELECT DISTINCT ON (p.quote_id,p.revision_id,p.price_version_id)
      p.quote_id AS "quoteId",p.revision_id AS "revisionId",p.price_version_id AS "priceVersionId",
      p.rate::text,p.quoted::text,p.confirmed::text
      FROM quote_fx_prices p JOIN quote_center_quotes q ON q.id=p.quote_id AND q.default_revision_id=p.revision_id
      WHERE p.quote_id=ANY($1::text[]) AND p.starts_on IS NOT NULL
      ORDER BY p.quote_id,p.revision_id,p.price_version_id,p.starts_on DESC,p.seq DESC`, [ids]);
    for (const p of prices.rows) latest.set(sourceKey(p), p);
  }
  return sources.map((source): Projection => {
    if (source.baseInfo.quoteType !== "distribution") return { source };
    if (readSale) {
      for (const v of source.versions) {
        const price = latest.get(sourceKey({ quoteId: source.id, revisionId: source.revisionId, priceVersionId: v.id }));
        if (!price || v.confirmation?.linkage === "unknown") continue;
        v.publishedQuote = price.quoted;
        if (v.confirmation?.confirmed) v.confirmation.garment = price.confirmed;
      }
    }
    return { source, amounts: planMode ? planAmountsForSummary(source, saved, latest, tasks && readSale ? "when-representable" : false) : undefined };
  });
}

function availableTasks(actor: TrustedIdentity, fields: BusinessColumn[]): BoardTaskCounts {
  const counts: BoardTaskCounts = { all: 0 };
  if (fields.includes("confirmedGarment") || fields.includes("confirmedLabor")) {
    counts.quote = counts.confirm = 0;
  }
  if (ledgerEnabled() && canViewPlanEstimate(actor)) {
    counts.cost = 0;
    if (fields.includes("confirmedGarment")) counts.negative = 0;
  }
  if (canSeeAdoptionTasks(actor)) counts.adopt = 0;
  if (canSeeFxTasks(actor)) counts.fx = 0;
  return counts;
}

function readyForCustomer(source: BusinessSource, v: BusinessVersion) {
  if (!v.cost || v.quantity === null) return false;
  let cost: CostSlice;
  try {
    cost = projectForBrowser(v.cost) as CostSlice;
  } catch (error) {
    if (error instanceof UnsafeServerQuoteDecimalError) return false;
    throw error;
  }
  const plan = { ...cost, id: v.id, name: v.name, quantity: Number(v.quantity), description: "", confirmation: null };
  if (!validateRevisionUpdate({ baseInfo: source.baseInfo, priceVersions: [plan] }).valid) return false;
  return source.baseInfo.quoteType === "processing" || quoteCostReady(cost);
}

type Hints = Partial<Record<BoardTask, string>>;
function hintsFor(
  { source, amounts }: Projection, fields: BusinessColumn[], orders?: { adopt: number; fx: number },
) {
  const hints: Hints = {};
  const processing = source.baseInfo.quoteType === "processing";
  if (fields.includes(processing ? "confirmedLabor" : "confirmedGarment")) {
    const quote: string[] = [], confirm: string[] = [];
    for (const v of source.versions) {
      if (v.confirmation?.confirmed || v.confirmation?.linkage === "unknown") continue;
      const name = normalizeShortLabel(v.shortName) || normalizeShortLabel(v.name) || "1 个方案";
      (readyForCustomer(source, v) ? confirm : quote).push(name);
    }
    const label = (plans: string[]) => plans.length > 1 ? plans.length + " 个方案" :
      source.versions.length > 1 ? plans[0] : "";
    if (quote.length || !source.versions.length) hints.quote = label(quote) + "待报价";
    if (confirm.length) hints.confirm = label(confirm) + (source.versions.length > 1 ? "待确认" : "待客户确认");
  }
  if (amounts) {
    if (amounts.some(a => a.total === null)) hints.cost = "成本待补";
    else if (amounts.some(a => a.needsReview)) hints.cost = "成本待复核";
    const worst = amounts.reduce((min, a) => Math.min(min, a.gap ?? 0), 0);
    if (worst < 0) hints.negative = "差额 −¥" + Math.abs(worst).toFixed(2);
  }
  if (orders?.adopt) hints.adopt = orders.adopt + " 单待采用新版";
  if (orders?.fx) hints.fx = orders.fx + " 单汇率待核";
  return hints;
}

const priority: BoardTask[] = ["negative", "adopt", "fx", "quote", "confirm", "cost"];

/** Count after personal filing/search filters, before task pagination. Keep
 * only one batch plus the selected page. The caller owns the read snapshot. */
export async function boardTaskPage(
  client: PoolClient, actor: TrustedIdentity, fields: BusinessColumn[],
  scope: string, params: unknown[], task: BoardTask | "all", offset: number, limit: number,
) {
  const counts = availableTasks(actor, fields);
  if (counts[task] === undefined) throw new HttpError(403, "forbidden", "无权查看该报价待办");
  // A quote-only reader has no authorized task dimensions. Let the ordinary
  // scoped page query handle this case without scanning unrelated plan data.
  if (!boardTasks.some(key => counts[key] !== undefined)) return undefined;
  const page = new Map<string, Projection>();
  await client.query(`DECLARE quote_tasks NO SCROLL CURSOR FOR SELECT q.id,q.quote_code,q.version,q.default_revision_id,
    q.metadata->>'aggregateStatus' AS status,r.metadata->>'revisionLabel' AS revision_label,r.metadata->'baseInfo' AS base_info
    ${scope} ORDER BY q.quote_code DESC,q.id ASC`, params);
  for (;;) {
    const { rows } = await client.query<ListRow>("FETCH FORWARD 100 FROM quote_tasks");
    if (!rows.length) break;
    const projections = await readListSources(client, rows, fields, actor, true);
    const orders = await readBoardOrderTasks(client, rows.map(r => ({ id: r.id, defaultRevisionId: r.default_revision_id })), actor);
    for (const projection of projections) {
      const id = projection.source.id;
      const hints = hintsFor(projection, fields, orders.get(id));
      counts.all++;
      for (const key of boardTasks) {
        if (hints[key] && counts[key] !== undefined) counts[key]++;
      }
      if (task !== "all" && !hints[task]) continue;
      if (counts[task]! <= offset || page.size >= limit) continue;
      const nextTask = task === "all" ? priority.find(key => hints[key] && counts[key] !== undefined) : task;
      page.set(id, { ...projection, nextTask, nextAction: nextTask && hints[nextTask] });
    }
  }
  await client.query("CLOSE quote_tasks");
  return { counts, page, total: counts[task]! };
}
