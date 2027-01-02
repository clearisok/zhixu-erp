import { beijingDate } from "../ainuoke-source/sync-schedule.js";
import { identityUuid } from "../sales-orders/identity-model.js";
import { HttpError } from "../http/errors.js";
import { digest } from "./demand-exceptions.js";
import type { readDemandView } from "./demand-routes.js";
import type {
  FollowFilter,
  FollowFacts,
  FollowGroup,
  FollowPage,
} from "./follow-contract.js";
import { followFacts, materialGroupKey } from "./follow-up.js";
import type { GpsSnapshot } from "./gps-source.js";
import type { matchContracts } from "./gps-view.js";
import {
  normalize,
  trackingCandidates,
  type ScheduleHint,
} from "./tracking-page.js";
import { iname, round, spec, type Material } from "./tracking-values.js";

function invalid(): never {
  throw new HttpError(400, "invalid_follow_request", "跟进查询条件无效");
}

const filters: FollowFilter[] = [
  "all",
  "chase",
  "gap",
  "transit",
  "risk",
  "check",
];
const hex = /^[a-f0-9]{64}$/u;

export function followQuery(p: URLSearchParams) {
  const follow = p.get("follow");
  const filter = filters.find((k) => k === (p.get("filter") ?? "all"));
  const group = p.get("group"),
    revision = p.get("revision");
  const start = follow === "start";
  const window = p.get("window") ?? "week";
  const risk = p.get("riskOnly");
  const shipmentGroup = p.get("shipmentGroup");
  const focusOrder = p.get("focusOrder");
  const demandKey = p.get("demandKey");
  const pinpoint = demandKey !== null || focusOrder !== null;
  const lookup = pinpoint || shipmentGroup !== null;
  if (
    (window !== "week" && window !== "all" && window !== "none") ||
    (risk !== null && risk !== "0" && risk !== "1") ||
    ((!start || lookup) && (p.has("window") || risk !== null)) ||
    (start && filter !== "all") ||
    (shipmentGroup !== null &&
      (!start || pinpoint || !/^[a-f0-9]{32}$/u.test(shipmentGroup))) ||
    (pinpoint &&
      ((!start && follow !== "supplier") || !focusOrder || !identityUuid.test(focusOrder) ||
        !demandKey || !hex.test(demandKey))) ||
    (start && lookup && (p.has("group") || p.has("part"))) ||
    (lookup && (p.get("q") || p.get("batch") || p.get("review") === "1"))
  ) invalid();
  const preview = p.get("preview") === "1";
  const batch = p.get("batch") ?? "";
  const tokens = batch.split(/[\s,，;；、]+/u).filter(Boolean);
  if (
    (!start && follow !== "supplier" && follow !== "material") ||
    !filter ||
    (p.has("preview") && (!preview || follow !== "supplier")) ||
    (group === null
      ? preview || p.has("part")
      : !hex.test(group) || !revision) ||
    (revision !== null && !hex.test(revision)) ||
    batch.length > 2400 ||
    tokens.length > 100 ||
    tokens.some((t) => t.length > 100 || /\p{Cc}/u.test(t))
  )
    invalid();
  function page(name: string) {
    const value = p.get(name) ?? "0";
    if (!/^(0|[1-9]\d{0,5})$/u.test(value)) invalid();
    return Number(value);
  }
  const keys = new Map(tokens.map((s) => [normalize(s), s]));
  return {
    start, window, shipmentGroup, focusOrder, demandKey,
    riskOnly: risk !== "0",
    supplier: follow === "supplier",
    filter,
    group,
    revision,
    preview,
    keys,
    page: page("page"),
    part: page("part"),
    orderId: p.get("orderId"),
    orderGroupId: p.get("orderGroupId"),
    orderGroupVersion: p.get("orderGroupVersion"),
    q: p.get("q") ?? "",
    review: p.get("review") === "1",
    overseas: p.get("overseas") === "1",
  };
}

type Entry = { material: Material; facts: FollowFacts; key: string };
type Group = { summary: FollowGroup; entries: Entry[] };

function include(f: FollowFacts, filter: FollowFilter) {
  switch (filter) {
    case "all":
      return true;
    case "chase":
      return f.chase;
    case "gap":
      return !f.chase && !f.reason && (f.gap ?? 0) > 0;
    case "risk":
      return !!f.risk;
    case "check":
      return !!f.reason;
    case "transit":
      return f.transit;
  }
}

