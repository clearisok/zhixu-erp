import { readDecisions, type StoredDecision } from "./express-batches.js";
import { freightScopes, projectFreightEvents, readFreight } from "./freight-events.js";
import { routeFreight } from "./freight-routes.js";
import { decisionIndex, prepareDecision } from "./shipment-decisions.js";
import { planningView, readPlanningScope } from "./planning-view.js";
import { routeMerge } from "./merge-routes.js";
import { transitScope, transitTimes } from "./transit-times.js";
import { readMerges } from "./shipment-merges.js";
import { readShipmentActions } from "./shipment-actions.js";
import { routeShipmentAction } from "./shipment-action-routes.js";
import { freshCapture } from "./shipment-scope.js";
import { shipmentReview, shipmentView } from "./shipment-review.js";
import { routeChanges } from "./change-routes.js";
import { routeFieldGroups } from "./field-groups.js";
import { applyArrivals, readArrivals, routeArrival } from "./batch-arrivals.js";
import { startPage } from "./start-page.js";
import { followPage, followQuery } from "./follow-page.js";
import { routeOrderGroups, selectedMembers } from "./order-groups.js";
import { routeDemand, readDemandView } from "./demand-routes.js";
import { digest } from "./demand-exceptions.js";
import { adviceExport, exportFields, trackingExport } from "./tracking-export.js";
import {
  sortTracking,
  trackingCandidates,
  trackingPage,
  trackingPlans,
  type ScheduleHint,
} from "./tracking-page.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import type { TrialContract } from "../ainuoke-source/material-trial.js";
import type { IdentityAuthority } from "../auth/identity-authority.js";
import { readCurrentActor } from "../auth/current-actor.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import { sendJson } from "../http/responses.js";
import { identityUuid } from "../sales-orders/identity-model.js";
import {
  ownedContracts,
  trialOrderIds,
  type OwnedContract,
} from "./contract-scope.js";
import {
  contractKeys,
  liveFilters,
  materialPage,
  type MaterialReader,
} from "./next-materials.js";
import type { GpsSnapshot, GpsTrack } from "./gps-source.js";
import {
  gpsOverview,
  gpsDetail,
  gpsFilters,
  gpsMaterials,
  gpsSchedule,
  gpsShipment,
  matchContracts,
} from "./gps-view.js";

