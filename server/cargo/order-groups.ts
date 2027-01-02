import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool, PoolClient } from "pg";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { identityUuid } from "../sales-orders/identity-model.js";
import { ownedContracts } from "./contract-scope.js";
import { digest } from "./demand-exceptions.js";
import type { LocalEdition } from "./gps-routes.js";
import { matchContracts } from "./gps-view.js";
import {
  conflict,
  type PersonalGroups,
  readPersonalGroups,
  savePersonalGroups,
  storeError,
} from "./order-group-store.js";

export { readPersonalGroups };

function invalid(): never {
  throw new HttpError(400, "invalid_order_groups", "订单组参数无效");
}

function uuid(value: unknown) {
  if (typeof value !== "string" || !identityUuid.test(value)) invalid();
  return value.toLowerCase();
}

function command(
  input: Record<string, unknown>,
  userId: string,
): PersonalGroups & { scopeHash: string } {
  const { version, groups, ownerId, scopeHash } = input;
  if (
    Object.keys(input).length !== 4 ||
    typeof scopeHash !== "string" ||
    !/^[0-9a-f]{64}$/u.test(scopeHash) ||
    typeof ownerId !== "string" ||
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    version >= 2147483647 ||
    !Array.isArray(groups)
  )
    invalid();
  // A second tab may have switched accounts while the editor was open.
  // The client never gets to choose the SQL owner, even for an empty draft.
  if (ownerId !== userId)
    throw new HttpError(
      403,
      "order_group_account_changed",
      "登录账号已变更，请刷新后重试",
    );
  const names = new Set<string>();
  const keys = new Set<string>();
  return {
    version,
    scopeHash,
    groups: groups.map((g: unknown) => {
      if (
        !g ||
        typeof g !== "object" ||
        Array.isArray(g) ||
        Object.keys(g).length !== 3
      )
        invalid();
      const { id, name, ids } = g as Record<string, unknown>;
      const key = uuid(id);
      if (keys.has(key) || typeof name !== "string" || !Array.isArray(ids))
        invalid();
      keys.add(key);
      const label = name.trim();
      const normalized = label.normalize("NFKC").toLowerCase();
      if (!label || [...label].length > 40 || /[\p{Cc}\p{Cs}]/u.test(label))
        throw new HttpError(
          400,
          "invalid_group_name",
          "请输入 1 至 40 个字符的订单组名称",
        );
      if (names.has(normalized))
        throw new HttpError(400, "duplicate_group_name", "订单组名称重复");
      names.add(normalized);
      return { id: key, name: label, ids: [...new Set(ids.map(uuid))].sort() };
    }),
  };
}

export async function routeOrderGroups(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; allowedOrigins?: readonly string[] },
  edition: LocalEdition,
  actor: TrustedIdentity,
  p: URLSearchParams,
) {
  const write = request.method === "PUT";
  if (!write && request.method !== "GET")
    throw new HttpError(405, "order_group_method", "不支持该操作");
  if (p.size) invalid();
  const access = ["order.view", "style_progress.read"] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  if (write) assertMutationBoundary(request, deps.allowedOrigins ?? []);
  const draft = write
    ? command(await readJsonBody(request, 2 * 1024 * 1024), actor.userId)
    : null;
  const c = await deps.pool.connect();
  try {
    await c.query(
      write
        ? "BEGIN ISOLATION LEVEL REPEATABLE READ"
        : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    const current = await readCurrentActor(c, actor, write);
    for (const k of access) requirePermission(current.permissions, k);
    if (write) await c.query("SELECT lock_order_attribution_write_guard()");
    const snapshot = edition.gps;
    if (!edition.materialSync || !snapshot.direct || !snapshot.tracking)
      throw new HttpError(404, "order_group_disabled", "未启用物料追踪");

    const state = await readPersonalGroups(c, current.internalUserId);
    if (draft && draft.version !== state.version) conflict();
    const owners = await ownedContracts(c, write);
    // Resolve ownership across the *full* catalogue first. No guessed order,
    // group membership or query can turn an ambiguous link into a valid one.
    const visible = new Set(matchContracts(snapshot, owners).map((o) => o.id));
    const orders = owners
      .filter((o) => visible.has(o.id))
      .map(
        ({
          id,
          contract,
          style,
          factoryStyle,
          brand,
          status,
          quantity,
          due,
        }) => ({
          id,
          contract,
          style,
          factoryStyle,
          brand,
          status,
          quantity,
          contractDeliveryDate: due,
        }),
      );
    // ownedContracts is ordered by stable ID. A previously hidden member
    // becoming visible must not be mistaken for an intentional removal. Dates,
    // status and quantities are not identifiers and do not invalidate a draft.
    const scopeHash = digest(
      orders.map((o) => [o.id, o.contract, o.style, o.factoryStyle]),
    );
    for (const g of state.groups) g.ids = g.ids.filter((id) => visible.has(id));
    if (draft) {
      if (
        draft.scopeHash !== scopeHash ||
        draft.groups.some((g) => g.ids.some((id) => !visible.has(id)))
      )
        throw new HttpError(
          409,
          "order_group_members_changed",
          "订单范围已变更，请刷新后重新选择",
        );
      await savePersonalGroups(c, current.internalUserId, state, draft.groups);
      state.version++;
      state.groups = draft.groups;
      const latest = edition.gps;
      if (latest !== snapshot) {
        if (!latest.direct || !latest.tracking) conflict();
        const linked = matchContracts(latest, owners);
        if (
          linked.length !== visible.size ||
          linked.some((o) => !visible.has(o.id))
        )
          conflict();
      }
    }
    await c.query("COMMIT");
    sendJson(response, 200, {
      ownerId: current.userId,
      ...state,
      scopeHash,
      orders,
    });
    return true;
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    storeError(error);
  } finally {
    c.release();
  }
}

export async function selectedMembers(c: PoolClient, owner: string, groupId: string, version: string, rows: { id: string }[]) {
  const saved = await readPersonalGroups(c, owner);
  const selected = new Set(groupId.split(","));
  const ungrouped = groupId === "ungrouped";
  const groups = saved.groups.filter((g) => ungrouped || selected.has(g.id));
  if (String(saved.version) !== version || (!ungrouped && selected.size !== groups.length))
    throw new HttpError(409, "order_group_changed", "订单组已变更，请刷新后重新选择");
  const union = new Set(groups.flatMap((g) => g.ids));
  return ungrouped
    ? new Set(rows.map((o) => o.id).filter((k) => !union.has(k)))
    : union;
}