function previewOf(entries: Entry[]) {
  const lines: string[] = [];
  const exclusions = new Map<string, number>();
  let count = 0;
  for (const { facts: f, material: r } of entries) {
    if (f.chase && f.supplier && f.copy.length) {
      lines.push(...f.copy);
      count++;
    } else {
      const reason =
        f.reason ||
        (!r.d.some((d) => d.way === "自购")
          ? "非自购物料"
          : !f.gap
            ? "入库已满足"
            : "未达到催料条件");
      exclusions.set(reason, (exclusions.get(reason) ?? 0) + 1);
    }
  }
  const excluded = Array.from(exclusions, ([reason, count]) => ({
    reason,
    count,
  }));
  return { count, text: lines.join("\n"), excluded };
}

const compare = new Intl.Collator("zh-CN", { numeric: true }).compare;
function compareEntries(a: Entry, b: Entry) {
  const rank = (f: FollowFacts) =>
    f.chase ? 0 : f.risk ? 1 : f.reason ? 2 : 3;
  return (
    rank(a.facts) - rank(b.facts) ||
    compare(a.facts.deadline || "9999", b.facts.deadline || "9999") ||
    compare(a.material.contract, b.material.contract) ||
    compare(a.material.style, b.material.style) ||
    compare(a.material.name, b.material.name) ||
    compare(a.material.id, b.material.id)
  );
}

export function clamp(page: number, count: number, size: number) {
  return Math.min(page, Math.max(0, Math.ceil(count / size) - 1));
}

// Revalidate even when a new drill-down changes the search or drops the date
// window. Direct snapshot identity covers immutable source lines; arrivals
// additionally depend on current membership and local registrations.
export function followScopeRevision(
  s: GpsSnapshot,
  linked: ReturnType<typeof matchContracts>,
  p: ReturnType<typeof followQuery>,
  plans: ScheduleHint[],
  demandRevision: string,
  day: string,
  stale: boolean,
) {
  // A local invoice merge can change the ticket and ETA before any arrival
  // is recorded, without advancing the freight snapshot.
  const freight: unknown[] = [];
  for (const o of linked)
    for (const track of o.tracks)
      for (const item of track.items)
        for (const b of item.batches)
          freight.push([b.id, b.group, b.day, b.qty, b.eta, b.arrived, b.arrivalSource, b.review]);
  return digest([
    s.capturedAt, day, stale, p.orderId, p.orderGroupId, p.orderGroupVersion,
    linked.map((o) => [o.id, o.contract]), demandRevision, plans, freight,
  ]);
}

export function followCandidates(
  s: GpsSnapshot,
  linked: ReturnType<typeof matchContracts>,
  p: ReturnType<typeof followQuery>,
  plans: ScheduleHint[] | null,
  view: Awaited<ReturnType<typeof readDemandView>>,
  now = Date.now(),
) {
  const day = beijingDate(now);
  const age = now - Date.parse(s.capturedAt);
  const stale = !Number.isFinite(age) || age > 3600000 || age < -60000;
  const { all, pending } = trackingCandidates(
    s,
    p.focusOrder ? linked.filter((o) => o.id === p.focusOrder) : linked,
    {
      q: p.q,
      review: p.review,
      overseas: p.overseas || !!p.demandKey || !!p.shipmentGroup,
      advice: false,
      trim: false,
      extra: false,
      flat: true,
      desc: false,
      page: 0,
      sort: -1,
    },
    plans,
    view.project,
  );
  const unmatched = new Map(p.keys);
  // Batch lookup accepts exact identifiers, never a brand or a partial term.
  const aliases = new Map<string, string[]>();
  if (p.keys.size) {
    for (const o of linked)
      aliases.set(o.id, (o.styleNumbers ?? []).map(normalize).filter((key) => p.keys.has(key)));
  }
  const candidates = all.filter(({ r, order }) => {
    if (p.focusOrder && (order !== p.focusOrder || r.demand?.key !== p.demandKey))
      return false;
    if (p.keys.size) {
      const contract = normalize(r.contract),
        style = normalize(r.style);
      const matched = aliases.get(order);
      if (!p.keys.has(contract) && !p.keys.has(style) && !matched?.length) return false;
      for (const key of matched ?? []) unmatched.delete(key);
      unmatched.delete(contract);
      unmatched.delete(style);
    }
    return true;
  });
  if (p.focusOrder && candidates.length !== 1)
    throw new HttpError(404, "follow_missing", "没有匹配的物料");
  return { day, stale, candidates, pending, unmatched };
}

