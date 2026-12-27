import type { PoolClient } from "pg";
import type { PermissionKey } from "../../../features/permissions/model/permissions.js";
import type { TrustedIdentity } from "../../auth/session.js";
import { permissionsForUser, requirePermission } from "../../auth/permissions.js";
import { HttpError } from "../../http/errors.js";
import { identityUuid } from "../../sales-orders/identity-model.js";
import { productHash } from "../../sales-orders/product-snapshot.js";
import type { FxSource } from "../../../features/quote-center/model/fx-ledger.js";

export const ledgerEnabled = () =>
  process.env.WEAVEOPS_NEXT_DIRECT === "1" ||
  process.env.WEAVEOPS_FX_LEDGER === "1" ||
  process.env.WEAVEOPS_FX_LEDGER === "read";
export const ledgerReadOnly = () => process.env.WEAVEOPS_FX_LEDGER === "read";
export function invalid(message: string): never {
  throw new HttpError(400, "invalid_fx_input", message);
}
export function conflict(message: string): never {
  throw new HttpError(409, "fx_basis_changed", message);
}
export function assertLedgerWrite() {
  if (ledgerReadOnly()) conflict("已暂停汇率写入，仍可查询历史。");
}
export function exactKeys(obj: unknown, names: string[]): asserts obj is Record<string, unknown> {
  if (!obj || typeof obj !== "object" || Array.isArray(obj) || Object.keys(obj).some((k) => !names.includes(k)))
    invalid("包含不支持的字段");
}
export function textField(s: unknown, n = 256) {
  if (typeof s !== "string" || !s.trim() || s.length > n || s.includes("\0")) invalid("请填写有效的必填项");
  return s;
}
export function uuid(s: unknown) {
  if (typeof s !== "string" || !identityUuid.test(s)) invalid("请求标识无效");
  return s.toLowerCase();
}
export function sourceOf({ quoteId, revisionId, priceVersionId }: FxSource): FxSource {
  return { quoteId, revisionId, priceVersionId };
}
export const has = (actor: TrustedIdentity, ...list: PermissionKey[]) =>
  list.every((k) => actor.permissions.includes(k));
export const canAdjust = (actor: TrustedIdentity) =>
  has(actor, "order.view", "quote.view", "quote.order_price.adjust", "commercial.sale.view", "commercial.sale.edit");
export const canPrice = (actor: TrustedIdentity) =>
  has(actor, "quote.view", "quote.cost.view", "commercial.labor.view", "commercial.sale.view");
export const canPublish = (actor: TrustedIdentity) =>
  canPrice(actor) &&
  has(
    actor,
    "quote.edit",
    "quote.confirm",
    "quote.settings.edit",
    "quote.revision.update",
    "settings.brand.edit",
    "commercial.sale.edit",
  );
export function requirePublish(actor: TrustedIdentity) {
  if (!canPublish(actor)) throw new HttpError(403, "fx_permission_required", "没有汇率调整权限");
}
export async function verifiedActor(c: PoolClient, actor: TrustedIdentity) {
  const user = (
    await c.query("SELECT active,public_id::text FROM app_users WHERE id=$1 FOR SHARE", [actor.internalUserId])
  ).rows[0];
  if (!user?.active || user.public_id !== actor.userId)
    throw new HttpError(401, "authentication_required", "请重新登录");
  await c.query(
    "SELECT ur.user_id FROM app_user_roles ur JOIN app_role_permissions rp ON rp.role_id=ur.role_id WHERE ur.user_id=$1 FOR SHARE OF ur,rp",
    [actor.internalUserId],
  );
  const permissions = (await permissionsForUser(c, actor.internalUserId)).filter((k) => actor.permissions.includes(k));
  return { ...actor, permissions };
}
export async function command<T extends object>(
  c: PoolClient,
  a: TrustedIdentity,
  raw: Record<string, unknown>,
  run: () => Promise<T>,
) {
  assertLedgerWrite();
  const id = uuid(raw.requestId),
    hash = productHash(raw);
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["quote-fx:" + a.internalUserId + ":" + id]);
  const prior = (
    await c.query("SELECT payload_hash,result FROM quote_fx_receipts WHERE actor_id=$1 AND request_id=$2", [
      a.internalUserId,
      id,
    ])
  ).rows[0];
  if (prior) {
    if (prior.payload_hash !== hash) conflict("同一请求不能更改内容");
    return { ...(prior.result as T), replayed: true };
  }
  const result = await run();
  await c.query(
    "INSERT INTO quote_fx_receipts(actor_id,request_id,action,payload_hash,result) VALUES($1,$2,$3,$4,$5)",
    [a.internalUserId, id, raw.action, hash, result],
  );
  return result;
}
export function revisionAccess(actor: TrustedIdentity, readOnly: boolean) {
  requirePermission(actor.permissions, "quote.view");
  if (readOnly) requirePermission(actor.permissions, "quote.revision.view");
}

// A serializable snapshot can predate a concurrent request's committed receipt.
// Re-open the whole transaction, including auth and basis reads, with the same key.
export async function retryLedgerTransaction<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "40001" || code === "40P01" || code === "23505") {
        if (attempt < 2) continue;
        conflict("重复生效或依据已变化，请刷新后重新预览");
      }
      if (code === "55P03") conflict("资料正在调整，请稍后重试");
      throw error;
    }
  }
}
