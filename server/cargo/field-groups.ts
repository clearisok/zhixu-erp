import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { identityUuid } from "../sales-orders/identity-model.js";
import type { LocalEdition } from "./gps-routes.js";
import { fieldColumns, fieldModes } from "./material-fields.js";
import type { PersonalGroups } from "./order-group-store.js";

function invalid(): never {
  throw new HttpError(
    400,
    "invalid_field_groups",
    "字段组无效，须保留品名且字段不能重复",
  );
}
function conflict(): never {
  throw new HttpError(
    409,
    "field_groups_changed",
    "字段配置已在其他窗口或设备更新，请取消后重新打开",
  );
}
function command(
  input: Record<string, unknown>,
  userId: string,
): PersonalGroups {
  const { ownerId, version, groups } = input;
  if (
    Object.keys(input).length !== 3 ||
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    version >= 2147483647 ||
    !Array.isArray(groups)
  )
    invalid();
  if (ownerId !== userId)
    throw new HttpError(
      403,
      "field_group_account_changed",
      "登录账号已变更，请刷新后重试",
    );
  const names = new Set(Object.keys(fieldModes));
  const keys = new Set<string>();
  return {
    version,
    groups: groups.map((g: unknown) => {
      if (
        !g ||
        typeof g !== "object" ||
        Array.isArray(g) ||
        Object.keys(g).length !== 3
      )
        invalid();
      const { id, name, ids } = g as Record<string, unknown>;
      if (
        typeof id !== "string" ||
        !identityUuid.test(id) ||
        keys.has(id.toLowerCase()) ||
        typeof name !== "string" ||
        !Array.isArray(ids) ||
        !fieldColumns(ids, false)
      )
        invalid();
      const label = name.trim();
      const key = label.normalize("NFKC").toLowerCase();
      if (
        !label ||
        [...label].length > 40 ||
        /[\p{Cc}\p{Cs}]/u.test(label) ||
        names.has(key)
      )
        throw new HttpError(
          400,
          "invalid_field_name",
          "请填写 1 至 40 个字符且不重复的字段组名称",
        );
      names.add(key);
      keys.add(id.toLowerCase());
      return { id: id.toLowerCase(), name: label, ids };
    }),
  };
}
export async function routeFieldGroups(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; allowedOrigins?: readonly string[] },
  edition: LocalEdition,
  actor: TrustedIdentity,
  p: URLSearchParams,
) {
  const write = request.method === "PUT";
  if (!write && request.method !== "GET")
    throw new HttpError(405, "field_group_method", "不支持该操作");
  if (p.size) invalid();
  const access = ["order.view", "style_progress.read"] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  if (write) assertMutationBoundary(request, deps.allowedOrigins ?? []);
  const draft = write
    ? command(await readJsonBody(request, 256 * 1024), actor.userId)
    : null;
  const c = await deps.pool.connect();
  try {
    await c.query(
      write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    const current = await readCurrentActor(c, actor, write);
    for (const k of access) requirePermission(current.permissions, k);
    const s = edition.gps;
    if (!s.direct || !s.tracking || !edition.materialSync)
      throw new HttpError(404, "field_groups_disabled", "未启用物料追踪");
    const owner = current.internalUserId;
    const head = await c.query<PersonalGroups>(
      "SELECT version, groups FROM personal_material_field_revisions WHERE owner_id=$1 ORDER BY version DESC LIMIT 1",
      [owner],
    );
    const state = head.rows[0] ?? { version: 0, groups: [] };
    if (draft) {
      if (state.version !== draft.version) conflict();
      const nextVersion = state.version + 1;
      const saved = await c.query(
        "INSERT INTO personal_material_field_revisions(owner_id,version,groups) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
        [owner, nextVersion, JSON.stringify(draft.groups)],
      );
      if (saved.rowCount !== 1) conflict();
      state.version = nextVersion;
      state.groups = draft.groups;
    }
    await c.query("COMMIT");
    sendJson(response, 200, { ownerId: current.userId, ...state });
    return true;
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}