export function followPage(
  s: GpsSnapshot,
  linked: ReturnType<typeof matchContracts>,
  p: ReturnType<typeof followQuery>,
  plans: ScheduleHint[] | null,
  view: Awaited<ReturnType<typeof readDemandView>>,
  now = Date.now(),
): FollowPage {
  const { day, stale, candidates, pending, unmatched } =
    followCandidates(s, linked, p, plans, view, now);
  const buckets = new Map<string, Group>();
  for (const { r, order, start } of candidates) {
    const material = { ...r, order };
    const facts = followFacts(material, day, start, stale);
    if (!include(facts, p.filter)) continue;
    const key = materialGroupKey(material);
    const k = p.supplier ? facts.supplier : key;
    let group = buckets.get(k);
    if (!group) {
      const name = p.supplier
        ? facts.supplier || "供应商待核或未指定"
        : [iname(r), spec(r), r.unit || "单位待核"].filter(Boolean).join(" · ");
      const id = digest([p.supplier, k]);
      group = {
        summary: { id, name, count: 0, chase: 0, check: 0, gaps: [] },
        entries: [],
      };
      buckets.set(k, group);
    }
    const { summary, entries } = group;
    summary.count++;
    if (facts.chase) summary.chase++;
    if (facts.reason) summary.check++;
    entries.push({ material, facts, key });
  }

  const groups = [...buckets.values()];
  for (const { summary, entries } of groups) {
    // Positive deficits never offset a surplus in another order. A supplier
    // with different materials has no meaningful combined quantity.
    const first = entries[0];
    if (
      first.material.unit &&
      entries.every((e) => e.key === first.key && e.facts.gap !== null)
    ) {
      const gap = round(entries.reduce((sum, e) => sum + e.facts.gap!, 0));
      summary.gaps.push({ unit: first.material.unit, gap });
    }
  }
  groups.sort(
    ({ summary: a }, { summary: b }) =>
      b.chase - a.chase ||
      b.check - a.check ||
      compare(a.name, b.name) ||
      a.id.localeCompare(b.id),
  );

  // Never take a posted list of orders or trust the browser's quantities.
  // Bind visibility, snapshot, confirmations and query, excluding paging.
  const demandRevision = view.revision();
  const scopeRevision = p.focusOrder && plans
    ? followScopeRevision(s, linked, p, plans, demandRevision, day, stale)
    : undefined;
  const revision = digest([
    s.capturedAt,
    day,
    stale,
    pending,
    demandRevision,
    plans !== null,
    p.orderId,
    p.orderGroupId && [p.orderGroupId, p.orderGroupVersion, linked.map((o) => o.id)],
    p.supplier,
    ...(scopeRevision ? [p.focusOrder, p.demandKey, scopeRevision] : []),
    p.filter,
    p.q,
    [...p.keys.keys()],
    p.overseas,
    p.review,
    groups.map(({ summary, entries }) => [
      summary.id,
      entries.map(({ material: m, facts, key }) => [
        m.order,
        m.id,
        key,
        m.demand?.key,
        m.demand?.quantity,
        m.b.map(b=>b.freightParts),
        facts,
      ]),
    ]),
  ]);
  const changed = p.revision !== null && p.revision !== revision;
  const size = 15,
    total = groups.length,
    page = clamp(p.page, total, size);
  const visible = groups.slice(page * size, (page + 1) * size);
  const result: FollowPage = {
    day,
    capturedAt: s.capturedAt,
    ...(scopeRevision ? { scopeRevision } : {}),
    stale,
    pending,
    changed,
    revision,
    canPlan: plans !== null,
    total,
    page,
    size,
    unmatched: [...unmatched.values()],
    groups: visible.map((g) => g.summary),
  };
  if (changed || !p.group) return result;
  const group = visible.find((g) => g.summary.id === p.group);
  if (!group)
    throw new HttpError(404, "follow_group_missing", "没有匹配的物料分组");
  const entries = group.entries.sort(compareEntries);
  const partSize = 20,
    part = clamp(p.part, entries.length, partSize);
  result.detail = {
    id: p.group,
    total: entries.length,
    page: part,
    size: partSize,
    rows: entries
      .slice(part * partSize, (part + 1) * partSize)
      .map(({ material, facts }) => {
        // Only the single-supplier preview may carry outbound text.
        const safe: Omit<FollowFacts, "copy"> & { copy?: string[] } = {
          ...facts,
        };
        delete safe.copy;
        return { material, facts: safe };
      }),
  };
  if (p.preview) result.preview = previewOf(entries);
  return result;
}
