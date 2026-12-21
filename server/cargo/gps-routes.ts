import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import type { IdentityAuthority } from "../auth/identity-authority.js";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import { sendJson } from "../http/responses.js";
import { identityUuid } from "../sales-orders/identity-model.js";
import {
  effectiveOrderJoins,
  sourceOwnerSql,
} from "../sales-orders/effective-order-sql.js";
import type { GpsSnapshot } from "./gps-source.js";
import {
  gpsOverview,
  gpsDetail,
  gpsFilters,
  gpsMaterials,
  gpsSchedule,
  gpsShipment,
  matchContracts,
  type ContractLink,
} from "./gps-view.js";

export type LocalEdition = { gps: GpsSnapshot; weaveopsAt: string };
const prefix = "/api/v1/cargo/gps";
function bad(): never {
  throw new HttpError(400, "invalid_gps_request", "查询条件无效");
}
function missing(): never {
  throw new HttpError(404, "gps_not_found", "没有匹配的 Cargo-GPS 记录");
}
function checkQuery(p: URLSearchParams, allowed: string[]) {
  if (
    [...p.keys()].some((k) => !allowed.includes(k) || p.getAll(k).length !== 1)
  )
    bad();
}
function count(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  if (!/^(0|[1-9]\d{0,7})$/u.test(value) || Number(value) > max) bad();
  return Number(value);
}

// Re-resolve effective ownership and current grants on every call. Never
// identify by style, customer, substring, browser ID, or a stale mirror alone.
export async function routeGps(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; identityAuthority: IdentityAuthority },
  edition: LocalEdition,
) {
  const { pathname, searchParams: p } = new URL(
    request.url ?? "/",
    "http://localhost",
  );
  if (pathname !== prefix && !pathname.startsWith(prefix + "/")) return false;
  if (deps.identityAuthority.mode !== "session") missing();
  const actor = await deps.identityAuthority.resolve(request);
  if (!actor) throw new HttpError(401, "authentication_required", "需要登录");
  if (request.method !== "GET")
    throw new HttpError(405, "gps_read_only", "Cargo-GPS 来源记录仅供核对");
  const access = ["order.view", "style_progress.read"] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  const c = await deps.pool.connect();
  let rows: ContractLink[],
    schedule = false;
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const current = await readCurrentActor(c, actor);
    for (const k of access) requirePermission(current.permissions, k);
    schedule = [actor, current].every((a) =>
      a.permissions.includes("schedule.view"),
    );
    if (pathname === prefix + "/schedule") {
      requirePermission(actor.permissions, "schedule.view");
      requirePermission(current.permissions, "schedule.view");
    }
    rows = (
      await c.query<ContractLink>(`SELECT so.id::text id,l.sales_contract_no contract,l.external_id "sourceId"
    FROM sales_orders so ${effectiveOrderJoins(true)}
    JOIN sales_order_source_links l ON l.sales_order_id=${sourceOwnerSql(true)}
      AND l.source_system='ainuoke' AND l.source_entity_type='sales_contract'
    JOIN ainuoke_sales_order_contract_mirrors m ON m.sales_order_id=l.sales_order_id
      AND m.source_id=l.external_id AND m.sales_contract_no=l.sales_contract_no
    WHERE attribution.effective_order_id=so.id
      AND (so.creation_source='ainuoke' OR attribution.attribution_change_id IS NOT NULL)
    ORDER BY so.id,l.id`)
    ).rows;
    await c.query("COMMIT");
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
  const s = edition.gps,
    linked = matchContracts(s, rows);
  const id = p.get("orderId");
  if (id !== null && !identityUuid.test(id)) bad();
  const selected = id === null ? linked : linked.filter((o) => o.id === id);
  const resource = pathname.slice(prefix.length);
  if (resource === "") {
    checkQuery(p, []);
    sendJson(response, 200, {
      ...gpsOverview(s, linked),
      weaveopsAt: edition.weaveopsAt,
    });
  } else if (resource === "/schedule") {
    checkQuery(p, ["orderId"]);
    sendJson(response, 200, gpsSchedule(s, selected));
  } else if (resource === "/order") {
    checkQuery(p, ["orderId"]);
    if (!id) bad();
    if (!selected.length) missing();
    sendJson(response, 200, gpsDetail(s, selected[0], schedule));
  } else if (resource === "/shipment") {
    checkQuery(p, ["orderId", "group"]);
    const group = p.get("group") ?? "";
    if (!/^[a-f0-9]{32}$/u.test(group)) bad();
    const shipment = gpsShipment(s, selected, group);
    if (!shipment) missing();
    sendJson(response, 200, shipment);
  } else if (resource === "/materials") {
    checkQuery(p, ["orderId", "q", "filter", "limit", "offset"]);
    const filter = gpsFilters.find((v) => v === (p.get("filter") ?? "all"));
    const limit = count(p.get("limit"), 50, 200),
      offset = count(p.get("offset"), 0, 99999999);
    const q = p.get("q") ?? "";
    if (!filter || !limit || q.length > 160) bad();
    sendJson(
      response,
      200,
      gpsMaterials(s, selected, filter, q, offset, limit),
    );
  } else missing();
  return true;
}
