import { atSlot, gateName } from "./line-readiness.js";
import { work, late } from "./planning-engine.js";
import { dueDay, type Slot } from "./planning-ranking.js";
import { applyEdit, booking, checkPlan, compareKey, pendingQty, requireLine } from "./line-plan.js";
import { capacityPlan, riskStats } from "./line-risk.js";
import { noDelay, priorities, previousWork, type Dispatch } from "./line-next.js";
import { type Plan, type Seed, type BatchSpec, type Line } from "./line-types.js";
import { shortDate } from "./planning-options.js";

type Pick = {
  order: number;
  id: number;
  safe: number;
  total: number;
  changed: number;
  worse: number;
  days: number;
  why: string;
  warning: string;
  backtrack: boolean;
};
type Step = { plan: Plan; list: Pick[] };
type Policy = "continuity" | "buffer" | "capacity" | "steady" | "stable";
const later = (a: string, b: string) => (a > b ? a : b);
const materialOK = (t: Dispatch) => (t.mat.gate ? t.mat.gate.kind === "ready" : t.mat.full) && !t.alert;
export function trialBasis(current: Plan, rows: Seed[], spec: BatchSpec) {
  requireLine(
    spec &&
      spec.basis === "pending" &&
      typeof spec.readyOnly === "boolean" &&
      Array.isArray(spec.ids) &&
      spec.ids.length > 0 &&
      spec.ids.length <= rows.length &&
      new Set(spec.ids).size === spec.ids.length,
    "请先选择要试排的订单",
  );
  const basis = current;
  for (const j of spec.ids) {
    const r = rows.find((t) => t.j === j);
    requireLine(r && pendingQty(basis, r) > 0, "部分订单已不在待排区，请重读计划");
  }
  checkPlan(basis, rows, true);
  return basis;
}

