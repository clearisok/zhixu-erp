import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import { validDateOnly } from "../ainuoke-source/sync-schedule.js";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { readArrivals } from "./batch-arrivals.js";
import { ownedContracts } from "./contract-scope.js";
import { readDecisions } from "./express-batches.js";
import {
  freightScopes,
  readFreight,
  type FreightMember,
} from "./freight-events.js";
import type { LocalEdition } from "./gps-routes.js";
import { matchContracts } from "./gps-view.js";
import { readShipmentActions } from "./shipment-actions.js";
import { readMerges, lockShipments } from "./shipment-merges.js";
import { shipmentView } from "./shipment-review.js";
import { freshCapture, today } from "./shipment-scope.js";
import { round } from "./tracking-values.js";

function invalid(message = "请选择有效的发票、到货日期和本次数量"): never {
  throw new HttpError(400, "invalid_freight", message);
}
function changed(
  message = "所选批次或已收数量有变化，请刷新后重新选择",
): never {
  throw new HttpError(409, "freight_changed", message);
}
function pair(v: unknown): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).length === 2
  );
}
function key(v: unknown): v is string {
  return typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
}
export async function routeFreight(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; allowedOrigins?: readonly string[] },
  edition: LocalEdition,
  actor: TrustedIdentity,
  p: URLSearchParams,
) {
  if (request.method !== "POST")
    throw new HttpError(405, "freight_method", "不支持该操作");
  const access = [
    "order.view",
    "style_progress.read",
    "style_progress.edit",
  ] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  assertMutationBoundary(request, deps.allowedOrigins ?? []);
  const input = await readJsonBody(request, 1024 * 1024);
  const { kind, day, tickets, lines } = input;
  if (
    p.size ||
    !validDateOnly(day) ||
    (kind !== "port" && kind !== "factory") ||
    !Array.isArray(tickets) ||
    !tickets.length ||
    tickets.length > 100 ||
    Object.keys(input).length !== (kind === "port" ? 3 : 4)
  )
    invalid();
  const chosen = new Map<string, string>();
  for (const t of tickets) {
    if (
      !pair(t) ||
      !key(t.group) ||
      chosen.has(t.group) ||
      typeof t.signature !== "string" ||
      !/^[a-f0-9]{64}$/.test(t.signature)
    )
      invalid();
    chosen.set(t.group, t.signature);
  }
  // No implicit "all". A stale tab cannot extend the selected range.
  const quantities = new Map<string, number>();
  if (kind === "factory") {
    if (chosen.size !== 1 || !Array.isArray(lines) || !lines.length) invalid();
    for (const l of lines) {
      if (
        !pair(l) ||
        !key(l.line) ||
        quantities.has(l.line) ||
        typeof l.amount !== "number" ||
        !Number.isFinite(l.amount) ||
        l.amount <= 0 ||
        round(l.amount) !== l.amount
      )
        invalid();
      quantities.set(l.line, l.amount);
    }
  }
  const c = await deps.pool.connect();
  try {
    await c.query("BEGIN");
    const current = await readCurrentActor(c, actor, true);
    for (const k of access) requirePermission(current.permissions, k);
    await c.query("SELECT lock_order_attribution_write_guard()");
    await lockShipments(c);
    const owners = await ownedContracts(c);
    const snapshot = edition.gps;
    if (!snapshot.direct || !snapshot.tracking)
      throw new HttpError(404, "freight_disabled", "未启用出运分配");
    const view = shipmentView(
      snapshot,
      owners,
      await readArrivals(c, true),
      await readMerges(c),
      await readShipmentActions(c),
      await readDecisions(c, true),
      await readFreight(c),
    );
    const { scopes } = freightScopes(
      view,
      matchContracts(view.snapshot, owners),
      current.userId,
      new Set(chosen.keys()),
    );
    const operation = randomUUID();
    let held = 0;
    for (const [group, signature] of chosen) {
      const scope = scopes.get(group);
      if (!scope || scope.option.signature !== signature) changed();
      const o = scope.option;
      let departed = kind === "port" ? o.earliest : "";
      if (day < departed || day > o.today || (o.port && day < o.port))
        invalid("日期不能早于出库或到港，也不能晚于今天");
      const members: FreightMember[] = [];
      if (kind === "port") {
        if (!o.canPort || (chosen.size > 1 && !o.batchPort))
          changed("只能勾选尚未登记到港、到厂的海运发票");
        for (const line of scope.lines.keys())
          members.push({ line, amount: 0, verified: false });
      } else {
        for (const [line, amount] of quantities) {
          const row = scope.lines.get(line);
          if (!row?.available || amount > row.remaining)
            changed("本次范围无效或超过剩余数量，请重新核对");
          if (day < row.departed) invalid("到厂日期不能早于所选明细的出库日");
          if (row.departed > departed) departed = row.departed;
          if (row.issue) held++;
          members.push({
            line,
            amount,
            verified: !row.issue,
            proof: scope.proofs.get(line),
          });
        }
      }
      const result = await c.query(
        `INSERT INTO cargo_freight_events(operation_id,group_key,kind,departed,happened,fingerprint,signature,members,captured_at,actor_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
        [
          operation,
          group,
          kind,
          departed,
          day,
          scope.fingerprint,
          signature,
          JSON.stringify(members),
          snapshot.capturedAt,
          current.internalUserId,
        ],
      );
      if (result.rowCount !== 1 || today() !== o.today) changed();
    }
    if (edition.gps !== snapshot || !freshCapture(snapshot)) changed();
    await c.query("COMMIT");
    sendJson(response, 200, { kind, day, groups: [...chosen.keys()], held });
    return true;
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}
