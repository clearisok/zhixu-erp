// Single-order presentation. All balances, deadlines and trial shipments still
// come from the same calculation as the material ledger and the Excel export.
import { by, calculate, type Result, type Summary } from "./engine.ts";
import { round, validDay, type Input } from "./model.ts";
import { withTransport } from "./compare.ts";
import { freightSummary } from "./local-freight.ts";

export function completion(s: Summary, due: string) {
  if (s.incomplete || s.ship == null || !s.plan)
    return { label: s.risk === "已完成" ? "无剩余计划" : "待核" };
  const missing = Math.max(0, s.plan - s.ship);
  const finish = !missing ? s.finish : undefined;
  const margin =
    finish && validDay(due)
      ? (Date.parse(due) - Date.parse(finish)) / 86400000
      : undefined;
  return {
    missing,
    finish,
    margin,
    ratio: Math.round((s.ship / s.plan) * 10000) / 100,
    label: missing
      ? "缺料风险"
      : margin == null
        ? "待核"
        : margin < 0
          ? "预计逾期"
          : !margin
            ? "交期当天"
            : "可按期完成",
  };
}

export function orderMaterials(p: Input, r: Result) {
  const rows = r.rows;
  const flows = by(
    rows.flatMap((day) => day.flows.map((flow) => ({ day, flow }))),
    (x) => x.flow.material,
  );
  return p.materials
    .map((m) => {
      const material = flows.get(m.id) ?? [];
      const stock = r.stocks[m.id];
      const gaps = material
        .filter((x) => x.flow.gap || x.flow.shortage)
        .sort((a, b) => a.flow.deadline.localeCompare(b.flow.deadline));
      const unknown =
        !material.length ||
        material.some(
          ({ flow: f }) =>
            f.demand == null || f.gap == null || f.shortage == null,
        );
      const demand = unknown
        ? null
        : round(material.reduce((n, x) => n + x.flow.demand!, 0));
      // gap is incremental. Do not add successive daily backlog amounts.
      const gap = unknown
        ? null
        : round(material.reduce((n, x) => n + (x.flow.gap ?? 0), 0));
      const first = gaps[0];
      const deadline =
        first?.flow.deadline ??
        material.find((x) => x.flow.demand)?.flow.deadline;
      // The final slot is the only bottleneck in a simple tail shortage.
      // In more complex schedules report the dated gap, not an extrapolation.
      const affected =
        !unknown &&
        !r.summary[0].incomplete &&
        p.segments.length === 1 &&
        gaps.length === 1 &&
        first.day === rows.at(-1) &&
        first.day.date === r.summary[0].first &&
        first.day.target === first.day.qty
          ? first.flow.affected
          : null;
      return { m, stock, demand, gap, affected, first, deadline, unknown };
    })
    .sort(
      (a, b) =>
        Number(!!b.first) - Number(!!a.first) ||
        (b.affected ?? 0) - (a.affected ?? 0) ||
        Number(b.unknown) - Number(a.unknown) ||
        Number(!!b.stock.facts?.transit) - Number(!!a.stock.facts?.transit),
    );
}
export type Item = ReturnType<typeof orderMaterials>[number];

// Keep the original reason as the drawer evidence and grouping key. A routine
// rate check should never push a possible duplicate shipment out of sight.
const checkTitles = new Map<
  string,
  { kind: string; title: string; hint: string; rank: number }
>([
  [
    "已出库未关联出运，暂停重复分配",
    {
      kind: "dispatch",
      title: "核对出库",
      hint: "已出库但未关联出运，请先核对，避免重复发货。",
      rank: 0,
    },
  ],
  [
    "国内可发不足，需催供应商补齐",
    {
      kind: "supply",
      title: "跟进补货",
      hint: "国内可发量不足，请向供应商确认补货时间。",
      rank: 1,
    },
  ],
  [
    "参考单耗由确认量反推，需复核固定用量",
    {
      kind: "rate",
      title: "复核单耗",
      hint: "单耗按需求量反推，请核对固定用量。",
      rank: 3,
    },
  ],
]);

export function orderChecks(r: Result) {
  return Array.from(
    by(r.warnings, (w) => w.reason),
    ([reason, lines]) => ({
      reason,
      lines,
      ...(checkTitles.get(reason) ?? {
        kind: "other",
        title: reason,
        hint: reason,
        rank: 2,
      }),
    }),
  ).sort((a, b) => a.rank - b.rank);
}