function guardEnd(b: Slot, daily: number, q: number, forecast: Map<number, string>) {
  const limit = b.prev && forecast.get(b.prev);
  if (!limit || limit <= b.start) return b.end;
  return work(work(limit, 0), q <= daily / 2 ? 0 : Math.ceil(q / daily));
}
function choose(
  p: Plan,
  rows: Seed[],
  task: Dispatch,
  policy: Policy,
  onlyReady: boolean,
  opening: boolean,
  anchor?: Line,
): Step {
  const { r, edit, mat, day } = task;
  // A small pull-forward limit avoids producing later deliveries months in advance.
  // A multi-drop order must leave room for its first dispatch and adjacent colours.
  const ahead = policy !== "capacity" && task.alert ? 17 : 25;
  const cap = day && !task.urgent && !task.back && (r.batches?.length || 0) < 2 ? previousWork(day, ahead) : "";
  const earliest = later(edit.earliest, anchor?.start ?? cap);
  const ranked = booking(p, rows, { ...edit, earliest }, true);
  const options = ranked.ranking.all;
  const pressure = capacityPlan(p);
  const forecast = new Map(pressure.slots.map((s) => [s.id, s.end]));
  const shadow =
    policy === "capacity" || policy === "steady"
      ? new Map(booking(pressure, rows, { ...edit, earliest }, true).ranking.all.map((b) => [b.no + ":" + b.before, b]))
      : null;
  const rate = (b: Slot) => {
    const alt = shadow?.get(b.no + ":" + b.before);
    const predicted = guardEnd(b, edit.daily, edit.q, forecast);
    const lag = late(r, predicted);
    const exp = Number(b.margin === 0) + b.tight;

    const atRisk = alt ? alt.added + Number(alt.late > 0) : Number(lag > b.late);
    const lateCount = b.added + Number(b.late > 0);
    const spill = b.late + b.lateDays;
    const cost = [
      Number(b.material.tone === "bad"),
      lateCount,
      spill,
      b.worse,
      b.batchRisk,
      b.stockRisk,
      b.unknown,
      Number(b.overlap),
    ];
    if (onlyReady && (!noDelay(b) || lag || b.tight || !b.margin || b.changed || b.unknown)) return [99];
    // On the first few scarce openings, do not spend a slot needed by the next long run.
    if (anchor) return [...cost, Number(b.no !== anchor.group), Number(b.start !== anchor.start), exp, b.changed, b.shifted];
    if (opening) return [...cost, exp];
    if (policy === "steady")
      return [
        ...cost,
        atRisk,
        exp,
        Number(b.margin === 1),
        Number(b.margin === 2),
        b.changed,
        -Number(b.adjacent),
        -Number(b.sameClient),
        b.shifted,
      ];
    if (policy === "capacity") {
      const buffer = Number(b.margin === 1 || b.margin === 2);
      const tight = alt ? Number(alt.margin === 0) + alt.tight : 0;
      const close = Number(alt?.margin === 1 || alt?.margin === 2);
      return [
        ...cost,
        atRisk,
        alt ? alt.lateDays + alt.late : lag,
        exp,
        buffer,
        b.changed,
        -Number(b.sameClient),
        tight,
        close,
        Number(b.margin !== null && b.margin <= 3),
        -Number(b.adjacent),
        b.shifted,
      ];
    }
    return policy === "continuity"
      ? [...cost, exp, atRisk, lag]
      : [
          ...cost,
          exp,
          Number(b.margin === 1),
          Number(b.margin === 2),
          b.changed,
          -Number(b.adjacent),
          -Number(b.sameClient),
          b.shifted,
        ];
  };
  let pick: Slot | undefined,
    key: number[] = [];
  for (const b of options) {
    const rating = rate(b);
    if (rating[0] === 99) continue;
    if (!pick || compareKey(rating, key) < 0) {
      pick = b;
      key = rating;
    }
  }
  const safe = options.filter(noDelay).length;
  if (!pick) {
    return {
      plan: p,
      list: [
        {
          order: r.j,
          id: 0,
          total: options.length,
          safe,
          changed: 0,
          worse: 0,
          days: 0,
          why: "",
          warning: "没有符合条件的位置",
          backtrack: false,
        },
      ],
    };
  }
  const b = pick;
  const future = applyEdit(p, rows, { ...edit, earliest, group: b.no, before: b.before });
  const evidence = [
    task.urgent ? "加急" : task.back ? "余量返排" : "",
    day ? "最迟 " + shortDate(day) + " 开工" : "缺离厂日",
    mat.date ? mat.source + " " + shortDate(mat.date) : "",
    anchor ? "按原组与交接日复核" : cap > edit.earliest ? "控制早产" : "",
    mat.gate && mat.gate.kind !== "ready" ? "只比较产能和交期" : safe + " / " + options.length + " 个位置不增晚交且无已知断料",
    b.adjacent ? "近款衔接" : b.sameClient ? "同客经验" : "",
    b.changed ? b.changed + " 段改期" : "后单不改期",
  ].filter(Boolean);
  const why = evidence.join(" · ");
  const warning = [
    !day ? "无离厂日" : "",
    task.alert,
    task.r.estimated ? "日产估算" : "",
    b.material.tone === "bad" ? b.material.label : "",
    b.worse || b.added ? "后单多晚 " + b.lateDays + " 天" : "",
    b.stockRisk ? "后单供料风险" : "",
    b.batchRisk ? "分批风险" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    plan: future,
    list: [
      {
        order: r.j,
        id: p.next,
        total: options.length,
        safe,
        changed: b.changed,
        worse: b.added + b.worse,
        days: b.lateDays,
        why,
        warning,
        backtrack: false,
      },
    ],
  };
}
function score(p: Plan, rows: Seed[], basis: Plan) {
  const stats = riskStats(p, rows),
    hard = riskStats(capacityPlan(p), rows);
  const old = new Map(basis.slots.map((s) => [s.id, s]));
  const map = new Map(rows.map((r) => [r.j, r]));
  let moved = 0,
    close = 0,
    early = 0;
  for (const s of p.slots) {
    if (s.state !== "planned") continue;
    const before = old.get(s.id);
    if (before && (s.end !== before.end || s.start !== before.start)) moved++;
    const d = dueDay(map.get(s.order)!);
    if (!d) continue;
    const gap = (Date.parse(d) - Date.parse(s.end)) / 86400000;
    if (gap >= 1 && gap <= 2) close++;
    if (gap > 30) early++;
  }
  return [stats.late, stats.days, hard.late, hard.days, stats.tight, hard.tight, close, moved, early];
}

