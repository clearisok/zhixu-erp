import { late, work } from "./planning-engine.js";
import { dueDay } from "./planning-ranking.js";
import { materialCheck } from "./planning-stock.js";
import { atSlot } from "./line-readiness.js";
import { continuity } from "./line-continuity.js";
import { supply } from "./line-supply.js";
import { afterClosing } from "./line-feedback.js";
import { defaultPlace } from "./line-next.js";
import {
  applyEdit,
  booking,
  checkPlan,
  compareKey,
  conflict,
  lines,
  orderStock,
  requireLine,
  resumeRule,
  unallocated,
} from "./line-plan.js";
import type { Plan, Line, Seed, LinkChoice } from "./line-types.js";
import { factoryDate } from "./line-board-display.js";

export function withFacts(plan: Plan, facts: Line[]) {
  const byId = new Map(facts.map((l) => [l.id, l]));
  return { ...plan, stocks: afterClosing(plan, facts), slots: plan.slots.map((x) => byId.get(x.id) ?? x) };
}

export function linkMaterial(plan: Plan, row: Seed, s: Line) {
  const gate = supply(plan, { ...row, q: s.q, p: s.daily }).gate;
  if (!gate) return materialCheck(s.q, s.daily, s.start, orderStock(plan, row));
  const check = atSlot(gate, s.start);
  const curve = continuity(s.start, s.daily, s.q, gate.e.now, gate.e.steps);
  return check.tone !== "good" && curve.short > 0 && !!curve.atStart
    ? { ...check, label: "预计缺 " + curve.short.toLocaleString("zh-CN") + " 件", tone: "bad" as const }
    : check;
}

const future = (p: Plan, no: number) => lines(p, no).filter((l) => l.state === "planned");
const delta = (x: string, y: string) => Math.round((Date.parse(x) - Date.parse(y)) / 86400000);
export function links(plan: Plan, rows: Seed[], group: number, smart: boolean, today = factoryDate()) {
  const groups = plan.groups.map((g) => g.groupNo);
  requireLine(groups.includes(group), "请选择生产组");
  const index = new Map(rows.map((r) => [r.j, r]));
  const original = new Map(plan.slots.map((t) => [t.id, t]));
  const queue = future(plan, group);
  const cache = new Map<string, ReturnType<typeof linkMaterial>>();
  const kit = (l: Line) => {
    const k = l.id + " " + l.start;
    if (!cache.has(k)) cache.set(k, linkMaterial(plan, index.get(l.order)!, l));
    return cache.get(k)!;
  };
  const anchor = lines(plan, group)
    .filter((l) => l.state !== "planned")
    .at(-1);
  const rush = anchor?.pauseRule?.kind === "rush" ? anchor.pauseRule.rushId : undefined;
  const start = work(anchor && anchor.end > today ? anchor.end : today, 0);
  const assess = (next: Plan, label: string) => {
    const seq = future(next, group);
    const changed = next.slots.filter((l) => {
      const was = original.get(l.id)!;
      return l.state === "planned" && (l.start !== was.start || l.end !== was.end || l.group !== was.group);
    });
    const effects = changed.map((line) => {
      const old = original.get(line.id)!,
        row = index.get(line.order)!;
      return { old, line, row, mat: kit(line), late: late(row, line.end), was: late(row, old.end), due: dueDay(row) };
    });
    const moved = effects.filter((e) => e.old.group !== e.line.group).length;
    const added = effects.filter((e) => e.late && !e.was).length;
    const worse = effects.filter((e) => e.was && e.late > e.was).length;
    const saved = effects.filter((e) => !e.late && e.was).length;
    const days = effects.reduce((v, e) => v + e.late - e.was, 0);
    const missing = effects.filter((e) => !e.due).length;
    const blocked = effects.filter((e) => e.mat.tone === "bad").length;
    const unsure = effects.filter((e) => e.mat.tone === "muted").length;
    const clash = conflict(next, group);
    const idle = seq.length ? Math.max(0, delta(seq[0].start, start)) : 0;
    const invalid = seq.filter((l) => {
      const r = index.get(l.order)!;
      return l.start < start || l.start < (supply(plan, { ...r, q: l.q, p: l.daily }).gate?.floor || "");
    }).length;
    const risk = effects.reduce((v, e) => v + Number(e.mat.tone === "bad") - Number(kit(e.old).tone === "bad"), 0);
    const tail = seq.at(-1)?.end || start;
    const key = [
      Number(clash),
      invalid,
      3 * (added - saved) + days,
      added - saved,
      worse,
      risk,
      moved,
      idle,
      Date.parse(tail),
      missing,
      changed.length,
    ];
    const signature = JSON.stringify([
      group,
      today,
      effects.map((e) => [e.line.id, e.line.group, e.line.start, e.line.end, e.mat.label, e.late]),
    ]);
    return {
      plan: next,
      label,
      effects,
      added,
      worse,
      saved,
      days,
      missing,
      blocked,
      unsure,
      clash,
      idle,
      tail,
      key,
      signature,
    };
  };
  const keep = assess(plan, "原排期");
  const compact = (p: Plan, advance = true) => applyEdit(p, rows, { kind: "reflow", group, advance, from: today });
  let normal = keep,
    err = "";
  try {
    normal = assess(compact(plan, !keep.clash), "按原序");
  } catch (e) {
    err = (e as Error).message;
  }
  let best = keep;
  let tested = 0;
  const consider = (candidate: Plan, label: string) => {
    if (rush && future(candidate, group)[0]?.id !== rush) return;
    if (conflict(candidate, group)) return;
    checkPlan(candidate, rows);
    const result = assess(candidate, label);
    tested++;
    if (compareKey(result.key, best.key) < 0 || (rush && future(best.plan, group)[0]?.id !== rush)) best = result;
  };
  const place = (p: Plan, l: Line, no: number, before: Line | undefined) =>
    applyEdit(p, rows, {
      kind: "place",
      group: no,
      id: l.id,
      order: l.order,
      before: before?.id ?? null,
      q: l.q,
      daily: l.daily,
      earliest: l.earliest && l.earliest > today ? l.earliest : today,
      details: l.details || "",
      capacity: true,
      wait: true,
    });
  const attempt = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      // Invalid capacity, material or release combinations are not alternatives.
      if (!(e instanceof Error) || !/^[\d\u4e00-\u9fff]/.test(e.message)) throw e;
    }
  };
  if (smart && queue.length) {
    if (!err) consider(normal.plan, "按原序");
    if (keep.clash) attempt(() => consider(compact(plan), "压缩空档"));
    const lead = queue[0];
    if (rush) {
      const urgent = queue.find((l) => l.id === rush);
      if (urgent) attempt(() => consider(compact(urgent === lead ? plan : place(plan, urgent, group, lead)), "急单优先"));
    } else if (keep.clash || normal.added || normal.worse || kit(lead).tone === "bad" || normal.idle > 0) {
      // Limit local permutations to the first few transitions. Use the same booking
      // rules as a manual drag, then recompute the entire affected queue.
      for (let i = 1; i <= Math.min(5, queue.length - 1); i++) {
        attempt(() =>
          consider(compact(place(plan, lead, group, queue[i + 1])), index.get(lead.order)!.d + " 改排第 " + (i + 1) + " 款"),
        );
        if (i > 1) attempt(() => consider(compact(place(plan, queue[i], group, lead)), index.get(queue[i].order)!.d + " 优先"));
      }
      if (best.clash || best.added > best.saved || best.days > 0) {
        const urgent = normal.effects.find((e) => e.late > e.was)?.old || lead;
        for (const no of groups) {
          if (no === group || conflict(plan, no)) continue;
          const target = future(plan, no);
          const locked = lines(plan, no)
            .filter((t) => t.state !== "planned")
            .at(-1);
          if (locked?.pauseRule?.rushId === target[0]?.id && locked?.pauseRule?.rushId) continue;
          if (locked && dueDay(index.get(urgent.order)!) && locked.end >= dueDay(index.get(urgent.order)!)) continue;
          for (const before of target.length ? target.slice(0, 3) : [undefined]) {
            attempt(() => {
              const changed = place(plan, urgent, no, before);
              if (conflict(changed, no)) return;
              const candidate = compact(changed);
              const moved = candidate.slots.find((l) => l.id === urgent.id)!;
              if (kit(moved).tone === "bad" || late(index.get(moved.order)!, moved.end)) return;
              consider(candidate, index.get(urgent.order)!.d + " 转 " + no + " 组");
            });
          }
        }
      }
    }
  }
  return { keep, normal, best, tested, err };
}

