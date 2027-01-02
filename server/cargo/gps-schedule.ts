import { freightQuantities, sentShipment } from "./tracking-values.js";
import type { GpsItem, GpsSnapshot, GpsTrack } from "./gps-source.js";

type Plan = GpsTrack["plans"][number];
const risks = [
  "预计晚于上线",
  "待核实",
  "备料偏紧",
  "预计按时",
  "已记到厂",
  "来源已例外",
] as const;
type Level = 0 | 1 | 2 | 3 | 4 | 5;

// Name rules and their precedence follow production.bucket in Cargo-GPS 2.3.
// That system can have its own packing date, per-category offsets and reviews.
// Keep this evidence separate from the fixed-point WeaveOps manual journal.
function category(d: GpsItem) {
  if (/包装|纸箱|胶袋|吊牌|衣架/u.test(d.name)) return "包装";
  if (/主唛|洗标|洗唛|织标|商标/u.test(d.name)) return "唛标";
  if (/里料|里布|衬里/u.test(d.name)) return "里料";
  if (/拉链/u.test(d.name)) return "拉链";
  if (/扣子|钮扣|纽扣|四合扣/u.test(d.name)) return "纽扣";
  return d.kind === "面料" ? "面料" : "default";
}
const tolerance = 1e-6;

export function exposure(
  s: Pick<GpsSnapshot, "day" | "rules">,
  plan: Plan,
  d: GpsItem,
) {
  const kind = category(d);
  const base = (kind === "包装" && plan.pack) || plan.start;
  const deadline = new Date(Date.parse(base) - 86400000 * s.rules[kind])
    .toISOString()
    .slice(0, 10);
  let shipped = 0,
    logged = 0,
    undated = 0,
    unknown = false;
  const result = (rank: Level, reason: string, eta: string | null = null) => ({
    item: d.id,
    name: d.name,
    color: d.color,
    unit: d.unit,
    need: d.need,
    shipped,
    logged,
    undated,
    category: kind === "default" ? "其他" : kind,
    base,
    deadline,
    eta,
    rank,
    risk: risks[rank],
    reason,
  });
  if (d.review && d.accepted === null)
    return result(1, "数量待确认，暂不判断覆盖");
  const dated: { date: string; qty: number }[] = [];
  for (const b of d.batches) {
    if (b.review || b.unitWarning || (!b.freightParts && b.check?.checkCount) || !sentShipment(b, s.day)) {
      unknown = true;
      continue;
    }
    shipped += b.qty;
    if (b.freightParts?.length && !b.freightHeld) {
      for (const part of freightQuantities(b.qty,b.freightParts)) {
        if (part.day) {
          logged += part.n;
          dated.push({date:part.day,qty:part.n});
        } else if (b.eta && b.eta>=s.day) dated.push({date:b.eta,qty:part.n});
        else unknown=true;
      }
    } else if (b.arrived && b.arrivalSource!=="eta") {
      logged += b.qty;
      dated.push({ date: b.arrived, qty: b.qty });
    } else if (b.undated) {
      logged += b.qty;
      undated += b.qty;
    } else if (b.eta && b.eta >= s.day) dated.push({ date: b.eta, qty: b.qty });
    else unknown = true;
  }
  // A quantity review can cap coverage, never create a dated receipt.
  if (d.accepted !== null) {
    shipped = Math.min(shipped, d.accepted);
    logged = Math.min(logged, d.accepted);
    if (d.need !== null && d.accepted + tolerance < d.need)
      return result(1, "确认数量不足");
  }
  if (plan.exceptions.includes(d.id)) return result(5, "来源排单已排除此物料");
  if (
    d.stale ||
    d.blocked ||
    d.unitConflict ||
    !d.unit ||
    d.need === null ||
    d.need <= 0
  )
    return result(1, "来源、需求数量或单位待核对");
  if (undated && logged + tolerance >= d.need)
    return result(4, "含未录日期的历史批次，数量仍需验收");
  let total = undated;
  for (const event of dated.sort((a, b) => a.date.localeCompare(b.date))) {
    total += event.qty;
    if (total + tolerance < d.need) continue;
    if (logged + tolerance >= d.need)
      return result(4, "已记到厂覆盖需求，数量仍需验收", event.date);
    if (event.date > base)
      return result(
        0,
        kind === "包装" && plan.pack ? "预计晚于包装日" : "预计晚于上线日",
        event.date,
      );
    if (event.date > deadline)
      return result(2, "预计晚于备料截止日", event.date);
    return result(3, "预计可在备料截止日前覆盖", event.date);
  }
  return result(1, unknown ? "出运或预计日期待核实" : "已出运未覆盖需求");
}

export function scheduleFor(s: GpsSnapshot, tracks: GpsTrack[]) {
  return tracks
    .flatMap((t) =>
      t.plans.map((plan) => {
        const items = t.items
          .filter((d) => !d.excluded && d.need !== 0)
          .map((d) => exposure(s, plan, d))
          .sort(
            (a, b) =>
              a.rank - b.rank ||
              a.deadline.localeCompare(b.deadline) ||
              a.name.localeCompare(b.name),
          );
        const active = items.filter((d) => d.rank !== 5);
        const rank = !t.active || t.failed ? 1 : (active[0]?.rank ?? 1);
        return {
          id: plan.id,
          track: t.track,
          style: t.style,
          factory: plan.factory,
          line: plan.line,
          start: plan.start,
          end: plan.end,
          pack: plan.pack,
          qty: plan.qty,
          split: t.plans.length > 1,
          rank,
          risk: risks[rank],
          total: active.length,
          issues: active.filter((d) => d.rank <= 2).length,
          estimate:
            active.length && active.every((d) => d.eta)
              ? active
                  .map((d) => d.eta!)
                  .sort()
                  .at(-1)!
              : null,
          deadline: active.map((d) => d.deadline).sort()[0] ?? null,
          items,
        };
      }),
    )
    .sort(
      (a, b) =>
        a.start.localeCompare(b.start) ||
        a.line.localeCompare(b.line) ||
        a.id.localeCompare(b.id),
    );
}