function dispatch(
  basis: Plan,
  rows: Seed[],
  tasks: Dispatch[],
  policy: Policy,
  onlyReady: boolean,
  checkWindow = true,
  anchors?: Map<number, Line>,
) {
  const plans = [basis],
    list: Pick[] = [];
  const queue: Dispatch[] = [];
  let revisits = 0;
  for (const task of tasks) {
    const p = plans.at(-1)!;
    const open = queue.length < 3;
    const step = choose(p, rows, task, policy, onlyReady, open, anchors?.get(task.r.j));
    const item = step.list[0];
    const at = step.plan.slots.find((s) => s.id === item.id);
    // Reconsider a bounded block only when a safe slot was unavailable. Plans here are snapshots, never production writes.
    if (
      at &&
      checkWindow &&
      !onlyReady &&
      queue.length &&
      revisits < 5 &&
      ((!item.safe && task.day) ||
        item.worse ||
        late(task.r, at.end) ||
        (policy === "steady" && task.due === at.end && task.edit.earliest < at.start))
    ) {
      const n = Math.max(0, queue.length - 4);
      const previous = queue.slice(n);
      let best = score(step.plan, rows, basis);
      let replacement: { steps: Step[]; items: Dispatch[] } | undefined;
      for (let i = 0; i < previous.length; i++) {
        const items = [...previous.slice(0, i), task, ...previous.slice(i)];
        if (previous.slice(i).some((x) => x.urgent && !task.urgent)) continue;
        let p0 = plans[n];
        const steps: Step[] = [];
        for (const t of items) {
          const result = choose(p0, rows, t, policy, false, n + steps.length < 3);
          if (!result.list[0].id) break;
          p0 = result.plan;
          steps.push(result);
        }
        if (steps.length !== items.length) continue;
        const value = score(p0, rows, basis);
        if (compareKey(value, best) < 0) {
          best = value;
          replacement = { items, steps };
        }
      }
      revisits++;
      if (replacement) {
        queue.splice(n, queue.length - n, ...replacement.items);
        plans.splice(n + 1, plans.length - n - 1, ...replacement.steps.map((t) => t.plan));
        list.splice(n, list.length - n, ...replacement.steps.map((t) => ({ ...t.list[0], backtrack: true })));
        continue;
      }
    }
    plans.push(step.plan);
    queue.push(task);
    list.push(item);
  }
  return { plan: plans.at(-1)!, list, revisits, policy };
}