export function applyLink(p: Plan, rows: Seed[], no: number, choice: LinkChoice, today = factoryDate()) {
  requireLine(choice && (choice.policy === "smart" || choice.policy === "shift"), "请重新选择衔接方案");
  const result = links(p, rows, no, choice.policy === "smart", today);
  const chosen = choice.policy === "smart" ? result.best : result.normal;
  requireLine(
    chosen.effects.length && !chosen.clash && chosen.signature === choice.signature,
    "排期或物料已更新，请重新预览衔接",
  );
  return chosen.plan;
}

export function returnRisk(plan: Plan, rows: Seed[], s: Line) {
  const groups = plan.groups.map((g) => g.groupNo);
  if (s.state !== "paused") return "";
  const { floor, hold, transfer, rush } = resumeRule(plan, s);
  if (hold) return hold;
  const row = rows.find((r) => r.j === s.order)!;
  const q = unallocated(plan, s);
  if (!q) return "";
  let earliest = "",
    label = transfer ? "转组试算" : "余量试算";
  if (rush) {
    // Use the same ranked insertion as single-order preview, including effects on later work.
    const edit = { ...defaultPlace(plan, row, s.group), q, daily: s.daily };
    const best = booking(plan, rows, edit, true).preferred;
    if (best) {
      earliest = best.end;
      label = best.no === rush.group ? "急单后" : "跨组试算";
    }
  } else
    for (const no of transfer ? groups.filter((g) => g !== s.group) : [s.group]) {
      const before = future(plan, no)[0];
      try {
        const candidate = applyEdit(plan, rows, {
          kind: "place",
          id: 0,
          order: s.order,
          group: no,
          before: before?.id ?? null,
          q,
          daily: s.daily,
          earliest: floor,
          wait: true,
          capacity: true,
          details: "",
        });
        const end = candidate.slots.find((t) => t.id === plan.next)!.end;
        if (!earliest || earliest > end) earliest = end;
      } catch {
        continue;
      }
    }
  if (!earliest) return "暂时无合适位置";
  const days = late(row, earliest);
  return (
    label +
    " " +
    earliest.slice(5).replace("-", "/") +
    " 下线 · " +
    (!dueDay(row) ? "离厂待核" : days ? "晚 " + days + " 天" : "可按期")
  );
}
