import { recordDecision } from "./change-store.js";
import { readMaterialColors } from "./material-colors.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool, PoolClient } from "pg";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { identityUuid } from "../sales-orders/identity-model.js";
import { digest } from "./demand-exceptions.js";
import { ownedContracts } from "./contract-scope.js";
import { matchContracts } from "./gps-view.js";
import type { LocalEdition } from "./gps-routes.js";
import { usesSpoolSpec } from "./demand-contract.js";
import type {
  DemandBody,
  DemandPanel,
  DemandSettings,
} from "./demand-contract.js";
import {
  decision,
  demandView,
  unitSuggestions,
  ruleKey,
} from "./demand-model.js";
import {
  readDecisions,
  readHistory,
  readUnits,
  saveDecision,
  saveUnit,
} from "./demand-store.js";

function invalid(): never {
  throw new HttpError(400, "invalid_demand", "无效的需求或换算参数");
}
function unavailable(): never {
  throw new HttpError(404, "demand_unavailable", "没有匹配的物料");
}
function stale(): never {
  throw new HttpError(
    409,
    "demand_changed",
    "物料、需求或确认记录已变化，请刷新后重新核对",
  );
}
const hex = (s: unknown) => typeof s === "string" && /^[a-f0-9]{64}$/u.test(s);
const version = (n: number) =>
  Number.isSafeInteger(n) && n >= 0 && n < 2147483647;
function shape(x: unknown, fields: string) {
  if (
    !x ||
    typeof x !== "object" ||
    Array.isArray(x) ||
    Object.keys(x).sort().join(",") !== fields.split(" ").sort().join(",")
  )
    invalid();
}
function command(input: unknown) {
  const b = input as DemandBody;
  if ("unit" in b) {
    shape(b, "unit");
    const u = b.unit;
    shape(u, "kind name from to factor version");
    if (
      !["面料", "辅料"].includes(u.kind) ||
      !version(u.version) ||
      u.from === u.to ||
      [u.name, u.from, u.to].some(
        (s, i) =>
          typeof s !== "string" ||
          !s ||
          s.trim() !== s ||
          s.length > (i ? 64 : 200),
      ) ||
      (u.factor !== null &&
        (!Number.isFinite(u.factor) ||
          u.factor <= 0 ||
          u.factor > 1e9 ||
          Number(u.factor.toFixed(8)) !== u.factor))
    )
      invalid();
  } else {
    shape(b, "changes");
    if (
      !Array.isArray(b.changes) ||
      !b.changes.length ||
      b.changes.length > 100
    )
      invalid();
    for (const x of b.changes) {
      shape(x, "orderId key fingerprint version selection");
      if (
        typeof x.orderId !== "string" ||
        !identityUuid.test(x.orderId) ||
        !hex(x.key) ||
        !hex(x.fingerprint) ||
        !version(x.version) ||
        !x.selection
      )
        invalid();
      const s = x.selection;
      if (s.kind === "purchase" || s.kind === "undo") shape(s, "kind");
      else if (s.kind === "lines") {
        shape(s, "kind ids");
        if (
          !Array.isArray(s.ids) ||
          !s.ids.length ||
          s.ids.length > 200 ||
          s.ids.some(
            (id) => typeof id !== "string" || !id || id.length > 100,
          ) ||
          new Set(s.ids).size !== s.ids.length
        )
          invalid();
      } else invalid();
    }
    if (
      new Set(b.changes.map((x) => x.key)).size !== b.changes.length ||
      new Set(b.changes.map((x) => x.orderId)).size !== 1 ||
      (b.changes.length > 1 &&
        b.changes.some((x) => x.selection.kind === "undo"))
    )
      invalid();
  }
  return b;
}

export async function readDemandView(c: PoolClient, ids: string[], includeColors = false) {
  const decisions = await readDecisions(c, ids);
  const units = await readUnits(c);
  const colors = includeColors ? await readMaterialColors(c, ids) : undefined;
  return {
    ...demandView(decisions, units, colors),
    // Include undo/reconfirmation and same-value changes to unit conversions.
    revision: () =>
      digest([
        decisions.map((d) => [d.orderId, d.key, d.version]),
        units.map((u) => [ruleKey(u), u.version]),
        ...(colors ? [[...colors]] : []),
      ]),
  };
}

