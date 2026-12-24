import type { PoolClient, QueryResultRow } from "pg";
import { HttpError } from "../http/errors.js";
import type { DecisionRecord, UnitRule } from "./demand-contract.js";

// The caller owns authorization, the transaction, and its audit record. An
// unavailable ledger must never look like an empty list of confirmations.
function conflict() {
  return new HttpError(
    409,
    "demand_version_conflict",
    "需求或换算规则已更新，请刷新后重试",
  );
}

async function query<T extends QueryResultRow>(
  c: PoolClient,
  sql: string,
  params: unknown[] = [],
) {
  try {
    return await c.query<T>(sql, params);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "42P01" || code === "42703" || code === "42501")
      throw new HttpError(
        503,
        "demand_store_unavailable",
        "需求确认记录暂不可用",
      );
    if (code === "40001" || code === "40P01") throw conflict();
    throw error;
  }
}

type Stored<T> = Omit<T, "at"> & { at: Date };
function timestamp<T extends { at: Date }>(row: T) {
  const { at, ...data } = row;
  return { ...data, at: at.toISOString() };
}

const decisionFields = `
  d.sales_order_id AS "orderId", d.demand_key AS key, d.version,
  d.decision AS value, u.display_name AS "by", d.created_at AS at
  FROM material_demand_decisions d JOIN app_users u ON u.id = d.actor_id`;

export async function readDecisions(
  c: PoolClient,
  orders: string[],
): Promise<DecisionRecord[]> {
  if (!orders.length) return [];
  const result = await query<Stored<DecisionRecord>>(
    c,
    `SELECT DISTINCT ON (d.sales_order_id, d.demand_key) ${decisionFields}
     WHERE d.sales_order_id = ANY($1::uuid[])
     ORDER BY d.sales_order_id, d.demand_key, d.version DESC`,
    [orders],
  );
  return result.rows.map(timestamp);
}

export async function readHistory(
  c: PoolClient,
  orderId?: string,
  key?: string,
): Promise<DecisionRecord[]> {
  const result = await query<Stored<DecisionRecord>>(
    c,
    `SELECT ${decisionFields}
     WHERE ($1::uuid IS NULL OR d.sales_order_id = $1)
       AND ($2::text IS NULL OR d.demand_key = $2)
     ORDER BY d.created_at DESC, d.version DESC, d.id DESC
     LIMIT $3`,
    [orderId, key, orderId ? null : 100],
  );
  return result.rows.map(timestamp);
}

export async function readUnits(c: PoolClient): Promise<UnitRule[]> {
  const result = await query<Stored<UnitRule>>(
    c,
    `SELECT DISTINCT ON (r.kind, r.name, r.from_unit, r.to_unit)
       r.kind, r.name, r.from_unit AS "from", r.to_unit AS "to",
       r.factor::float8 AS factor, r.version, u.display_name AS "by", r.created_at AS at
     FROM material_demand_unit_rules r JOIN app_users u ON u.id = r.actor_id
     ORDER BY r.kind, r.name, r.from_unit, r.to_unit, r.version DESC`,
  );
  return result.rows.map(timestamp);
}

// Append only expectedVersion + 1. A concurrent writer can pass the same
// snapshot check, but only one can claim that version in the unique index.
export async function saveDecision(
  c: PoolClient,
  userId: string,
  d: Omit<DecisionRecord, "at" | "by">,
): Promise<void> {
  const result = await query(
    c,
    `INSERT INTO material_demand_decisions
       (sales_order_id, demand_key, version, actor_id, decision)
     SELECT $1::uuid, $2, $3::int + 1, $4::bigint, $5::jsonb
     WHERE $3::int = COALESCE((
       SELECT max(version) FROM material_demand_decisions
       WHERE sales_order_id = $1 AND demand_key = $2
     ), 0)
     ON CONFLICT (sales_order_id, demand_key, version) DO NOTHING`,
    [d.orderId, d.key, d.version, userId, d.value],
  );
  if (result.rowCount !== 1) throw conflict();
}

export async function saveUnit(
  c: PoolClient,
  userId: string,
  u: Omit<UnitRule, "at" | "by">,
): Promise<void> {
  const result = await query(
    c,
    `INSERT INTO material_demand_unit_rules
       (kind, name, from_unit, to_unit, version, actor_id, factor)
     SELECT $1, $2, $3, $4, $5::int + 1, $6::bigint, $7::numeric
     WHERE $5::int = COALESCE((
       SELECT max(version) FROM material_demand_unit_rules
       WHERE kind = $1 AND name = $2 AND from_unit = $3 AND to_unit = $4
     ), 0)
     ON CONFLICT (kind, name, from_unit, to_unit, version) DO NOTHING`,
    [u.kind, u.name, u.from, u.to, u.version, userId, u.factor],
  );
  if (result.rowCount !== 1) throw conflict();
}
