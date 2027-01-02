import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool, PoolClient } from "pg";
import { validDateOnly } from "../ainuoke-source/sync-schedule.js";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { ownedContracts } from "./contract-scope.js";
import { digest } from "./demand-exceptions.js";
import type { LocalEdition } from "./gps-routes.js";
import type { GpsSnapshot, GpsTrack } from "./gps-source.js";
import { matchContracts } from "./gps-view.js";
import { materialsByTrack } from "./tracking-index.js";

import {
  batches,
  evidence,
  freshCapture,
  today,
  type Linked,
  type Line,
  type Receipt,
} from "./shipment-scope.js";
import { readMerges, lockShipments } from "./shipment-merges.js";
import { readFreight } from "./freight-events.js";
import { readDecisions } from "./express-batches.js";
import { readShipmentActions } from "./shipment-actions.js";
import { shipmentView } from "./shipment-review.js";

export type ArrivalOptions = Record<
  string,
  { reason: string } | { signature: string; today: string }
>;

export async function readArrivals(c: PoolClient, withScope = false) {
  return (
    await c.query<Receipt>(
      withScope
        ? "SELECT group_key, fingerprint, arrived::text, line_ids FROM cargo_batch_arrivals JOIN cargo_arrival_scope USING (group_key)"
        : "SELECT group_key, fingerprint, arrived::text FROM cargo_batch_arrivals",
    )
  ).rows;
}
export function blocked(s: GpsSnapshot, lines: Line[], day: string, existing = false) {
  if (s.incompleteBatches?.has(lines[0].batch.group)) return "合同范围待核";
  if (lines.some((l) => !l.owner || l.track.failed || !l.track.active))
    return "合同范围待核";
  if (lines.some(l => l.batch.expressConflict)) return "快递归属待复核";
  if (!existing && lines.some((l) => l.batch.mergeConflict))
    return "归并待复核";
  if (lines.some(({ batch: b }) => b.unresolved || (!b.invoice && !b.independentWaybill))) return "待归批";
  if (lines.some(({ batch: b }) => b.arrived || b.undated)) return "已记到厂";
  if (
    lines.some(
      ({ batch: b }) => !b.issueDay || !b.day || b.day > day || b.day > s.day,
    )
  )
    return "尚未全部出库";
  if (lines.some(({ batch: b }) => b.review)) return "批次待复核";
  return lines.find((l) => l.receiptIssue)?.receiptIssue ?? "";
}
const signature = (s: GpsSnapshot, key: string, hash: string, userId: string, lines: Line[]) =>
  digest([s.capturedAt, key, hash, userId, lines.find(l => l.batch.check?.revision)?.batch.check?.revision]);

// Request-local projections only. Never mutate the shared direct snapshot or
// the material index, including when a later sync changes a confirmed group.
export function applyArrivals(
  s: GpsSnapshot,
  linked: Linked,
  receipts: Receipt[],
  editor?: string,
  projected?: Map<GpsTrack, GpsTrack>,
) {
  const options: ArrivalOptions = {};
  if (!s.direct) return options;
  const saved = new Map(receipts.map((r) => [r.group_key, r]));
  const applied = new Map<string, string>();
  const day = today();
  for (const [key, lines] of batches(s, linked, () => true)) {
    if (!lines.some((l) => l.owner)) continue;
    const first = lines[0].batch;
    if (first.arrived || first.undated || (first.unresolved && !first.expressConflict)) continue;
    const receipt = saved.get(key);
    const reason = blocked(s, lines, day, !!receipt);
    if (reason) {
      if (receipt || (!first.check?.phase && lines.some((l) => l.receiptIssue))) applied.set(key, "");
      if (editor) options[key] = { reason };
      continue;
    }
    if (receipt) {
      const { fingerprint, previous, legacy } = evidence(lines);
      if (receipt.fingerprint === fingerprint || receipt.fingerprint === previous())
        applied.set(key, receipt.arrived);
      else {
        applied.set(key, "");
        if (editor)
          options[key] = {
            reason:
              receipt.fingerprint === legacy()
                ? "历史登记缺少物料依据，待复核"
                : "已登记，批次有变",
          };
      }
    } else if (editor)
      options[key] = {
        signature: signature(s, key, evidence(lines).fingerprint, editor, lines),
        today: day,
      };
  }
  if (!applied.size) return options;
  function project(track: GpsTrack) {
    if (!track.items.some((d) => d.batches.some((b) => applied.has(b.group))))
      return track;
    const copy = {
      ...track,
      items: track.items.map((d) => ({
        ...d,
        batches: d.batches.map((b) => {
          const arrived = applied.get(b.group);
          return arrived === undefined
            ? b
            : arrived
              ? { ...b, arrived, arrivalSource: "manual" as const }
              : { ...b, review: true };
        }),
      })),
    };
    const materials = materialsByTrack.get(track);
    if (materials)
      materialsByTrack.set(
        copy,
        materials.map((m) => ({
          ...m,
          b: m.b.map((b) => {
            const arr = applied.get(b.group);
            return arr === undefined
              ? b
              : arr
                ? { ...b, arr, src: "manual" }
                : { ...b, review: true };
          }),
        })),
      );
    projected?.set(track, copy);
    return copy;
  }
  for (const o of linked) o.tracks = o.tracks.map(project);
  return options;
}

