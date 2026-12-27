import { calculate, type Result } from "./engine.ts";
import { type Input, round } from "./model.ts";
export function transportTotals(p: Input, r: Result) {
  const sent = r.advice
    .filter((a) => a.status === "建议")
    .map((a) => ({
      batch: a.batch,
      mode: a.mode,
      material: a.material,
      qty: a.qty,
      urgent: a.urgent,
      cost: a.cost,
    }));
  if (p.basis === "simulation")
    for (const [material, stock] of Object.entries(r.stocks))
      for (const e of stock.transfers ?? []) {
        const mode = p.shipping.modes.find((m) => m.name === e.mode);
        sent.push({
          batch: e.id,
          mode: e.mode ?? "待核",
          material,
          qty: e.qty,
          urgent: !!mode?.urgent,
          cost: mode?.rate == null ? null : round(e.qty * mode.rate),
        });
      }
  return sent;
}
// Group only accepted projections and uncovered suggestions. Never add
// weights to piece counts or count the same daily lot twice.
export function transportBreakdown(p: Input, r: Result) {
  const materials = new Map(p.materials.map((m) => [m.id, m]));
  const totals = new Map<string, Map<string, number>>();
  const batches = new Set<string>();
  for (const a of transportTotals(p, r)) {
    const unit = materials.get(a.material)?.unit || "单位待核";
    const mode = a.mode || "待核";
    const amounts = totals.get(mode) ?? new Map<string, number>();
    amounts.set(unit, round((amounts.get(unit) ?? 0) + a.qty));
    totals.set(mode, amounts);
    batches.add(a.batch);
  }
  return { batches: batches.size, totals };
}
export function evaluate(p: Input, r: Result) {
  const units = new Map(p.materials.map((m) => [m.id, m.unit]));
  const urgent = new Map<string, number>(),
    peak = new Map<string, number>();
  const sent = transportTotals(p, r);
  for (const a of sent.filter((a) => a.urgent)) {
    const key = units.get(a.material)!;
    urgent.set(key, round((urgent.get(key) ?? 0) + a.qty));
  }
  for (const d of r.rows)
    for (const f of d.flows)
      if (f.cumulativeGap) {
        const k = units.get(f.material)!;
        peak.set(k, Math.max(f.cumulativeGap, peak.get(k) ?? 0));
      }
  const amounts = (map: Map<string, number>) =>
    [...map].map(([unit, n]) => n.toLocaleString("zh-CN") + unit).join(" / ") ||
    "—";
  const known = r.summary.filter(
    (s) => s.ship !== null && (!s.incomplete || s.risk === "已完成"),
  );
  const due = known.filter((s) => s.ship! < s.plan || s.late).length;
  return {
    complete: known.reduce((n, s) => n + s.ship!, 0),
    unknown: r.summary.length - known.length,
    atRisk: due,
    affected: known.reduce((n, s) => n + Math.max(0, s.plan - s.ship!), 0),
    stopped: r.rows.filter((d) => d.executed === 0).length,
    urgent: amounts(urgent),
    peak: amounts(peak),
    first: r.summary.flatMap((s) => (s.first ? [s.first] : [])).sort()[0],
    end: known
      .flatMap((s) => (s.ship === s.plan && s.finish ? [s.finish] : []))
      .sort()
      .at(-1),
    cost:
      sent.length && sent.every((a) => a.cost !== null)
        ? round(sent.reduce((n, a) => n + a.cost!, 0))
        : null,
  };
}
// Enumerate adjacent moves within the same style and group. Check the whole
// schedule because other contracts can draw on the same authorised pools.
export function suggest(p: Input, r: Result) {
  const current = evaluate(p, r),
    previous = new Map<string, number>();
  let best:
    | { input: Input; result: Result; gain: number; reason: string }
    | undefined;
  for (const [i, s] of p.segments.entries()) {
    const j = previous.get(s.group);
    previous.set(s.group, i);
    if (j == null || s.locked || p.segments[j].locked) continue;
    const first = p.orders.find((o) => o.id === p.segments[j].order)!,
      second = p.orders.find((o) => o.id === s.order)!;
    if (
      first.style !== second.style ||
      first.contract !== second.contract ||
      first.color === second.color
    )
      continue;
    const trial = structuredClone(p);
    [trial.segments[j], trial.segments[i]] = [
      trial.segments[i],
      trial.segments[j],
    ];
    const input = refreshTransport(p, trial);
    const result = calculate(input),
      m = evaluate(input, result);
    const gain = m.complete - current.complete;
    if (
      gain > (best?.gain ?? 0) &&
      m.atRisk <= current.atRisk &&
      m.unknown <= current.unknown
    ) {
      const changed = result.summary.filter(
        (t, k) =>
          t.start !== r.summary[k].start || t.ship !== r.summary[k].ship,
      );
      best = {
        input,
        result,
        gain,
        reason:
          s.group +
          " · " +
          first.style +
          " 先做" +
          second.color +
          "，再做" +
          first.color +
          "。可出运增加 " +
          gain +
          " 件，停工少 " +
          (current.stopped - m.stopped) +
          " 组日，影响 " +
          changed.map((t) => t.order).join("、") +
          "。换色成本待核。",
      };
    }
  }
  return best;
}

