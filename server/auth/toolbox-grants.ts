import type { Pool, PoolClient } from "pg";
import { HttpError } from "../http/errors.js";

export type ToolGrants = { upload: boolean; review: boolean };
export type ToolAction = keyof ToolGrants;
export type GrantPolicy = {
  legacy: Record<ToolAction, ReadonlySet<string>>;
  enabled: ToolGrants;
};
type StoredGrants = { legacy: boolean; manual_upload: boolean; review_draft: boolean; revision: string };

export const grantColumns = `(SELECT json_build_object('legacy',g.legacy,
  'manual_upload',g.manual_upload,'review_draft',g.review_draft,'revision',g.revision)
  FROM toolbox_user_grants g WHERE g.user_id=u.id) AS tool_grants`;

export function parseGrants(input: unknown): ToolGrants {
  if (input && typeof input === "object" && !Array.isArray(input) &&
      Object.keys(input).sort().join(" ") === "review upload" && "upload" in input &&
      typeof input.upload === "boolean" && "review" in input && typeof input.review === "boolean")
    return { upload: input.upload, review: input.review };
  throw new HttpError(400, "invalid_tool_grants", "请分别选择两项工具箱权限");
}

// Only users marked by migration 0084 can inherit the original intersection.
// No row, a new account or an explicit false never falls back to a list.
export function assignedGrants(policy: GrantPolicy, actor: string, stored?: StoredGrants | null): ToolGrants {
  return stored?.legacy ? {
    upload: policy.legacy.upload.has(actor),
    review: policy.legacy.review.has(actor),
  } : { upload: stored?.manual_upload === true, review: stored?.review_draft === true };
}

export type GrantRow = { tool_grants: StoredGrants | null };

export async function currentGrants(pool: Pool, policy: GrantPolicy, actor: string) {
  const { rows: [user] } = await pool.query<GrantRow>(`SELECT ${grantColumns} FROM app_users u
    WHERE u.public_id=$1::uuid AND u.active AND u.archived_at IS NULL AND NOT u.password_reset_required`, [actor]);
  const row = user?.tool_grants;
  const grants = assignedGrants(policy, actor, row);
  return {
    upload: grants.upload && policy.enabled.upload,
    review: grants.review && policy.enabled.review,
    revision: row?.revision,
  };
}

export async function saveGrants(c: PoolClient, id: string, grants: ToolGrants) {
  // The account and its optimistic version are already locked by team-access.
  await c.query(`INSERT INTO toolbox_user_grants(user_id,manual_upload,review_draft)
    VALUES ($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET
    manual_upload=excluded.manual_upload,review_draft=excluded.review_draft,
    legacy=false,revision=gen_random_uuid()`, [id, grants.upload, grants.review]);
}