function conflict(): never {
  throw new HttpError(409, "arrival_changed", "批次已变更或已登记，请重新核对");
}
export async function routeArrival(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; allowedOrigins?: readonly string[] },
  edition: LocalEdition,
  actor: TrustedIdentity,
  p: URLSearchParams,
) {
  if (request.method !== "POST")
    throw new HttpError(405, "arrival_method", "不支持该操作");
  const access = [
    "order.view",
    "style_progress.read",
    "style_progress.edit",
  ] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  assertMutationBoundary(request, deps.allowedOrigins ?? []);
  const input = await readJsonBody(request, 2048);
  const { group, signature: token, arrived } = input;
  if (
    p.size ||
    Object.keys(input).length !== 3 ||
    typeof group !== "string" ||
    !/^[a-f0-9]{32}$/.test(group) ||
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token) ||
    !validDateOnly(arrived)
  )
    throw new HttpError(400, "invalid_arrival", "批次或到厂日无效");
  const c = await deps.pool.connect();
  try {
    await c.query("BEGIN");
    const current = await readCurrentActor(c, actor, true);
    for (const k of access) requirePermission(current.permissions, k);
    await c.query("SELECT lock_order_attribution_write_guard()");
    await lockShipments(c);
    const owners = await ownedContracts(c);
    const snapshot = edition.gps;
    if (!snapshot.direct)
      throw new HttpError(404, "arrival_disabled", "未启用艾诺科出运");
    const { snapshot: s, freightGroups, signedLines } = shipmentView(
      snapshot,
      owners,
      await readArrivals(c,true),
      await readMerges(c),
      await readShipmentActions(c),
      await readDecisions(c, true),
      await readFreight(c),
    );
    const lines = batches(s, matchContracts(s, owners), (k) => k === group).get(
      group,
    );
    const day = today();
    if (!lines || freightGroups.has(group) || lines.some(l=>signedLines.has(l.batch.id)) || !freshCapture(s) || blocked(s, lines, day)) conflict();
    const { members, fingerprint } = evidence(lines);
    if (signature(s, group, fingerprint, current.userId, lines) !== token) conflict();
    const departed = lines[0].batch.day!;
    if (arrived < departed || arrived > day)
      throw new HttpError(
        400,
        "invalid_arrival_day",
        "到厂日须在最晚出库日和今天之间",
      );
    const result = await c.query(
      `INSERT INTO cargo_batch_arrivals(group_key,fingerprint,members,captured_at,departed,arrived,actor_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
      [
        group,
        fingerprint,
        JSON.stringify(members),
        s.capturedAt,
        departed,
        arrived,
        current.internalUserId,
      ],
    );
    if (result.rowCount !== 1 || edition.gps !== snapshot) conflict();
    await c.query("COMMIT");
    sendJson(response, 200, { group, arrived });
    return true;
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}
