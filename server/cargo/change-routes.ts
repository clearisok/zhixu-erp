import { createHmac, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool, PoolClient } from "pg";
import { beijingDate } from "../ainuoke-source/sync-schedule.js";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { identityUuid } from "../sales-orders/identity-model.js";
import {
  changeFields,
  type ChangePage,
  type MaterialNotes,
} from "./change-contract.js";
import { anchorFor } from "./change-facts.js";
import { summarize, type VisibleEvent } from "./change-page.js";
import { ownedContracts } from "./contract-scope.js";
import { digest } from "./demand-exceptions.js";
import { readDemandView } from "./demand-routes.js";
import { followQuery } from "./follow-page.js";
import type { LocalEdition } from "./gps-routes.js";
import { matchContracts } from "./gps-view.js";
import { selectedMembers } from "./order-groups.js";
import { matches, normalize } from "./tracking-page.js";
import type { Material } from "./tracking-values.js";

const hex = /^[a-f0-9]{64}$/;
const secret = randomBytes(32);
const ticket = (scope: string, ids: string[]) =>
  createHmac("sha256", secret)
    .update(JSON.stringify([scope, ids]))
    .digest("hex");
function invalid(): never {
  throw new HttpError(400, "invalid_change", "物料变更请求无效");
}
function stale(): never {
  throw new HttpError(409, "change_stale", "记录已变化，请刷新后重试");
}
function missing(): never {
  throw new HttpError(404, "change_missing", "没有可查看的物料记录");
}
function unavailable(): never {
  throw new HttpError(
    503,
    "history_unavailable",
    "物料历史暂不可用，请稍后重试",
  );
}
function fields(o: unknown, names: string[]) {
  if (
    !o ||
    typeof o !== "object" ||
    Array.isArray(o) ||
    Object.keys(o).sort().join(",") !== names.sort().join(",")
  )
    invalid();
}
const append = "style_progress.note.append";
const permissions = [
  "order.view",
  "style_progress.read",
  "style_progress.view_history",
] as const;
type Body = {
  ownerId: string;
  anchor: string;
  requestId: string;
  body: string;
  ids: string[];
  pageIds: string[];
  token: string;
};
type Target = {
  order: string;
  contract: string;
  sourceId: string;
  anchor: string;
};
async function notes(
  c: PoolClient,
  binding: string,
  user: TrustedIdentity,
  t: Target,
  canWrite: boolean,
  command?: Body,
): Promise<MaterialNotes> {
  const args = [binding, t.order, t.sourceId, t.contract, t.anchor];
  if (command) {
    fields(command, ["ownerId", "anchor", "requestId", "body"]);
    if (command.anchor !== t.anchor) stale();
    if (
      typeof command.requestId !== "string" ||
      !identityUuid.test(command.requestId) ||
      typeof command.body !== "string" ||
      !command.body.trim() ||
      [...command.body].length > 240 ||
      /[\p{Cc}\p{Cs}]/u.test(command.body.replaceAll("\n", ""))
    )
      invalid();
    const values = [
      ...args,
      user.internalUserId,
      command.requestId,
      command.body.trim(),
    ];
    const result = await c.query(
      `INSERT INTO material_follow_notes(binding,sales_order_id,source_id,contract,anchor,actor_id,request_id,body)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(actor_id,request_id) DO NOTHING`,
      values,
    );
    if (
      !result.rowCount &&
      !(
        await c.query(
          `SELECT 1 FROM material_follow_notes WHERE binding=$1 AND sales_order_id=$2 AND source_id=$3 AND contract=$4 AND anchor=$5 AND actor_id=$6 AND request_id=$7 AND body=$8`,
          values,
        )
      ).rowCount
    )
      stale();
  }
  const { rows } = await c.query(
    `SELECT n.id,n.body,u.display_name AS "by", n.created_at AS at FROM material_follow_notes n JOIN app_users u ON u.id=n.actor_id
 WHERE binding=$1 AND sales_order_id=$2 AND source_id=$3 AND contract=$4 AND anchor=$5 ORDER BY n.created_at DESC,n.id`,
    args,
  );
  return { ownerId: user.userId, anchor: t.anchor, canWrite, notes: rows };
}

