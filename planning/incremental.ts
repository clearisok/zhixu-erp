import { calculate, revision, sortSlots, type Result } from "./engine.ts";
import { validDay, type Input, type Slot, type Warning } from "./model.ts";
import { schedule } from "./schedule.ts";

/** Each connected component is evaluated by the ordinary engine. A reference
 * outside the submitted graph or an ambiguous identity disables partitioning.
 * Idle production groups are still checked by the full calendar pass. */
function components(input: Input) {
  const order = new Map(input.orders.map((o, i) => [o.id, i]));
  const materials = new Set(input.materials.map((m) => m.id));
  if (
    order.size !== input.orders.length ||
    materials.size !== input.materials.length ||
    input.orders.some(
      (o) => !o.id || !validDay(o.due) || !Number.isFinite(o.priority),
    ) ||
    input.groups.some((g) => !Number.isFinite(g.priority))
  )
    return null;

  const parent = input.orders.map((_, i) => i);
  function root(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  function bind(owners: Map<string, number>, id: string, i: number) {
    const other = owners.get(id);
    if (other === undefined) owners.set(id, i);
    else parent[root(i)] = root(other);
  }

  const contracts = new Map<string, number>(),
    groups = new Map<string, number>(),
    pools = new Map<string, number>();
  // Colour totals may span several order lines of one contract. A group
  // reserves queue dates; a pool reserves physical stock across contracts.
  input.orders.forEach((o, i) => bind(contracts, o.contract, i));
  for (const s of input.segments) {
    const i = order.get(s.order);
    if (i === undefined) return null;
    bind(groups, s.group, i);
  }
  for (const u of input.usage) {
    const i = order.get(u.order);
    if (i === undefined || !materials.has(u.material)) return null;
    bind(pools, u.material, i);
  }
  if (
    pools.size !== materials.size ||
    new Set(input.usage.map((u) => u.order)).size !== order.size ||
    new Set(input.segments.map((s) => s.order)).size !== order.size
  )
    return null;
  const events = new Map<string, string>();
  for (const e of input.events) {
    if (!e.id || !materials.has(e.material) || events.has(e.id)) return null;
    events.set(e.id, e.material);
  }
  if (
    input.events.some(
      (e) => e.ref !== undefined && events.get(e.ref) !== e.material,
    )
  )
    return null;

  const parts = new Map<number, Input>();
  function part(i: number) {
    const k = root(i);
    if (!parts.has(k))
      parts.set(k, {
        ...input,
        orders: [],
        materials: [],
        events: [],
        groups: [],
        usage: [],
        segments: [],
      });
    return parts.get(k)!;
  }
  input.orders.forEach((o, i) => part(i).orders.push(o));
  if (parts.size < 2) return null;
  for (const g of input.groups)
    if (groups.has(g.id)) part(groups.get(g.id)!).groups.push(g);
  for (const s of input.segments) part(order.get(s.order)!).segments.push(s);
  for (const m of input.materials) part(pools.get(m.id)!).materials.push(m);
  for (const e of input.events) part(pools.get(e.material)!).events.push(e);
  for (const u of input.usage) part(order.get(u.order)!).usage.push(u);
  return parts.values();
}

// Snapshot every serialized field, including history, permissions, labels,
// resource calendars, event identities, source version and simulation options.
// Never rely on object identity: an editor can mutate an array in place.
function keyOf(part: Input) {
  // Record traversal positions: JSON alone drops undefined object fields
  // and collapses undefined array values into explicit nulls.
  let valid = true,
    position = 0;
  const omitted: [number, string][] = [];
  const key = JSON.stringify(part, (field, value) => {
    if (value === undefined) omitted.push([position, field]);
    position++;
    if (
      typeof value === "number" &&
      (!Number.isFinite(value) || Object.is(value, -0))
    )
      valid = false;
    return value;
  });
  return valid ? JSON.stringify(omitted) + ":" + key : null;
}

function merge(input: Input, slots: Slot[], pieces: Result[]): Result | null {
  const rows = pieces.flatMap((p) => p.rows);
  const index = new Map(rows.map((row) => [row.date + row.segment, row]));
  if (rows.length !== slots.length || index.size !== rows.length) return null;
  sortSlots(input, slots);
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i],
      row = index.get(slot.date + slot.segment);
    if (!row || row.qty !== slot.qty || row.capacity !== slot.capacity)
      return null;
    rows[i] = row;
  }
  const summary = new Map(
    pieces.flatMap((p) => p.summary).map((s) => [s.order, s]),
  );
  const stock = new Map(pieces.flatMap((p) => Object.entries(p.stocks)));
  const materialRank = new Map(input.materials.map((m, i) => [m.id, i]));
  const advice = pieces.flatMap((p) => p.advice);
  advice.sort(
    (a, b) => materialRank.get(a.material)! - materialRank.get(b.material)!,
  );

  // Reconstruct the engine's phase order: ledger by input pool, usage by
  // first occurrence of its order, shortages by first scheduled occurrence
  // of the material, summary by order, dispatch by pool. An unfamiliar warning shape
  // must fall back rather than be dropped or silently reordered.
  const warnings: Warning[] = [];
  for (const m of input.materials) warnings.push(...stock.get(m.id)!.warnings);
  const ledger = new Set(warnings);
  const recipes = new Map<string, Warning[]>(),
    shortages = new Map<string, Warning[]>(),
    summaries = new Map<string, Warning[]>(),
    freight = new Map<string, Warning[]>();
  function add(bucket: Map<string, Warning[]>, id: string, w: Warning) {
    if (!bucket.has(id)) bucket.set(id, []);
    bucket.get(id)!.push(w);
  }
  for (const p of pieces)
    for (const w of p.warnings) {
      if (ledger.has(w)) continue;
      const dated = Object.hasOwn(w, "date"),
        sourced = Object.hasOwn(w, "source");
      if (w.order && !w.material && !sourced) add(summaries, w.order, w);
      else if (!w.material) return null;
      else if (w.order && !dated && sourced) add(recipes, w.order, w);
      else if (w.order && dated && !sourced) add(shortages, w.material, w);
      else if (dated && sourced) add(freight, w.material, w);
      else return null;
    }
  function append(bucket: Map<string, Warning[]>, id: string) {
    const items = bucket.get(id);
    if (items) {
      warnings.push(...items);
      bucket.delete(id);
    }
  }
  if (recipes.size) for (const u of input.usage) append(recipes, u.order);
  if (shortages.size)
    for (const r of rows)
      for (const f of r.flows) append(shortages, f.material);
  if (summaries.size) for (const o of input.orders) append(summaries, o.id);
  for (const m of input.materials) append(freight, m.id);
  if (recipes.size || shortages.size || summaries.size || freight.size)
    return null;

  // Neither the UI nor consumers of a previous calculation own a reference
  // to the next cache generation. Preserve undefined fields in diagnostic rows.
  return structuredClone({
    rows,
    summary: input.orders.map((o) => summary.get(o.id)!),
    stocks: Object.fromEntries(
      input.materials.map((m) => [m.id, stock.get(m.id)!]),
    ),
    advice,
    warnings,
    revision,
    time: new Date().toISOString(),
  });
}

/** One private generation per preview. Use calculate() directly for the API. */
export function createPlanner(): (input: Input) => Result {
  let previous = new Map<string, Result>();
  return (input) => {
    const last = previous;
    previous = new Map();
    if (input.orders.length < 2 || input.orders.length > 100)
      return calculate(input);
    const parts = components(input);
    if (!parts) return calculate(input);
    const { slots, warnings } = schedule(input);
    if (warnings.length) return calculate(input);
    const next = new Map<string, Result>();
    for (const part of parts) {
      const key = keyOf(part);
      if (key === null) return calculate(input);
      next.set(key, last.get(key) ?? calculate(part));
    }
    const result = merge(input, slots, [...next.values()]);
    if (!result) return calculate(input);
    previous = next;
    return result;
  };
}