export type LocalEdition = {
  changes?: { binding: string; interrupted: () => boolean };
  personalAccount?: import("../personal-ainuoke/contract.js").PersonalPort;
  gps: GpsSnapshot;
  weaveopsAt: string;
  materialTrial?: TrialContract[];
  materialSync?: MaterialReader;
};
const prefix = "/api/v1/cargo/gps";
function bad(): never {
  throw new HttpError(400, "invalid_gps_request", "查询条件无效");
}
function missing(): never {
  throw new HttpError(404, "gps_not_found", "没有匹配的来源记录");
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
  deps: {
    pool: Pool;
    identityAuthority: IdentityAuthority;
    allowedOrigins?: readonly string[];
  },
  edition: LocalEdition,
) {
  const { pathname, searchParams: p } = new URL(
    request.url ?? "/",
    "http://localhost",
  );
  const material = pathname === "/api/v1/cargo/ainuoke/materials";
  const changes = /^\/api\/v1\/cargo\/(material-notes|material-changes(?:\/(?:read|[a-f0-9]{64}))?)$/.exec(pathname)?.[1];
  const demand = pathname === "/api/v1/cargo/demand";
  const merge = pathname === "/api/v1/cargo/shipment-merges" || pathname === "/api/v1/cargo/shipment-merges/preview";
  const decide = pathname === "/api/v1/cargo/shipment-decisions";
  const action = decide || pathname === "/api/v1/cargo/shipment-actions";
  const reviewShipment = pathname === prefix + "/shipment-review";
  const freightPost = pathname === "/api/v1/cargo/freight-events";
  const arrival = pathname === "/api/v1/cargo/arrivals";
  const fields = pathname === "/api/v1/cargo/field-groups";
  const groups = pathname === "/api/v1/cargo/order-groups";
  if (
    !material &&
    !changes &&
    !demand &&
    !merge &&
    !action &&
    !freightPost &&
    !arrival &&
    !fields &&
    !groups &&
    pathname !== prefix &&
    !pathname.startsWith(prefix + "/")
  )
    return false;
  if (material && !edition.materialSync)
    throw new HttpError(404, "material_disabled", "未启用艾诺科物料");
  response.setHeader("Cache-Control", "private, no-store");
  if (deps.identityAuthority.mode !== "session") missing();
  const actor = await deps.identityAuthority.resolve(request);
  if (!actor) throw new HttpError(401, "authentication_required", "需要登录");
  if (changes) return routeChanges(request, response, deps, edition, actor, p, changes);
  if (merge) return routeMerge(request,response,deps,edition,actor,p,pathname.endsWith("/preview"));
  if (action) return routeShipmentAction(request, response, deps, edition, actor, p, decide);
  if (freightPost) return routeFreight(request,response,deps,edition,actor,p);
  if (arrival) return routeArrival(request, response, deps, edition, actor, p);
  if (fields) return routeFieldGroups(request, response, deps, edition, actor, p);
  if (groups) return routeOrderGroups(request, response, deps, edition, actor, p);
  if (demand) return routeDemand(request, response, deps, edition, actor, p);
  if (request.method !== "GET")
    throw new HttpError(
      405,
      "gps_read_only",
      material ? "艾诺科物料只读" : "来源记录仅供核对",
    );
  const access = ["order.view", "style_progress.read"] as const;
  for (const k of access) requirePermission(actor.permissions, k);
  const times = pathname === prefix + "/transit-times";
  const shipment = pathname === prefix + "/shipment";
  const sample = shipment && p.has("sample");
  const revision = p.get("transitRevision");
  if (times || sample || revision !== null) {
    if (!edition.gps.direct || (!times && !shipment)) missing();
    checkQuery(p, times ? ["transitRevision"] : ["group", "transitRevision", "sample"]);
    if (!revision || !/^[a-f0-9]{64}$/.test(revision) || (sample && p.get("sample") !== "1")) bad();
  }
  const v4 =
    pathname === prefix + "/materials" && p.get("view") === "tracking-v4";
  const planning = pathname === prefix + "/planning";
  let planScope: Awaited<ReturnType<typeof readPlanningScope>> | undefined;
  if (planning) {
    if (!edition.gps.direct || !edition.gps.tracking || !edition.materialSync) missing();
    requirePermission(actor.permissions, "schedule.view");
    checkQuery(p, ["set", "split"]);
    if ((p.has("split") && !["0","1"].includes(p.get("split")!)) ||
        (p.has("set") && !/^C[a-f0-9]{16}(,C[a-f0-9]{16}){0,11}$/.test(p.get("set")!))) bad();
  }
  const follow = v4 && p.has("follow") ? followQuery(p) : null;
  const selection = v4 ? p.get("exportFields") : null;
  const exportCols = selection === null || p.has("advice") ? null : exportFields(selection);
  const exportAdvice = selection === "advice" && p.get("advice") === "1";
  if (selection !== null && (follow || p.has("page") || (!exportCols && !exportAdvice))) bad();
  const id = p.get("orderId");
  if (id !== null && !identityUuid.test(id)) bad();
  const groupId = p.get("orderGroupId");
  const version = p.get("orderGroupVersion");
  if (groupId !== null || version !== null) {
    if (!v4 || id !== null || !groupId || !version || !/^(0|[1-9]\d*)$/.test(version))
      bad();
    if (groupId !== "ungrouped" && groupId.split(",").some((k) => !identityUuid.test(k)))
      bad();
  }
  let members: Set<string> | undefined;
  let view: Awaited<ReturnType<typeof readDemandView>> | undefined;
  let plans: ScheduleHint[] | null = null;
  if (v4) {
    if (!edition.gps.direct || !edition.gps.tracking || !edition.materialSync)
      missing();
    checkQuery(p, [
      "view",
      "q",
      "orderId",
      "orderGroupId",
      "orderGroupVersion",
      "page",
      ...(follow
        ? ["follow", "batch", "filter", "group", "part", "revision", "preview",
           "window", "riskOnly", "shipmentGroup", "focusOrder", "demandKey"]
        : ["sort", "desc", "flat", "trim", "extra", "advice", "exportFields", "scroll"]),
      "review",
      "overseas",
    ]);
    if (
      (p.has("scroll") && (p.get("scroll") !== "1" || selection !== null)) ||
      (p.get("q") ?? "").length > 160 ||
      ["desc", "flat", "trim", "extra", "advice", "review", "overseas"].some(
        (k) => p.has(k) && !["0", "1"].includes(p.get(k)!),
      )
    )
      bad();
  }
  const c = await deps.pool.connect();
  let decisions: StoredDecision[] = [];
  let actions: Awaited<ReturnType<typeof readShipmentActions>> = [];
  let merges: Awaited<ReturnType<typeof readMerges>> = [];
  let freightEvents: Awaited<ReturnType<typeof readFreight>> = [];
  let receipts: Awaited<ReturnType<typeof readArrivals>> = [];
  let history = false;
  let transitHistory = false;
  let editor: string | undefined;
  let rows: OwnedContract[],
    schedule = false;
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const current = await readCurrentActor(c, actor);
    for (const k of access) requirePermission(current.permissions, k);
    transitHistory = [actor, current].every(a => a.permissions.includes("style_progress.view_history"));
    history = !!edition.changes && transitHistory;
    if (times || sample) {
      requirePermission(actor.permissions, "style_progress.view_history");
      requirePermission(current.permissions, "style_progress.view_history");
    }
    schedule = [actor, current].every((a) =>
      a.permissions.includes("schedule.view"),
    );
    if (planning || pathname === prefix + "/schedule" || follow?.filter === "risk" || follow?.start || follow?.focusOrder) {
      requirePermission(actor.permissions, "schedule.view");
      requirePermission(current.permissions, "schedule.view");
    }
    rows = await ownedContracts(c);
    if (!material && edition.gps.direct) {
      receipts = await readArrivals(c, true);
      freightEvents = await readFreight(c);
      merges = await readMerges(c);
      actions = await readShipmentActions(c);
      decisions = await readDecisions(c, pathname !== prefix && !reviewShipment);
      if ((pathname === prefix || reviewShipment) && [actor, current].every(a => a.permissions.includes("style_progress.edit")))
        editor = current.userId;
    }
    if (groupId) members = await selectedMembers(c, current.internalUserId, groupId, version!, rows);
    const ids = rows
      .filter((o) => (!id || o.id === id) && (!members || members.has(o.id)))
      .map((o) => o.id);
    if (planning) planScope = await readPlanningScope(c);
    if (v4 || planning)
      view = await readDemandView(c, ids, v4 && !follow && p.get("advice") !== "1");
    if (v4 && (follow || p.get("advice") === "1") && schedule)
      plans = await trackingPlans(c, ids);
    await c.query("COMMIT");
  } catch (error) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
  if (material && edition.materialSync) {
    checkQuery(p, ["orderId", "q", "offset", "limit", "filter"]);
    const filter = liveFilters.find((f) => f === (p.get("filter") ?? "all"));
    if (!filter) bad();
    const limit = count(p.get("limit"), 25, 200),
      offset = count(p.get("offset"), 0, 99999999),
      q = p.get("q") ?? "";
    if (!limit || q.length > 160) bad();
    const index = await edition.materialSync().catch(() => {
      throw new HttpError(503, "material_unavailable", "艾诺科物料暂不可读");
    });
    sendJson(
      response,
      200,
      materialPage(index, rows, id, q, offset, limit, filter),
    );
    return true;
  }
  const viewWithMerges = shipmentView(edition.gps, rows, receipts, merges, actions, decisions, freightEvents);
  if (reviewShipment) {
    checkQuery(p, ["group", "decide"]);
    if (p.has("decide") && p.get("decide") !== "1") bad();
    const group = p.get("group") ?? "";
    if (!/^[a-f0-9]{32}$/u.test(group)) bad();
    const review = p.has("decide")
      ? prepareDecision(viewWithMerges, rows, group, editor)?.detail
      : shipmentReview(viewWithMerges, group, editor);
    if (!review) missing();
    sendJson(response, 200, review);
    return true;
  }
  const s = viewWithMerges.snapshot,
    linked = matchContracts(s, rows);
  const projected = s.direct && (pathname === prefix || revision !== null)
    ? new Map<GpsTrack, GpsTrack>() : undefined;
  const freight = freightScopes(viewWithMerges,linked,editor,pathname === prefix ? undefined : new Set(shipment ? [p.get("group") ?? ""] : []));
  const arrivals = applyArrivals(s, linked, viewWithMerges.receipts, editor, projected);
  projectFreightEvents(linked,freight.changes,projected);
  for (const key of viewWithMerges.freightGroups) if (arrivals[key]) arrivals[key] = {reason:"请按到货明细登记"};
  if (editor && !freshCapture(s)) {
    for (const [key, entry] of Object.entries(arrivals))
      if ("signature" in entry) arrivals[key] = { reason: "快照已过期，等待同步" };
  }
  // Preserve every source row, including unmatched contracts. Only replace the
  // exact objects copied by receipt projection, never another row with the same ID.
  const transit = projected && transitScope(
    projected.size ? { ...s, orders: s.orders.map(t => projected.get(t) ?? t) } : s,
    linked, actor.userId, transitHistory, new Set(viewWithMerges.receipts.map(r => r.group_key)),
    Date.now(), times || sample,
  );
  if (transit && freightEvents.length) transit.calendar.revision=digest([transit.calendar.revision,freightEvents.map(e=>e.id)]);
  if (revision !== null) {
    if (!transit || revision !== transit.calendar.revision ||
        ((times || sample) && !transit.calendar.freshFor))
      throw new HttpError(409, "transit_changed", "出运批次已变更，请刷新");
    if (times) {
      sendJson(response, 200, transitTimes(transit));
      return true;
    }
    const group = p.get("group") ?? "";
    if (sample ? !transitTimes(transit).methods.some(m => m.recent.some(r => r.id === group))
               : !Object.hasOwn(transit.calendar.dates, group)) missing();
  }
  if (planning) {
    if (!planScope || !view || !s.direct || !s.tracking) missing();
    sendJson(response, 200, planningView(s, rows, linked, planScope, view, p));
    return true;
  }
  // Match ownership against the complete catalog first. Filtering earlier
  // could hide a conflicting owner and incorrectly admit a contract.
  const selected = linked.filter((o) =>
    (!id || o.id === id) && (!members || members.has(o.id)),
  );
  if (v4 && (p.get("q") || follow?.keys.size)) {
    // The order picker uses the formal style and brand. Material rows may
    // only carry a factory style, so the same order must remain searchable.
    const byId = new Map(rows.map((o) => [o.id, o]));
    for (const o of selected) {
      const row = byId.get(o.id)!;
      o.styleNumbers = [row.style, row.factoryStyle];
      o.orderTerms = [...o.styleNumbers, row.brand].join(" ");
    }
  }
  const resource = pathname.slice(prefix.length);
  if (follow && view) {
    const page = follow.start
      ? startPage(s, selected, follow, plans, view)
      : followPage(s, selected, follow, plans, view);
    sendJson(response, 200, { ...page, ...(history ? { history } : {}) });
  } else if (v4) {
    const sort = count(p.get("sort"), -1, 23);
    if (sort === 21 || (sort !== -1 && sort !== 1 && sort < 7)) bad();
    const on = (k: string) => p.get(k) === "1";
    const filters = {
      q: p.get("q") ?? "",
      sort,
      page: count(p.get("page"), 0, 999999),
      scroll: p.has("scroll"),
      flat: on("flat"),
      desc: on("desc"),
      trim: on("trim"),
      extra: on("extra"),
      advice: on("advice"),
      review: on("review"),
      overseas: on("overseas"),
    };
    if (exportCols || exportAdvice) {
      // One authorized read, before pagination. Do not send the underlying
      // transaction history for every matching material to the browser.
      const { all, pending } = trackingCandidates(s, selected, filters, plans, view?.project);
      if (pending) throw new HttpError(409, "tracking_pending", "部分物料明细未就绪，请刷新后重试");
      sortTracking(all, filters);
      sendJson(response, 200, {
        capturedAt: s.capturedAt,
        day: s.day,
        ...(exportCols
          ? trackingExport(all, exportCols, filters, s.day)
          : adviceExport(all, filters, s.day, plans !== null)),
      });
    } else {
      const result = trackingPage(s, selected, filters, plans, view?.project);
      // Validate each batch in its own authorized snapshot. A feed timestamp
      // alone cannot detect local edits, assignment changes or another login.
      const revision = filters.scroll ? digest([
        actor.userId, s.capturedAt, s.day, rows, selected.map(o => o.id),
        view?.revision(), plans, actions, decisions, merges, freightEvents.map(e=>e.id),
        [...receipts].sort((a, b) => a.group_key.localeCompare(b.group_key)),
      ]) : undefined;
      sendJson(response, 200, { ...result, revision });
    }
  } else if (resource === "") {
    checkQuery(p, []);
    sendJson(response, 200, {
      ...gpsOverview(s, linked, editor ? arrivals : undefined, transit?.calendar, decisionIndex(viewWithMerges, rows), s.direct && s.tracking ? freight.index : undefined),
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
    if (revision === null) checkQuery(p, ["orderId", "group"]);
    const group = p.get("group") ?? "";
    if (!/^[a-f0-9]{32}$/u.test(group)) bad();
    const shipment = gpsShipment(s, selected, group, freight.scopes.get(group));
    if (!shipment) missing();
    sendJson(response, 200, shipment);
  } else if (resource === "/materials") {
    const tracking = !!edition.materialSync && p.get("view") === "tracking";
    checkQuery(p, [
      "orderId",
      "q",
      "filter",
      "limit",
      "offset",
      "range",
      ...(tracking ? ["view"] : []),
    ]);
    const range = p.get("range");
    if (range !== null && range !== "all") bad();
    const restricted = !s.direct && id === null && range !== "all";
    const contracts =
      restricted && edition.materialSync
        ? await edition
            .materialSync()
            .then(contractKeys)
            .catch(() => [])
        : edition.materialTrial;
    const scope =
      restricted && contracts ? new Set(trialOrderIds(rows, contracts)) : null;
    const visible = scope ? selected.filter((o) => scope.has(o.id)) : selected;
    const filter = gpsFilters.find((v) => v === (p.get("filter") ?? "all"));
    const limit = count(p.get("limit"), 50, 200),
      offset = count(p.get("offset"), 0, 99999999);
    const q = p.get("q") ?? "";
    if (!filter || !limit || q.length > 160) bad();
    sendJson(
      response,
      200,
      gpsMaterials(s, visible, filter, q, offset, limit, tracking),
    );
  } else missing();
  return true;
}