function parse(p: URLSearchParams, isNotes: boolean) {
  const names = [
    "orderId",
    "orderGroupId",
    "orderGroupVersion",
    ...(isNotes
      ? ["key", "eventId"]
      : [
          "batch",
          "q",
          "review",
          "overseas",
          "range",
          "supplier",
          "field",
          "risk",
          "page",
          "version",
          "badge",
        ]),
  ];
  for (const k of p.keys())
    if (!names.includes(k) || p.getAll(k).length !== 1) invalid();
  const group = p.get("orderGroupId"),
    version = p.get("orderGroupVersion"),
    id = p.get("orderId");
  if (id !== null && !identityUuid.test(id)) invalid();
  if (group !== null || version !== null) {
    if (
      id ||
      !group ||
      !version ||
      !/^\d+$/.test(version) ||
      (group !== "ungrouped" &&
        group.split(",").some((k) => !identityUuid.test(k)))
    )
      invalid();
  }
  if (
    (p.get("q") ?? "").length > 160 ||
    (p.get("supplier") ?? "").length > 300 ||
    (p.has("field") && !changeFields.some((x) => x === p.get("field"))) ||
    ["review", "overseas", "badge", "risk"].some(
      (k) => p.has(k) && !["0", "1"].includes(p.get(k)!),
    ) ||
    !["unread", "today"].includes(p.get("range") ?? "unread")
  )
    invalid();
  const query = new URLSearchParams(p);
  query.set("follow", "supplier");
  return followQuery(query);
}
async function execute(
  c: PoolClient,
  edition: LocalEdition,
  user: TrustedIdentity,
  canWrite: boolean,
  p: URLSearchParams,
  path: string,
  command?: Body,
) {
  const snapshot = edition.gps,
    history = edition.changes;
  if (
    !history ||
    !edition.materialSync ||
    !snapshot.direct ||
    !snapshot.tracking
  )
    missing();
  const { binding } = history;
  const isNotes = path === "material-notes",
    mark = path === "material-changes/read";
  const q = parse(p, isNotes);
  const owners = await ownedContracts(c, !!command);
  const members = q.orderGroupId
    ? await selectedMembers(
        c,
        user.internalUserId,
        q.orderGroupId,
        q.orderGroupVersion!,
        owners,
      )
    : undefined;
  const linked = matchContracts(snapshot, owners).filter(
    (o) =>
      (!q.orderId || o.id === q.orderId) && (!members || members.has(o.id)),
  );
  const ids = linked.map((o) => o.id);
  const byId = new Map(owners.map((o) => [o.id, o]));
  const view = await readDemandView(c, ids);
  const targets = new Map<string, { m: Material; t: Target }>();
  const byKey = new Map<string, Target[]>();
  for (const o of linked)
    for (const track of o.tracks)
      for (const m of view.project(track, o.id) ?? []) {
        const anchor = anchorFor(track.sourceId, m);
        const t = {
          order: o.id,
          contract: o.contract,
          sourceId: track.sourceId,
          anchor,
        };
        targets.set(o.id + anchor, { m, t });
        if (m.demand)
          byKey.set(m.demand.key, [...(byKey.get(m.demand.key) ?? []), t]);
      }
  if (isNotes && p.has("key")) {
    const key = p.get("key")!;
    if (!hex.test(key) || p.has("eventId")) invalid();
    const list = byKey.get(key);
    if (list?.length !== 1) missing();
    return notes(c, binding, user, list[0], canWrite, command);
  }
  const eventId = isNotes ? p.get("eventId") : mark ? null : path.split("/")[1];
  if ((isNotes || eventId) && (!eventId || !hex.test(eventId))) invalid();
  const ownerId = user.userId,
    today = beijingDate(Date.now());
  const scope = digest([binding, ownerId, [...p].sort()]);
  if (mark) {
    fields(command, ["ownerId", "token", "ids", "pageIds"]);
    if (!command) invalid();
    const { ids, pageIds, token } = command;
    if (
      !Array.isArray(pageIds) ||
      !Array.isArray(ids) ||
      !ids.length ||
      !pageIds.every((id) => typeof id === "string" && hex.test(id)) ||
      typeof token !== "string" ||
      token !== ticket(scope, pageIds)
    )
      stale();
    const page = new Set(pageIds);
    if (!ids.every((k) => page.has(k)) || new Set(ids).size !== ids.length)
      invalid();
  }
  const {
    rows: [head],
  } = await c.query(
    "SELECT captured_at,initial,gap_from,gap_to FROM material_change_heads WHERE binding=$1",
    [binding],
  );
  if (!head) unavailable();
  // Restrict the SQL read to current orders and either outstanding events or this Shanghai day.
  const { rows } = await c.query<Omit<VisibleEvent,"at"> & { at: Date }>(
    `SELECT e.id,e.sales_order_id "order",e.source_id "sourceId",e.contract,e.anchor,e.occurred_at at,e.evidence,(r.event_id IS NULL) unread
 FROM material_change_events e LEFT JOIN material_change_reads r ON r.event_id=e.id AND r.owner_id=$1
 WHERE e.binding=$2 AND e.sales_order_id=ANY($3::uuid[]) AND ${eventId || mark ? "e.id=ANY($4::text[])" : "(r.event_id IS NULL OR e.occurred_at >= $4::timestamptz)"}
 ORDER BY e.occurred_at,e.id`,
    [
      user.internalUserId,
      binding,
      ids,
      eventId ? [eventId] : mark ? command!.ids : today + "T00:00:00+08:00",
    ],
  );
  const words = normalize(q.q).split(/\s+/u).filter(Boolean);
  const events: VisibleEvent[] = [];
  for (const row of rows) {
    const o = byId.get(row.order),
      v = row.evidence;
    if (!o || o.sourceId !== row.sourceId || o.contract !== row.contract)
      continue;
    const m = targets.get(o.id + row.anchor)?.m;
    if (!isNotes) {
      if (
        (!q.overseas && m?.demand?.status === "overseas") ||
        (q.review &&
          !["changed", "review", "blocked"].includes(m?.demand?.status ?? ""))
      )
        continue;
      if (
        q.keys.size &&
        ![o.style, o.factoryStyle, o.contract, m?.style ?? "", v.style].some(
          (k) => q.keys.has(normalize(k)),
        )
      )
        continue;
      const terms = normalize([o.style, o.factoryStyle, o.brand].join(" "));
      const historic = normalize(
        [
          v.style,
          v.name,
          v.color,
          v.spec,
          v.kind,
          row.contract,
          v.doc,
          v.buy,
          v.line,
          v.supplier,
        ].join(" "),
      );
      if (
        m
          ? !matches(m, words, terms, historic)
          : !words.every((w) => terms.includes(w) || historic.includes(w))
      )
        continue;
    }
    events.push({ ...row, at: row.at.toISOString() });
  }
  if (eventId) {
    const event = events[0];
    if (!event) missing();
    return isNotes
      ? notes(c, binding, user, event, canWrite, command)
      : { ownerId, event };
  }
  if (mark) {
    if (events.length !== command!.ids.length) stale();
    await c.query(
      "INSERT INTO material_change_reads(owner_id,event_id) SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING",
      [user.internalUserId, command!.ids],
    );
    return { ok: true };
  }
  const unread = events.filter((x) => x.unread).length;
  if (p.get("badge") === "1") return { ownerId, unread };
  const ranged = events.filter((x) =>
    p.get("range") === "today"
      ? beijingDate(Date.parse(x.at)) === today
      : x.unread,
  );
  const suppliers = [...new Set(ranged.map((x) => x.evidence.supplier))].sort();
  const filtered = ranged.filter(
    (x) =>
      (!p.has("field") || p.get("field") === x.evidence.field) &&
      (!p.has("supplier") || p.get("supplier") === x.evidence.supplier),
  );
  const version = digest([today, filtered.map((x) => [x.id, x.unread])]);
  if ((p.has("version") || q.page) && p.get("version") !== version) stale();
  const groups = summarize(filtered, p.get("risk") === "1");
  const size = 20,
    page = q.page;
  const current = groups.slice(page * size, (page + 1) * size);
  const pageIds = current.flatMap((g) => g.unread);
  const result: ChangePage = {
    ownerId,
    unread,
    suppliers,
    version,
    page,
    size,
    groups: current,
    total: groups.length,
    ids: pageIds,
    token: ticket(scope, pageIds),
    health: {
      at: head.captured_at,
      initial: head.initial,
      gapFrom: head.gap_from,
      gapTo: head.gap_to,
      interrupted:
        history.interrupted() ||
        Date.now() - head.captured_at.getTime() > 3600000,
    },
  };
  return result;
}