// Replay the suggested lots without booking or dispatching anything. The
// projection carries a matching domestic hold only while simulation is active.
export function withTransport(input: Input) {
  const p = structuredClone(input);
  p.basis = "simulation";
  p.autoTransport = true;
  p.events = p.events.filter((e) => !generated(e));
  const keys = new Set(p.events.map((e) => e.id));
  let n = p.events.length;
  const batches = new Map<string, number>();
  for (const a of calculate(p).advice) {
    if (a.status !== "建议" || !a.eta || !a.depart) continue;
    const previous = batches.get(a.batch);
    if (previous != null) {
      const event = p.events[previous];
      event.qty = round(event.qty! + a.qty);
      continue;
    }
    batches.set(a.batch, p.events.length);
    const m = p.materials.find((m) => m.id === a.material)!;
    while (keys.has("运算-" + n)) n++;
    p.events.push({
      kind: "plan",
      material: m.id,
      id: "运算-" + n++,
      unit: m.unit,
      date: a.eta,
      qty: a.qty,
      mode: a.mode,
      fromDomestic: true,
    });
  }
  return p;
}

function generated(e: Input["events"][number]) {
  return e.kind === "plan" && e.fromDomestic && !e.pinned;
}

// Edit path only. Loading/undo keeps the exact snapshot for comparison.
// Previously saved plans predate the explicit switch. A zero-lot refresh
// must not disable the next recalculation if a shortage later reappears.
export function refreshTransport(previous: Input, next: Input) {
  if (!previous.autoTransport && !previous.events.some((e) => e.fromDomestic))
    return next;
  const prior = new Map(
    previous.events.filter(generated).map((e) => [e.id, e]),
  );
  let edited = false;
  const events = next.events.map((e) => {
    const old = prior.get(e.id);
    if (
      !old ||
      !generated(e) ||
      (old.date === e.date && old.qty === e.qty && old.mode === e.mode)
    )
      return e;
    edited = true;
    return { ...e, pinned: true };
  });
  const nextPlan = { ...next, events, autoTransport: true };
  if (next.basis !== "simulation") {
    nextPlan.events = events.filter((e) => !generated(e));
    return nextPlan;
  }
  // Preserve a manual change without immediately topping it back up.
  if (
    edited &&
    JSON.stringify({ ...previous, events: [] }) ===
      JSON.stringify({ ...next, events: [] }) &&
    JSON.stringify(previous.events.filter((e) => !generated(e))) ===
      JSON.stringify(next.events.filter((e) => !generated(e)))
  )
    return nextPlan;
  return withTransport(nextPlan);
}
