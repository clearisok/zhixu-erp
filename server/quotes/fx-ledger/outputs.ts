import type { PoolClient } from "pg";
import type { TrustedIdentity } from "../../auth/session.js";
import { requirePermission } from "../../auth/permissions.js";
import { HttpError } from "../../http/errors.js";
import type { BusinessSource } from "../../../features/quote-center/model/quote-business-view.js";
import {
  type FxOutput,
  type FxOutputGroup,
  type FxOutputItem,
  pricePeriod,
  sourceKey,
} from "../../../features/quote-center/model/fx-ledger.js";
import { ledgerEnabled, exactKeys, invalid, has, revisionAccess, textField } from "./common.js";
import { calendars, priceRow, type Price, type Book } from "./calendar.js";

export function parseOutput(value: unknown): FxOutput | undefined {
  if (value === undefined) return;
  if (!ledgerEnabled()) invalid("价格选择不可用");
  exactKeys(value, ["revisionId", "latest", "choices"]);
  const { revisionId, latest, choices } = value;
  if (!Number.isSafeInteger(latest) || Number(latest) < 0 || !Array.isArray(choices) || choices.length > 20)
    invalid("请核对所选版本");
  const picks = choices.map((raw) => {
    exactKeys(raw, ["priceVersionId", "priceId", "seq"]);
    if (!Number.isSafeInteger(raw.seq) || Number(raw.seq) < 1) invalid("价格序号无效");
    return { priceVersionId: textField(raw.priceVersionId), priceId: textField(raw.priceId), seq: Number(raw.seq) };
  });
  if (new Set(picks.map((x) => x.priceVersionId)).size !== picks.length) invalid("方案不能重复");
  return { revisionId: textField(revisionId), latest: Number(latest), choices: picks };
}
type Header = {
  quoteId: string;
  version: number;
  defaultId: string;
  revisionId: string;
  revision: string;
  style: string;
  priceVersionId: string;
  name: string;
};
/** One bounded query for a batch. Do not send customer proof, notes or snapshots. */
export async function outputGroups(c: PoolClient, a: TrustedIdentity, raw: unknown) {
  requirePermission(a.permissions, "quote.view");
  requirePermission(a.permissions, "commercial.sale.view");
  if (!Array.isArray(raw) || !raw.length || raw.length > 25) invalid("最多选择 25 张报价");
  const ids = raw.map((i) => {
    exactKeys(i, ["quoteId", "expectedVersion"]);
    if (!Number.isSafeInteger(i.expectedVersion)) invalid("版本无效");
    return textField(i.quoteId);
  });
  if (new Set(ids).size !== ids.length) invalid("重复报价");
  const rows = (
    await c.query<Header>(
      `SELECT q.id AS "quoteId",q.version,q.default_revision_id AS "defaultId",
    p.revision_id AS "revisionId",r.metadata->>'revisionLabel' AS revision,r.metadata#>>'{baseInfo,quoteStyleNo}' AS style,
    p.id AS "priceVersionId",p.metadata->>'name' AS name
   FROM quote_center_quotes q JOIN quote_center_revisions r ON r.quote_id=q.id
   JOIN quote_center_price_versions p ON p.quote_id=q.id AND p.revision_id=r.id
   WHERE q.id=ANY($1::text[]) AND q.metadata->>'deletedAt' IS NULL AND (r.id=q.default_revision_id OR $2)
   AND EXISTS (SELECT 1 FROM quote_fx_prices fp WHERE fp.quote_id=q.id AND fp.event_id IS NOT NULL
     AND (fp.revision_id=q.default_revision_id OR $2))
   ORDER BY q.id,(r.id=q.default_revision_id) DESC,r.id,p.position`,
      [ids, has(a, "quote.revision.view")],
    )
  ).rows;
  const groups = new Map<string, FxOutputGroup>();
  const book = await outputBook(c, [...new Set(rows.map((r) => r.quoteId))]);
  for (const r of rows) {
    if (raw[ids.indexOf(r.quoteId)].expectedVersion !== r.version) changed();
    let g = groups.get(r.quoteId);
    if (!g) {
      g = { quoteId: r.quoteId, style: r.style || r.quoteId, revisions: [] };
      groups.set(r.quoteId, g);
    }
    let rev = g.revisions.find((x) => x.id === r.revisionId);
    if (!rev) {
      rev = { id: r.revisionId, name: r.revision, latest: 0, plans: [] };
      g.revisions.push(rev);
    }
    const prices = book.get(sourceKey(r)) ?? [];
    rev.latest = Math.max(rev.latest, prices.at(-1)?.seq ?? 0);
    rev.plans.push({ id: r.priceVersionId, name: r.name, prices: prices.map(priceRow) });
  }
  return [...groups.values()];
}
export const outputBook = (c: PoolClient, ids: string[]): Promise<Book> =>
  ledgerEnabled() ? calendars(c, ids) : Promise.resolve(new Map());
const changed = (): never => {
  throw new HttpError(409, "fx_output_changed", "报价价格已变化，请重新选择");
};
const required = (): never => {
  throw new HttpError(409, "fx_output_required", "多价报价须指定版本和每个方案的价格");
};
export type OutputRow = { price: Price; period: string };
export function resolveOutput(
  book: Book,
  actor: TrustedIdentity,
  item: FxOutputItem,
  defaultId: string,
  revisionId: string,
  selected: string[],
  wholeQuote: boolean,
) {
  const output = parseOutput(item.output),
    rows = new Map<string, OutputRow>();
  const history = has(actor, "quote.revision.view");
  if (output) revisionAccess(actor, revisionId !== defaultId);
  if (output && output.revisionId !== revisionId) changed();
  let latest = 0;
  for (const prices of book.values()) {
    const p = prices.at(-1)!;
    if (p.quoteId !== item.quoteId || (!history && p.revisionId !== defaultId)) continue;
    if (wholeQuote && !output) required();
    if (p.revisionId === revisionId) latest = Math.max(latest, p.seq);
  }
  if (output && output.latest !== latest) changed();
  for (const priceVersionId of selected) {
    const list = book.get(sourceKey({ quoteId: item.quoteId, revisionId, priceVersionId })) ?? [];
    if (!list.length) continue;
    revisionAccess(actor, revisionId !== defaultId);
    const pick = output?.choices.find((p) => p.priceVersionId === priceVersionId);
    if (!pick) required();
    const index = list.findIndex((p) => p.id === pick!.priceId && p.seq === pick!.seq);
    if (index < 0) changed();
    const p = list[index];
    rows.set(priceVersionId, { price: p, period: pricePeriod(p, list[index + 1]?.startsOn ?? null) });
  }
  if (output && output.choices.length !== rows.size) changed();
  return rows;
}

export function applyOutput(source: BusinessSource, rows: Map<string, OutputRow>) {
  for (const v of source.versions) {
    const row = rows.get(v.id);
    if (!row) continue;
    const p = row.price;
    v.cost = p.snapshot.plan;
    v.publishedQuote = p.quoted;
    v.confirmation = {
      garment: p.confirmed,
      labor: p.snapshot.confirmation.labor,
      currency: p.snapshot.plan.pricingParameters.laborCurrency,
      termsVersion: null,
      linkage: "unlinked",
      confirmed: true,
    };
    v.name += (p.snapshot.plan.pricingParameters.laborCurrency === "USD" ? " · 汇率 " + p.rate : "") + " · " + row.period;
  }
}