export async function routeChanges(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { pool: Pool; allowedOrigins?: readonly string[] },
  edition: LocalEdition,
  actor: TrustedIdentity,
  p: URLSearchParams,
  path: string,
) {
  const write = request.method === "POST",
    note = path === "material-notes";
  if (
    (!write && request.method !== "GET") ||
    (!note && write !== (path === "material-changes/read"))
  )
    throw new HttpError(405, "change_method", "不支持该操作");
  for (const k of permissions) requirePermission(actor.permissions, k);
  if (write) assertMutationBoundary(request, deps.allowedOrigins ?? []);
  const command = write
    ? ((await readJsonBody(request, note ? 4096 : 1024 * 1024)) as Body)
    : undefined;
  if (write && command?.ownerId !== actor.userId)
    throw new HttpError(403, "change_account", "请重新登录");
  const c = await deps.pool.connect();
  try {
    await c.query(
      write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    const current = await readCurrentActor(c, actor, write);
    for (const k of permissions) requirePermission(current.permissions, k);
    const canWrite = [actor, current].every((a) =>
      a.permissions.includes(append),
    );
    if (write) {
      if (note)
        for (const a of [actor, current])
          requirePermission(a.permissions, append);
      await c.query("SELECT lock_order_attribution_write_guard()");
    }
    const snapshot = edition.gps;
    const data = await execute(c, edition, current, canWrite, p, path, command);
    if (edition.gps !== snapshot) stale();
    await c.query("COMMIT");
    sendJson(response, 200, data);
    return true;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    const code = (e as { code?: string }).code;
    if (code === "40001" || code === "40P01") stale();
    if (code === "42P01" || code === "42501" || code === "42703") unavailable();
    throw e;
  } finally {
    c.release();
  }
}
