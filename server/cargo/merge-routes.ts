import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { readArrivals } from "./batch-arrivals.js";
import { readFreight } from "./freight-events.js";
import { readDecisions } from "./express-batches.js";
import { readShipmentActions } from "./shipment-actions.js";
import { shipmentView } from "./shipment-review.js";
import { ownedContracts } from "./contract-scope.js";
import { invoiceNumber } from "./direct-freight.js";
import { digest } from "./demand-exceptions.js";
import type { LocalEdition } from "./gps-routes.js";
import { gpsShipment, matchContracts } from "./gps-view.js";
import { batches, evidence, freshCapture } from "./shipment-scope.js";
import {
  complete,
  joinInvoice,
  lockShipments,
  mergeHash,
  readMerges,
  type Merge,
} from "./shipment-merges.js";

function conflict(message = "批次或到厂信息已变更，请刷新后重新核对"): never {
  throw new HttpError(409, "shipment_merge_changed", message);
}
function prepare(
  view: ReturnType<typeof shipmentView>,
  owners: Awaited<ReturnType<typeof ownedContracts>>,
  group: string,
  invoice: string,
  user: string,
) {
  const { snapshot: s, receipts } = view;
  const linked = matchContracts(s, owners);
  const groups = batches(s, linked, () => true);
  const source = groups.get(group);
  if (
    !source ||
    source.some(
      ({ batch: b }) =>
        b.unresolved !== "pending" || b.invoice || b.arrived || b.undated,
    )
  )
    conflict();
  if (source.some(l => l.batch.check?.removedCount)) conflict("请先恢复已移出的物料再归并");
  if (!complete(s, group, source))
    conflict("原单范围或出库日期待核，无法整组归并");
  const matches = [...groups.entries()].filter(([, lines]) =>
    lines.some(
      ({ batch: b }) =>
        !b.expressByDay &&
        !b.unresolved &&
        b.invoice &&
        (b.invoice === invoice ||
          (b.originals?.includes(invoice) &&
            invoiceNumber(invoice) === b.invoice)),
    ),
  );
  if (matches.length !== 1)
    conflict("未匹配到唯一可用发票，请核对主号或完整原号");
  const [key, target] = matches[0];
  if (view.freightGroups.has(group) || view.freightGroups.has(key)) conflict("已有到货登记，不能更改整票范围");
  if (target.some(l => l.batch.check?.removedCount)) conflict("请先恢复已移出的物料再归并");
  const first = target[0].batch;
  if (
    !complete(s, key, target) ||
    !first.eta ||
    target.some(
      ({ batch: b }) =>
        b.review ||
        b.undated ||
        b.invoice !== first.invoice ||
        b.arrived !== first.arrived ||
        b.arrivalSource !== first.arrivalSource ||
        b.eta !== first.eta ||
        b.expressByDay,
    )
  )
    conflict("目标发票范围、时效或到厂信息待核，无法归并");
  const receipt = receipts.find((r) => r.group_key === key);
  if (
    receipt &&
    ((receipt.fingerprint !== evidence(target).fingerprint &&
      receipt.fingerprint !== evidence(target).previous()) || first.arrived)
  )
    conflict("目标票已有登记且批次有变，请先复核");
  const arrived = receipt?.arrived ?? first.arrived;
  const basis = receipt ? "manual" : (first.arrivalSource ?? null);
  const joined = joinInvoice(target, source, group);
  const day = joined[0].batch.day;
  if (!day || first.eta < day || (arrived && arrived < day))
    conflict("目标票预计或实际到厂日早于最晚出库日，不能归并");
  const record: Merge = {
    source_key: group,
    target_key: key,
    invoice: first.invoice,
    source_hash: mergeHash(source, true),
    before_hash: mergeHash(target),
    after_hash: mergeHash(joined),
    before_count: target.length,
    eta: first.eta,
    arrived,
    basis,
  };
  const sourceItems = gpsShipment(s, linked, group)!;
  const targetItems = gpsShipment(s, linked, key)!;
  const preview = {
    source: sourceItems,
    target: targetItems,
    invoice: first.invoice,
    eta: first.eta,
    arrived,
    basis,
    contracts: new Set(joined.map((l) => l.owner)).size,
    lines: joined.length,
    signature: digest([
      s.capturedAt,
      user,
      invoice,
      record,
      source.find(l => l.batch.check?.revision)?.batch.check?.revision,
      target.find(l => l.batch.check?.revision)?.batch.check?.revision,
      sourceItems.lines.map((l) => l.style),
      targetItems.lines.map((l) => l.style),
    ]),
  };
  return { record, preview, members: evidence(source).members };
}
export type MergePreview = ReturnType<typeof prepare>["preview"];

export async function routeMerge(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; allowedOrigins?: readonly string[] },
  edition: LocalEdition,
  actor: TrustedIdentity,
  p: URLSearchParams,
  previewOnly: boolean,
) {
  if (request.method !== "POST")
    throw new HttpError(405, "merge_method", "不支持该操作");
  const access = [
    "order.view",
    "style_progress.read",
    "style_progress.edit",
  ] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  assertMutationBoundary(request, deps.allowedOrigins ?? []);
  const input = await readJsonBody(request, 4096);
  const { group, invoice, capturedAt, signature } = input;
  if (
    p.size ||
    Object.keys(input).length !== (previewOnly ? 3 : 4) ||
    typeof group !== "string" ||
    !/^[0-9a-f]{32}$/.test(group) ||
    typeof invoice !== "string" ||
    !invoice.trim() ||
    invoice.length > 256 ||
    typeof capturedAt !== "string" ||
    (!previewOnly &&
      (typeof signature !== "string" || !/^[0-9a-f]{64}$/.test(signature)))
  )
    throw new HttpError(
      400,
      "invalid_merge",
      "请输入有效的发票号并重新核对原单",
    );
  const c = await deps.pool.connect();
  try {
    await c.query(
      previewOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN",
    );
    const current = await readCurrentActor(c, actor, !previewOnly);
    for (const k of access) requirePermission(current.permissions, k);
    if (!previewOnly) {
      await c.query("SELECT lock_order_attribution_write_guard()");
      await lockShipments(c);
    }
    const owners = await ownedContracts(c);
    const snapshot = edition.gps;
    if (!snapshot.direct || !freshCapture(snapshot) || snapshot.capturedAt !== capturedAt) conflict();
    const view = shipmentView(
      snapshot,
      owners,
      await readArrivals(c),
      await readMerges(c),
      await readShipmentActions(c),
      await readDecisions(c, true),
      await readFreight(c),
    );
    const {
      record: r,
      preview,
      members,
    } = prepare(view, owners, group, invoice.trim(), current.userId);
    if (!previewOnly) {
      if (signature !== preview.signature) conflict();
      const saved = await c.query(
        `INSERT INTO cargo_shipment_merges
        (source_key,target_key,invoice,source_hash,before_hash,after_hash,before_count,members,eta,arrived,basis,captured_at,actor_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT DO NOTHING`,
        [
          group,
          r.target_key,
          r.invoice,
          r.source_hash,
          r.before_hash,
          r.after_hash,
          r.before_count,
          JSON.stringify(members),
          r.eta,
          r.arrived,
          r.basis,
          capturedAt,
          current.internalUserId,
        ],
      );
      if (saved.rowCount !== 1) conflict();
    }
    if (edition.gps !== snapshot) conflict();
    await c.query("COMMIT");
    sendJson(
      response,
      200,
      previewOnly ? preview : { group: r.target_key, invoice: r.invoice },
    );
    return true;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
