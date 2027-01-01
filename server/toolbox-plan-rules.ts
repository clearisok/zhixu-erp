import type { Pool, PoolClient } from "pg";
import { requireServerAdministrator } from "./auth/admin-guard.js";
import type { TrustedIdentity } from "./auth/session.js";
import { HttpError } from "./http/errors.js";

export type PlanRule = {
  version: number;
  exchangeRate: string;
  taxFactor: string;
  upliftFactor: string;
};

export const defaultPlanRule: PlanRule = Object.freeze({
  version: 0,
  exchangeRate: "6.7",
  taxFactor: "1.13",
  upliftFactor: "1.02",
});

// Keep the engine's decimal inputs as strings all the way to the calculation.
const columns = `version, exchange_rate::text AS "exchangeRate",
  tax_factor::text AS "taxFactor", uplift_factor::text AS "upliftFactor"`;

export async function readPlanRule(pool: Pool | PoolClient): Promise<PlanRule> {
  const { rows } = await pool.query<PlanRule>(
    `SELECT ${columns} FROM toolbox_plan_rules ORDER BY version DESC LIMIT 1`,
  );
  return rows[0] ?? defaultPlanRule;
}

function parseRule(input: unknown): PlanRule {
  const invalid = () => new HttpError(400, "invalid_plan_rule", "请检查开票上限参数和版本。");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid();
  const fields = Object.keys(input);
  const { version, exchangeRate, taxFactor, upliftFactor } = input as Record<string, unknown>;
  const decimal = (v: unknown): v is string =>
    typeof v === "string" && /^(0|[1-9]\d{0,2})(?:\.\d{1,6})?$/.test(v);
  const factor = (v: unknown): v is string => decimal(v) && Number(v) >= 1 && Number(v) <= 2;
  if (
    fields.length !== 4 ||
    fields.some((key) => !["version", "exchangeRate", "taxFactor", "upliftFactor"].includes(key)) ||
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    version >= 2147483647 ||
    !decimal(exchangeRate) ||
    Number(exchangeRate) <= 0 ||
    !factor(taxFactor) ||
    !factor(upliftFactor)
  )
    throw invalid();
  return { version, exchangeRate, taxFactor, upliftFactor };
}

async function withPlanAdmin<T>(
  pool: Pool,
  actor: TrustedIdentity,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await requireServerAdministrator(client, actor, true);
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof HttpError && error.status === 403)
      throw new HttpError(403, "administrator_required", "仅系统管理员可设置开票上限。");
    throw error;
  } finally {
    client.release();
  }
}

export function requirePlanAdmin(pool: Pool, actor: TrustedIdentity): Promise<void> {
  return withPlanAdmin(pool, actor, () => Promise.resolve());
}

export function savePlanRule(pool: Pool, actor: TrustedIdentity, input: unknown): Promise<PlanRule> {
  return withPlanAdmin(pool, actor, async (client) => {
    const { version, exchangeRate, taxFactor, upliftFactor } = parseRule(input);
    // Serialize changes with the short snapshot/intent validation transaction.
    await client.query("SELECT pg_advisory_xact_lock(289, 1)");
    // The primary key also arbitrates two simultaneous saves from the same version.
    const { rows } = await client.query<PlanRule>(
      `INSERT INTO toolbox_plan_rules(version, exchange_rate, tax_factor, uplift_factor, actor_id)
       SELECT $1::integer + 1, $2, $3, $4, $5
       WHERE $1 = (SELECT COALESCE(MAX(version), 0) FROM toolbox_plan_rules)
       ON CONFLICT (version) DO NOTHING RETURNING ${columns}`,
      [version, exchangeRate, taxFactor, upliftFactor, actor.internalUserId],
    );
    if (!rows.length)
      throw new HttpError(409, "plan_rule_conflict", "开票上限规则已更新，请刷新后重试。");
    return rows[0];
  });
}
