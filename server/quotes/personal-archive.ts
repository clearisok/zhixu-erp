import type { Pool } from "pg";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { transaction } from "./repository.js";

// The quote lock serializes even the first filing, where there is no event to lock.
// An inverse operation advances revision, so a delayed retry cannot undo it.
export function filePersonalQuote(pool: Pool, actor: TrustedIdentity, id: string, body: Record<string, unknown>) {
  requirePermission(actor.permissions, "quote.view");
  const { archived, expectedRevision, expectedVersion, owner } = body;
  if (
    Object.keys(body).sort().join(",") !== "archived,expectedRevision,expectedVersion,owner" ||
    typeof archived !== "boolean" ||
    typeof expectedVersion !== "number" || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
    typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0
  ) throw new HttpError(400, "invalid_quote_filing", "请核对报价和归档状态");
  if (owner !== actor.userId) throw new HttpError(403, "quote_filing_owner_changed", "登录用户已变化");
  return transaction(pool, false, async client => {
    const { rows: [quote] } = await client.query(
      "SELECT version FROM quote_center_quotes WHERE id=$1 AND metadata->>'deletedAt' IS NULL FOR UPDATE", [id],
    );
    if (!quote) throw new HttpError(404, "quote_not_found", "找不到报价");
    const key = [actor.internalUserId, id];
    const { rows: [last] } = await client.query(
      "SELECT revision, archived, quote_version FROM wo_quote_archive_events WHERE user_id=$1 AND quote_id=$2 ORDER BY revision DESC LIMIT 1", key,
    );
    if (last?.revision === expectedRevision + 1 && last.archived === archived && last.quote_version === expectedVersion)
      return { archived, revision: last.revision };
    if (quote.version !== expectedVersion || (last?.revision ?? 0) !== expectedRevision)
      throw new HttpError(409, "quote_filing_changed", "报价或个人归档已变化，请刷新后再试");
    if ((last?.archived ?? false) === archived) return { archived, revision: expectedRevision };
    await client.query(
      "INSERT INTO wo_quote_archive_events(user_id,quote_id,revision,archived,quote_version) VALUES($1,$2,$3,$4,$5)",
      [...key, expectedRevision + 1, archived, expectedVersion],
    );
    return { archived, revision: expectedRevision + 1 };
  });
}