// Give near-deadline jobs a second pass. Test the resulting whole queue, not a local slot score.
// The small study window only touches this batch, never releases live work and never adds quantity.
function revise(plan: Plan, basis: Plan, list: Pick[], rows: Seed[], tasks: Dispatch[]) {
  const chosen = new Map(list.map((t) => [t.id, t]));
  const directory = new Map(tasks.map((t) => [t.r.j, t]));
  let value = score(plan, rows, basis),
    examined = 0,
    improved = 0;
  const stress = capacityPlan(plan);
  for (const s of stress.slots) {
    const job = directory.get(s.order),
      entry = chosen.get(s.id);
    if (!entry || !job?.due || job.back || job.urgent || s.end < job.due || examined >= 20) continue;
    const present = plan.slots.find((t) => t.id === s.id)!;
    const remaining = { ...plan, slots: plan.slots.filter((t) => t.id !== s.id) };
    const edit = { ...job.edit, earliest: present.earliest || job.edit.earliest };
    const candidates = booking(remaining, rows, edit, true).ranking.all;
    examined++;
    let better: Plan | undefined;
    for (const b of candidates.filter((b) => noDelay(b) && b.margin !== null && b.margin > 0).slice(0, 24)) {
      const alternative = applyEdit(plan, rows, { ...edit, id: s.id, group: b.no, before: b.before });
      const cost = score(alternative, rows, basis);
      if (compareKey(cost, value) < 0) {
        better = alternative;
        value = cost;
      }
    }
    // A movable predecessor may be using the only opening for this job.
    // Test releasing that spot, pulling forward the tight job and reinserting the predecessor.
    const group = plan.slots.filter((t) => t.group === present.group);
    const at = group.indexOf(present),
      prior = group[at - 1],
      priorJob = prior && directory.get(prior.order);
    let relocated: Pick | undefined;
    if (!better && priorJob && chosen.has(prior.id) && !priorJob.urgent && !priorJob.back && edit.earliest < present.start) {
      const gap = { ...plan, slots: plan.slots.filter((t) => t.id !== prior.id) };
      const pull = applyEdit(gap, rows, { ...edit, id: s.id, group: present.group, before: group[at + 1]?.id ?? null });
      const front = pull.slots.find((t) => t.id === s.id)!;
      if (front.end < present.end) {
        const retry = { ...priorJob.edit, earliest: prior.earliest || priorJob.edit.earliest };
        const options = booking(pull, rows, retry, true).ranking.all;
        for (const b of options.filter(noDelay).slice(0, 24)) {
          const trial = applyEdit(pull, rows, { ...retry, group: b.no, before: b.before });
          const alternative = {
            ...trial,
            next: plan.next,
            slots: trial.slots.map((t) => (t.id === plan.next ? { ...t, id: prior.id } : t)),
          };
          const cost = score(alternative, rows, basis);
          if (compareKey(cost, value) < 0) {
            better = alternative;
            value = cost;
            relocated = chosen.get(prior.id);
          }
        }
      }
    }
    if (better) {
      if (relocated) {
        relocated.backtrack = true;
        relocated.why = "为临期后单让出时段，复核全厂影响后重新选位";
      }
      plan = better;
      improved++;
      entry.backtrack = true;
      entry.why = "按全厂交期和日产复核后重新选位 · " + entry.safe + " 个初选位置不增晚交";
    }
  }
  return { plan, examined, improved };
}
export function buildTrial(current: Plan, rows: Seed[], spec: BatchSpec) {
  const basis = trialBasis(current, rows, spec);
  const all = priorities(basis, rows, new Set(spec.ids));
  const mode = spec.materialMode ?? "ready";
  requireLine(["ready", "conditional", "forecast"].includes(mode), "请选择物料范围");
  const tasks = all.filter((t) => {
    if (t.hold) return false;
    const kind = t.mat.gate?.kind;
    if (!t.edit.daily) return false;
    if (kind && kind !== "ready" && mode !== "forecast" && (mode !== "conditional" || kind === "gap")) return false;
    return !spec.readyOnly || (materialOK(t) && t.day && !t.r.estimated);
  });
  const skipped = all
    .filter((t) => !tasks.includes(t))
    .map((t) => ({
      order: t.r.j,
      id: 0,
      total: 0,
      safe: 0,
      changed: 0,
      worse: 0,
      days: 0,
      why: "",
      warning: !t.edit.daily
        ? "请单张填写日产"
        : t.alert || (!t.day ? "缺离厂日" : t.r.estimated ? "日产待核" : "实收数量未足量确认"),
      backtrack: false,
    }));
  const policies: Policy[] = spec.readyOnly ? ["capacity"] : ["buffer", "capacity", "continuity", "steady"];
  // Compare a bounded opening window on exactly the same base. An urgent job may never lose priority.
  const opening = tasks.slice(0, 5);
  const trials =
    spec.readyOnly || opening.length < 2
      ? []
      : opening
          .flatMap((task, i) => {
            if (task.urgent !== opening[0].urgent) return [];
            const chain = [task, ...opening.filter((other) => other !== task)];
            const candidate = dispatch(basis, rows, chain, "capacity", false, false);
            const cost = score(candidate.plan, rows, basis);
            return [{ index: i, order: chain.map((x) => x.r.j), cost }];
          })
          .sort((a, b) => compareKey(a.cost, b.cost));
  const choices = policies.map((policy) => {
    const lead = policy === "continuity" && trials.length ? trials[0].index : 0;
    const order = lead ? [tasks[lead], ...tasks.filter((_, i) => i !== lead)] : tasks;
    const result = dispatch(basis, rows, order, policy, spec.readyOnly);
    const revision = spec.readyOnly
      ? { plan: result.plan, examined: 0, improved: 0 }
      : revise(result.plan, basis, result.list, rows, tasks);
    return { ...result, ...revision, cost: score(revision.plan, rows, basis) };
  });
  choices.sort((a, b) => compareKey(a.cost, b.cost));
  const best = choices[0];
  const revision = best;
  let plan = revision.plan;
  const list = [...best.list, ...skipped];
  const byId = new Map(list.filter((t) => t.id).map((t) => [t.id, t]));
  const news = plan.slots.map((s) => {
    const entry = byId.get(s.id);
    if (!entry) return s;
    return { ...s, id: entry.id, initialAdvice: entry.why };
  });
  plan = { ...plan, slots: news, next: Math.max(plan.next, current.next) };
  checkPlan(plan, rows, true);
  const materials = all.flatMap((t) => {
    const gate = t.mat.gate;
    if (!gate) return [];
    const pick = list.find((s) => s.order === t.r.j)!;
    const slot = plan.slots.find((s) => s.id === pick.id);
    const check = atSlot(gate, slot?.start || t.edit.earliest);
    if (slot && gate.kind === "ready") requireLine(check.tone === "good", "排期不能覆盖连续生产，请重新试排");
    const label = gateName(gate.kind);
    if (slot) {
      pick.why = label + " · " + check.detail + " · " + pick.why;
      pick.warning = pick.warning
        .replace(gate.explain, "")
        .split(" · ")
        .map((s) => s.trim())
        .filter((s) => s && s !== check.label)
        .join(" · ");
      slot.initialAdvice = pick.why;
    }
    return [
      {
        order: t.r.j,
        kind: gate.kind,
        label,
        reason: gate.explain,
        detail: check.detail,
        asOf: gate.e.asOf,
        issue: gate.e.issue,
      },
    ];
  });
  const stress = capacityPlan(plan);
  const alternatives = choices.map(({ policy, cost }) => ({ policy, cost }));
  return {
    plan,
    list,
    materials,
    trials,
    stats: riskStats(plan, rows),
    forecast: riskStats(stress, rows),
    alternatives,
    examined: revision.examined,
    improved: revision.improved,
    policy: best.policy,
    revisits: best.revisits,
  };
}
export type BatchPreview = ReturnType<typeof buildTrial> & { digest: string };
