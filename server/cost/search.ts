import { cancelledOrder } from "../ainuoke-source/cancellation-policy.ts";
import type { Pool } from "pg";
import { normalizeAinuokeInsideOrderNo } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.ts";
import { costStyle } from "../../tools/cost/connector.ts";
import { CostError, type CostMatch, type Evidence } from "./model.ts";

// One row per sales contract. Keep all names, identifiers and amounts
// besides the business/factory keys and order count out of this projection.
export type CostDirectoryRow = {
  style: string;
  factory: string;
  quantity?: number | string | null;
};
export type CostDirectory = () => Promise<readonly CostDirectoryRow[]>;

export function costSearchQuery(params: URLSearchParams) {
  const q = params.get("q") ?? "";
  if (
    q.length > 100 ||
    /[\u0000-\u001f\u007f]/u.test(q) ||
    params.getAll("q").length > 1 ||
    [...params.keys()].some((key) => key !== "q")
  )
    return undefined;
  return q.trim();
}

export function publishedCostDirectory(
  pool: Pool,
  sourceKey: string,
  fingerprint?: string,
): CostDirectory {
  // publishNextCatalog projects GoodsDesc and InsideOrderNo from 6086103
  // and advances the profile pointer atomically. Never read a pending feed.
  return async () =>
    (
      await pool.query<CostDirectoryRow>(
        `SELECT e.style_no AS style, e.inside_order_no AS factory, e.quantity::text AS quantity
     FROM ainuoke_source_profiles p
     JOIN ainuoke_catalog_runs r ON r.source_key=p.source_key AND r.id=p.catalog_run_id
       AND r.account_fingerprint=p.account_fingerprint
     JOIN ainuoke_sync_controls c ON c.source_key=p.source_key AND c.operator_id=r.actor_user_id
     JOIN ainuoke_catalog_entries e ON e.source_key=p.source_key AND e.observed_run_id=r.id
     WHERE p.enabled AND p.source_key=$1 AND e.visible
       AND NOT ${cancelledOrder}
       AND (SELECT count(*) FROM ainuoke_source_profiles WHERE enabled)=1
       AND ($2::text IS NULL OR p.account_fingerprint=$2)
     ORDER BY e.source_id`,
        [sourceKey, fingerprint ?? null],
      )
    ).rows;
}

const key = (s: string) => s.normalize("NFKC").trim().toUpperCase();
export function checkCostSelection(
  evidence: Evidence,
  style: string,
  factory?: string,
) {
  if (
    !evidence.contracts.length ||
    !evidence.contracts.every((c) => key(c.order.GoodsDesc) === style) ||
    (factory &&
      !evidence.contracts.some((c) => key(c.order.InsideOrderNo) === factory))
  )
    throw new CostError("业务款或工厂款归属已变更，请重新选择");
}

// This lossy form is for ranking only. A/B and AB remain distinct styles.
const compact = (s: string) => key(s).replace(/[\s/\\∕⁄‐‑‒–—―−-]/gu, "");
const ordinal = new Intl.Collator("zh-CN", { numeric: true });
type Count = { quantity?: number };
function add(target: Count, raw: CostDirectoryRow["quantity"]) {
  const n = raw == null || String(raw).trim() === "" ? NaN : Number(raw);
  if (
    target.quantity === undefined ||
    n < 0 ||
    !Number.isSafeInteger(n) ||
    !Number.isSafeInteger(target.quantity + n)
  )
    delete target.quantity;
  else target.quantity += n;
}

export function searchCosts(
  query: string,
  published: readonly CostDirectoryRow[],
  history: readonly CostDirectoryRow[],
): CostMatch[] {
  const needle = compact(query);
  if (!needle) return [];
  const groups = new Map<
    string,
    Count & {
      style: string;
      children: Map<string, Count & { factory: string }>;
    }
  >();
  function addRow(row: CostDirectoryRow) {
    if (!row.style?.trim()) return;
    const id = key(row.style);
    let group = groups.get(id);
    if (!group) {
      group = { style: row.style, quantity: 0, children: new Map() };
      groups.set(id, group);
    }
    add(group, row.quantity);
    const factory = normalizeAinuokeInsideOrderNo(row.factory);
    if (!factory) return;
    let child = group.children.get(factory);
    if (!child) {
      child = { factory: row.factory, quantity: 0 };
      group.children.set(factory, child);
    }
    add(child, row.quantity);
  }
  published.forEach(addRow);
  // The latest historical sync supplements absent styles only. Never
  // mix historical and current contracts into a single order total.
  const current = new Set(groups.keys());
  for (const row of history) if (!current.has(key(row.style))) addRow(row);

  const hits: { rank: number; match: CostMatch }[] = [];
  const consider = (match: CostMatch) => {
    const label = match.factory ?? match.style;
    const value = compact(label);
    const offset = value.indexOf(needle);
    if (offset < 0) return;
    const rank =
      key(label) === key(query)
        ? 0
        : value === needle ||
            (match.factory && compact(key(label).split("(")[0]) === needle)
          ? 1
          : offset === 0
            ? 2
            : 3;
    hits.push({ rank, match });
  };
  for (const { style, quantity, children } of groups.values()) {
    const factories = children.size;
    consider({
      style,
      factories,
      ...(quantity !== undefined ? { quantity } : {}),
    });
    for (const child of children.values())
      consider({ style, factories, ...child });
  }
  return hits
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(!!a.match.factory) - Number(!!b.match.factory) ||
        ordinal.compare(
          a.match.factory ?? a.match.style,
          b.match.factory ?? b.match.style,
        ) ||
        ordinal.compare(a.match.style, b.match.style),
    )
    .slice(0, 20)
    .map((hit) => hit.match);
}

// The existing source reader accepts both a whole-style key and a factory
// key. If a style doubles as another style's factory, use one unambiguous
// factory to fetch the entire group. The caller rechecks the fresh evidence.
export function resolveCostLookup(
  style: string,
  rows: readonly CostDirectoryRow[],
) {
  const own = rows.filter((row) => key(row.style) === style);
  if (!own.length) return { lookup: style, business: false };
  const reserved = new Set<string>();
  for (const row of rows) {
    const business = key(row.style);
    if (business === style) continue;
    const factory = key(row.factory);
    reserved.add(business).add(factory).add(factory.split("(")[0].trim());
  }
  if (!reserved.has(style)) return { lookup: style, business: true };
  for (const row of own) {
    const factory = key(row.factory);
    if (factory && !reserved.has(factory)) {
      try {
        return { lookup: costStyle(factory), business: true };
      } catch (error) {
        if (!(error instanceof CostError)) throw error;
      }
    }
  }
  throw new CostError("款号对应多个业务款，无法唯一确认核算范围");
}
