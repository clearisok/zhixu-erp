import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool, PoolClient } from "pg";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { readArrivals } from "./batch-arrivals.js";
import { ownedContracts } from "./contract-scope.js";
import type { LocalEdition } from "./gps-routes.js";
import { readFreight } from "./freight-events.js";
import { prepareDecision } from "./shipment-decisions.js";
import { readDecisions } from "./express-batches.js";
import { readShipmentActions } from "./shipment-actions.js";
import { lockShipments, readMerges } from "./shipment-merges.js";
import { shipmentReview, shipmentView } from "./shipment-review.js";

function conflict(): never {
  throw new HttpError(
    409,
    "shipment_action_changed",
    "批次或出库情况已变更，请刷新后重新核对",
  );
}

async function appendDecision(
  c: PoolClient,
  p: NonNullable<ReturnType<typeof prepareDecision>>,
  line: unknown,
  choice: unknown,
  waybill: string | null,
  signature: string,
  actor: string,
  capturedAt: string,
) {
  const result = await c.query(
    `INSERT INTO cargo_shipment_decisions
      (group_key, line_id, basis, choice, waybill, document_key, member_ids, facts, signature, captured_at, actor_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
    [
      p.detail.group,
      line,
      waybill ? p.fingerprint : p.basis,
      choice,
      waybill,
      waybill ? p.documentKey : null,
      waybill ? JSON.stringify(p.members.map((m) => m.line)) : null,
      JSON.stringify(waybill ? { ...p.facts, members: p.members } : p.facts),
      signature,
      capturedAt,
      actor,
    ],
  );
  if (result.rowCount !== 1) {
    if (waybill)
      throw new HttpError(
        409,
        "duplicate_waybill",
        "运单或原单已成批，请核对后刷新",
      );
    conflict();
  }
}

export async function routeShipmentAction(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; allowedOrigins?: readonly string[] },
  edition: LocalEdition,
  actor: TrustedIdentity,
  p: URLSearchParams,
  decide = false,
) {
  if (request.method !== "POST")
    throw new HttpError(405, "shipment_action_method", "不支持该操作");
  const access = [
    "order.view",
    "style_progress.read",
    "style_progress.edit",
  ] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  assertMutationBoundary(request, deps.allowedOrigins ?? []);
  const input = await readJsonBody(request, 2048);
  const { group, line, action, signature, choice } = input;
  const express = decide && choice === "express";
  const waybill =
    express && typeof input.waybill === "string"
      ? input.waybill.normalize("NFKC").trim().toUpperCase()
      : null;
  const validLine = typeof line === "string" && /^[a-f0-9]{32}$/.test(line);
  if (
    p.size ||
    Object.keys(input).length !== (express ? 5 : 4) ||
    typeof group !== "string" ||
    !/^[a-f0-9]{32}$/.test(group) ||
    (decide
      ? (!validLine && line !== null) ||
        typeof choice !== "string" ||
        (express && (!waybill || !/^[A-Z0-9][A-Z0-9._/-]{0,63}$/.test(waybill)))
      : !validLine || (action !== "remove" && action !== "restore")) ||
    typeof signature !== "string" ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    throw new HttpError(
      400,
      "invalid_shipment_action",
      "批次、物料明细或操作无效",
    );

  const c = await deps.pool.connect();
  try {
    await c.query("BEGIN");
    const current = await readCurrentActor(c, actor, true);
    for (const k of access) requirePermission(current.permissions, k);
    // The same lock order as arrivals and invoice merges. Resolve the whole
    // group again under those locks, never relying on a filtered client view.
    await c.query("SELECT lock_order_attribution_write_guard()");
    await lockShipments(c);
    const snapshot = edition.gps;
    if (!snapshot.direct)
      throw new HttpError(404, "shipment_actions_disabled", "未启用艾诺科出运");
    const owners = await ownedContracts(c);
    const view = shipmentView(
      snapshot,
      owners,
      await readArrivals(c, decide),
      await readMerges(c),
      await readShipmentActions(c),
      await readDecisions(c, !decide),
      await readFreight(c),
    );
    if (decide) {
      const prepared = prepareDecision(view, owners, group, current.userId);
      if (
        !prepared ||
        prepared.decision.token !== signature ||
        edition.gps !== snapshot
      )
        conflict();
      const target = prepared.decision.targets.find((t) => t.line === line);
      if (
        !target ||
        target.selected === choice ||
        !target.choices.some((o) => o.value === choice)
      )
        conflict();
      await appendDecision(
        c,
        prepared,
        line,
        choice,
        waybill,
        signature,
        current.internalUserId,
        snapshot.capturedAt,
      );
      if (edition.gps !== snapshot) conflict();
      await c.query("COMMIT");
      sendJson(response, 200, { group, line, choice });
      return true;
    }
    const review = shipmentReview(view, group, current.userId);
    if (!review || signature !== review.signature) conflict();
    const member = review.lines.find((row) => row.id === line);
    if (typeof line !== "string") conflict();
    const basis = view.bases.get(line);
    if (
      !member ||
      member.action !== action ||
      !basis ||
      edition.gps !== snapshot
    )
      conflict();
    // Prior decisions already have immutable rows. Copy only the line
    // evidence reviewed for this decision, without duplicating its history.
    const result = await c.query(
      `INSERT INTO cargo_shipment_actions
         (group_key,line_id,basis,action,signature,member,captured_at,actor_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [
        group,
        line,
        basis,
        action,
        signature,
        JSON.stringify({ ...member, history: undefined }),
        snapshot.capturedAt,
        current.internalUserId,
      ],
    );
    if (result.rowCount !== 1 || edition.gps !== snapshot) conflict();
    await c.query("COMMIT");
    sendJson(response, 200, { group, line, action });
    return true;
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}