export function incomingBatches(p: Input, r: Result) {
  // Only include shipments credited by the selected basis. Read each open
  // movement once, even when a source row is repeated or partially received.
  const shipments = new Map(
    p.events.filter((e) => e.kind === "ship").map((e) => [e.id, e]),
  );
  const incoming = p.materials.flatMap((m) => {
    const stock = r.stocks[m.id];
    return stock.arrivals.flatMap((arrival) => {
      const event = shipments.get(arrival.id);
      if (!event || event.material !== m.id) return [];
      const gross = stock.grossArrivals?.find((a) => a.id === arrival.id);
      return [{ event, m, qty: gross?.qty ?? arrival.qty }];
    });
  });
  if (!incoming.length) return [];
  const firstDue = new Map<string, string>();
  for (const row of r.rows)
    for (const f of row.flows) {
      const due = firstDue.get(f.material);
      if (f.demand && (!due || f.deadline < due))
        firstDue.set(f.material, f.deadline);
    }
  const batches = by(incoming, ({ event: e }) =>
    JSON.stringify([e.invoice, e.cargoGroup, e.eta, e.mode]),
  );
  const byDeadline = (a: { deadline?: string }, b: { deadline?: string }) =>
    a.deadline && b.deadline
      ? a.deadline.localeCompare(b.deadline)
      : Number(!a.deadline) - Number(!b.deadline);
  return Array.from(batches, ([key, entries]) => {
    const rows = Array.from(
      by(entries, (x) => x.m.id),
      ([id, lines]) => ({
        m: lines[0].m,
        qty: round(lines.reduce((total, x) => total + x.qty, 0)),
        deadline: firstDue.get(id),
      }),
    ).sort(byDeadline);
    return { key, event: entries[0].event, rows, deadline: rows[0].deadline };
  }).sort(byDeadline);
}

// Saved dates are optional hypotheses, never facts about the supplier. Use
// only a matching pre-dispatch scenario. No default ETA if none was saved.
export function savedReadiness(p: Input, history: { input: Input }[]) {
  const saved = history.find(
    ({ input: q }) =>
      q.version === p.version &&
      q.basis === "expected" &&
      q.materials.some((m) => m.ready && validDay(m.ready)),
  );
  return new Map(saved?.input.materials.map((m) => [m.id, m.ready]));
}

// A ratio is explanatory only where it reproduces the exact discrete solver.
// Fixed loss, grouped cutting, batches or future receipts make it misleading.
export function ratioEvidence(p: Input, item: Item) {
  const { m, stock, affected, demand } = item;
  const u = p.usage.find((x) => x.material === m.id);
  const n = p.orders[0].qty - p.orders[0].done;
  if (
    !affected ||
    !demand ||
    !u ||
    u.fixed ||
    u.whole ||
    (u.minimum ?? 1) > 1 ||
    !item.first?.flow.inferred ||
    u.applicable !== n ||
    stock.arrivals.length ||
    stock.opening == null ||
    stock.opening !== stock.facts?.received ||
    Math.floor((stock.opening * n) / demand) !== n - affected
  )
    return;
  return {
    available: stock.opening,
    demand,
    pieces: n,
    supported: n - affected,
  };
}

export type Choices = Record<string, { include: boolean; ready: string }>;
export function previewDispatch(
  p: Input,
  r: Result,
  dates: Map<string, string | undefined>,
  choices: Choices,
) {
  const projected = p.events.some((e) => e.fromDomestic);
  const source = structuredClone(p);
  // An expected-only trial may retain inactive supplement assumptions after
  // changing basis. Only carry active supplier lots into a new projection.
  if (p.basis !== "simulation")
    for (const m of source.materials) delete m.supplements;
  source.events = source.events.filter(
    (e) =>
      (!e.fromDomestic || e.pinned) &&
      (p.basis === "simulation" || e.kind !== "plan"),
  );
  const raw = projected ? calculate(source) : r;
  const receipts = new Map(
    source.events
      .filter((e) => e.kind === "domestic")
      .map((e) => [e.material, e]),
  );
  const waits = by(
    raw.advice.filter(
      (a) => a.status === "待补" && a.reason.startsWith("国内可发不足"),
    ),
    (a) => a.material,
  );
  const options = source.materials.flatMap((m) => {
    const needs = waits.get(m.id);
    const receipt = receipts.get(m.id);
    if (
      !needs ||
      !receipt ||
      receipt.unit !== m.unit ||
      receipt.qty == null ||
      raw.stocks[m.id]?.domestic == null
    )
      return [];
    const qty = round(needs.reduce((n, a) => n + a.qty, 0));
    const ready = choices[m.id]?.ready ?? m.ready ?? dates.get(m.id) ?? "";
    const include = choices[m.id]?.include ?? (!!ready && !projected);
    const active =
      include && validDay(ready) && ready >= p.today && p.basis !== "confirmed";
    if (active) {
      source.basis = "simulation";
      const list = (m.supplements ??= []);
      const lot = list.find((l) => l.ready === ready);
      if (lot) lot.qty = round(lot.qty + qty);
      else list.push({ qty, ready });
    }
    return [{ id: m.id, qty, ready, include, active }];
  });
  const candidate = options.some((o) => o.active) ? calculate(source) : raw;
  const lots = freightSummary(candidate.advice)
    .filter((a) => a.status === "建议")
    .sort((a, b) => (a.depart ?? "").localeCompare(b.depart ?? ""));
  const after =
    p.basis !== "confirmed" && lots.length ? withTransport(source) : undefined;
  const result = after ? calculate(after) : undefined;
  const transfers = (x: Input) =>
    x.events
      .filter((e) => e.fromDomestic)
      .map((e) => [e.material, e.qty, e.unit, e.mode, e.date].join("|"))
      .sort();
  const applied =
    !!after &&
    projected &&
    p.basis === "simulation" &&
    JSON.stringify(transfers(p)) === JSON.stringify(transfers(after));
  return {
    options,
    lots,
    after,
    result,
    applied,
    projected,
    source,
    candidate,
  };
}
export type Dispatch = ReturnType<typeof previewDispatch>;