export async function routeDemand(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; allowedOrigins?: readonly string[] },
  edition: LocalEdition,
  actor: TrustedIdentity,
  p: URLSearchParams,
) {
  const write = request.method === "POST";
  if (!write && request.method !== "GET")
    throw new HttpError(405, "demand_method", "不支持该操作");
  if (!edition.materialSync || !edition.gps.direct || !edition.gps.tracking)
    unavailable();
  const access = ["order.view", "style_progress.read"] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  if (write) assertMutationBoundary(request, deps.allowedOrigins ?? []);
  const body = write ? command(await readJsonBody(request, 128 * 1024)) : null;
  const orderId =
    body && "changes" in body ? body.changes[0].orderId : p.get("orderId");
  const key = p.get("key");
  if (
    write
      ? p.size !== 0
      : p.size !== 0 &&
        (p.size !== 2 || !orderId || !identityUuid.test(orderId) || !hex(key))
  )
    invalid();
  const c = await deps.pool.connect();
  try {
    await c.query(
      write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    const current = await readCurrentActor(c, actor, write);
    const edit = orderId
      ? (["style_progress.edit"] as const)
      : (["style_progress.edit", "style_progress.settings.edit"] as const);
    const actors = [actor, current];
    for (const k of access) requirePermission(current.permissions, k);
    const canViewHistory = actors.every((a) =>
      a.permissions.includes("style_progress.view_history"),
    );
    const canEdit = actors.every((a) =>
      edit.every((k) => a.permissions.includes(k)),
    );
    if (write) {
      for (const a of actors)
        for (const k of edit) requirePermission(a.permissions, k);
      await c.query("SELECT lock_order_attribution_write_guard()");
      // Re-evaluate conversions and all peers after the last writer committed.
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('next-material-demand',0))",
      );
    }
    const owners = await ownedContracts(c, write);
    const rules = await readUnits(c);
    const records = orderId ? await readDecisions(c, [orderId]) : [];
    const snapshot = edition.gps;
    if (!snapshot.direct || !snapshot.tracking) unavailable();
    const linked = matchContracts(snapshot, owners);
    let result: DemandPanel | DemandSettings | { ok: true };
    if (!orderId) {
      const suggestions = unitSuggestions(
        linked.flatMap((o) => o.tracks),
        rules,
      );
      if (body && "unit" in body) {
        const u = body.unit;
        if (usesSpoolSpec(u.name, u.from, u.to)) invalid();
        const old = suggestions.find((v) => ruleKey(v) === ruleKey(u));
        if (!old || old.version !== u.version) stale();
        if (old.factor === u.factor) invalid();
        await saveUnit(c, current.internalUserId, u);
        result = { ok: true };
      } else {
        const active = new Set(linked.map((o) => o.id));
        const history = canViewHistory
          ? (await readHistory(c)).filter((v) => active.has(v.orderId))
          : [];
        result = { rules: suggestions, history, canEdit, canViewHistory };
      }
    } else {
      const order = linked.find((o) => o.id === orderId);
      if (!order) unavailable();
      const view = demandView(records, rules);
      const entries = order.tracks.flatMap((t) => view.items(t, orderId) ?? []);
      function find(id: string) {
        const matches = entries.filter((v) => v.row.key === id);
        if (matches.length !== 1) return write ? stale() : unavailable();
        return matches[0];
      }
      if (body && "changes" in body) {
        const style = find(body.changes[0].key).row.style;
        for (const [i, x] of body.changes.entries()) {
          const entry = find(x.key),
            r = entry.row;
          if (
            r.fingerprint !== x.fingerprint ||
            r.version !== x.version ||
            (i > 0 && r.saved)
          )
            stale();
          if (
            r.style !== style ||
            (body.changes.length > 1 && entry.material.kind !== "面料")
          )
            invalid();
          const value = decision(entry, x.selection);
          await saveDecision(c, current.internalUserId, {
            orderId,
            key: r.key,
            version: r.version,
            value,
          });
          if (edition.changes)
            await recordDecision(c, edition.changes.binding, order.tracks[0].sourceId, entry.material, r, value);
        }
        result = { ok: true };
      } else {
        const { row, material } = find(key!);
        const peers = entries
          .filter(
            (v) =>
              material.kind === "面料" &&
              v.row.style === row.style &&
              v.row.key !== row.key &&
              v.material.kind === "面料" &&
              v.row.status !== "overseas",
          )
          .map((v) => v.row);
        result = {
          row,
          peers,
          canEdit,
          canViewHistory,
          history: canViewHistory ? await readHistory(c, orderId, row.key) : [],
        };
      }
    }
    if (write && edition.gps !== snapshot) stale();
    await c.query("COMMIT");
    sendJson(response, 200, result);
    return true;
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}
