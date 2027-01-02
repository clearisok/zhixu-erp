import { factoryDate } from "./line-board-display.js";
import { validDate, whole } from "./planning-stock.js";
import { continuity } from "./line-continuity.js";

export type KitColor = { name: string; qty: number };
export type KitLot = {
  qty: number | null;
  date: string;
  eta: string;
  arrived: string;
  undated: boolean;
  review: boolean;
  mode: string;
  invoice: string;
  origin?: string;
  waiting?: boolean;
  extra?: number | null;
};
export type KitMaterial = {
  name: string;
  spec: string;
  color: string;
  unit: string;
  kind: string;
  way: string;
  need: number | null;
  issue: string;
  outbound?: number | null;
  demandState?: string;
  sizes?: string;
  bom: { garment: string; applicable: number | null; net: number | null; gross: number | null; loss: number | null } | null;
  lots: KitLot[];
};
export type KitContract = { contract: string; qty: number; issue: string; colors: KitColor[]; materials: KitMaterial[] };
export type KitData = {
  asOf: string;
  captured?: string;
  checked?: string;
  contracts: KitContract[];
  missing: string[];
  shared: string[];
};
export type Phase = "面料" | "上线" | "包装";
export const labelKey = (s: string) => s.normalize("NFKC").toUpperCase().replace(/\s/g, "");
const positive = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const add = (a: number, b: number) => Math.round((a + b) * 1e6) / 1e6;
const total = (a: KitLot[]) => a.reduce((q, l) => add(q, l.qty || 0), 0);
const equal = (a: string, b: string) => !!a && labelKey(a) === labelKey(b);

export function selectColor(c: KitContract, requested: string) {
  if (c.colors.length === 1) return 0;
  const parts = requested
    .split(/[+、,，/]/)
    .map(labelKey)
    .filter(Boolean);
  const choices = c.colors
    .map((x, i) => ({ x, i }))
    .filter(({ x }) =>
      parts.some((p) => {
        const name = labelKey(x.name);
        const code = name.match(/^(\d{3,})(?=[^\d])/u)?.[1];
        return name === p || (!!code && p.startsWith(code + "色")) || p === name.replace(/^\d+/, "");
      }),
    );
  return choices.length === 1 && parts.length === 1 ? choices[0].i : -1;
}

// Use garment colours first. A fabric colour may identify one of several explicitly
// listed garment colours only when that colour's applicable quantity agrees.
function attribution(c: KitContract, m: KitMaterial) {
  const b = m.bom,
    all = c.colors.map((_, i) => i);
  const colorNames = (b?.garment || "")
    .split(/[,，、;；|]/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const matched = all.filter(
    (i) => colorNames.some((s) => equal(c.colors[i].name, s)) || equal(c.colors[i].name, b?.garment || ""),
  );
  const tone = all.filter((i) => equal(c.colors[i].name, m.color));
  const n = b?.applicable;
  let colors: number[] = [],
    how = "";
  if (all.length === 1 && (!colorNames.length || matched.length)) {
    colors = [0];
    how = "单色合同";
  } else if (matched.length === 1 && colorNames.length === 1 && (!n || n <= c.colors[matched[0]].qty)) {
    colors = matched;
    how = "成衣色";
  } else if (
    matched.length > 1 &&
    matched.length === colorNames.length &&
    matched.reduce((v, i) => v + c.colors[i].qty, 0) === n
  ) {
    colors = matched;
    how = "共用料按色量分摊";
  } else if (tone.length === 1 && matched.includes(tone[0]) && n === c.colors[tone[0]].qty) {
    colors = tone;
    how = "料色和适用量";
  } else if (!colorNames.length && n === c.qty) {
    colors = all;
    how = "共用料按色量分摊";
  }
  const sum = colors.reduce((q, i) => q + c.colors[i].qty, 0);
  const applicable = positive(n) ? n : sum;
  const partial = applicable > 0 && applicable < sum;
  if (partial) how += " · 按尺码或部位占比估算";
  return { colors, how, sum, applicable, partial };
}
function consumption(m: KitMaterial, qty: number) {
  const v = m.bom,
    gross = v?.gross,
    need = m.need;
  const adjusted = positive(v?.net) && v?.loss != null && v.loss >= 0 ? v.net * (1 + v.loss / 100) : 0;
  const consistent = (n: number) => !positive(need) || Math.abs(n * qty - need) <= Math.max(1, qty * 0.000001);
  if (!positive(qty)) return { rate: 0, source: "缺适用量" };
  if (
    positive(gross) &&
    consistent(gross) &&
    (!adjusted || Math.abs(gross - adjusted) <= Math.max(0.000001, adjusted * 0.0001))
  )
    return { rate: gross, source: "含损单耗" };
  if (positive(adjusted) && consistent(adjusted)) return { rate: adjusted, source: "净耗 × (1 + 损耗率)" };
  if (positive(need)) return { rate: need / qty, source: "需求量 ÷ 适用件数" };
  return { rate: 0, source: "单耗待核" };
}
export function lotState(l: KitLot, asOf: string) {
  if (
    l.review ||
    !validDate(l.date) ||
    !positive(l.qty) ||
    (l.arrived && (!validDate(l.arrived) || l.arrived > asOf || l.arrived < l.date))
  )
    return "待核";
  if (l.waiting || l.date > asOf) return "计划发运";
  if (l.origin === "eta") return "预计日补录";
  if (l.arrived || l.undated) return "已记到厂";
  if (!validDate(l.eta) || l.eta < l.date) return "到期未定";
  return l.eta < factoryDate() ? "过期待核" : "预计到柬";
}
function phase(m: KitMaterial): Phase {
  if (m.kind === "面料") return "面料";
  if (/包装|拷贝纸|衬板纸|纸箱|胶袋|吊牌|挂牌|吊粒|裤架|封箱胶带|衣架|防盗扣|贴纸|箱唛/.test(m.name)) return "包装";
  return "上线";
}
export function describeKit(c: KitContract, asOf: string) {
  return c.materials.map((m, i) => {
    const origin = attribution(c, m),
      usage = consumption(m, origin.applicable);
    const lots = m.lots.map((l) => ({ ...l, state: lotState(l, asOf) }));
    const arrived = lots.filter((l) => l.state === "已记到厂");
    const transit = lots.filter((l) => ["预计到柬", "过期待核", "到期未定"].includes(l.state));
    const pending = lots.filter((l) => l.state === "计划发运");
    const received = total(arrived),
      open = total(transit);
    const reason =
      c.issue ||
      m.issue ||
      (!origin.colors.length ? "成衣色待分配" : "") ||
      (!usage.rate ? "单耗待核" : "") ||
      (!m.unit ? "单位待核" : "") ||
      (origin.applicable > origin.sum ? "适用量待核" : "") ||
      (lots.some((l) => l.state === "待核") ? "批次待核" : "");
    return {
      ...m,
      ...origin,
      ...usage,
      id: i,
      phase: phase(m),
      reason,
      lots,
      received,
      open,
      reserved: total(pending),
      imputed: total(lots.filter((l) => l.state === "预计日补录")),
      undated: total(arrived.filter((l) => l.undated)),
      expired: total(transit.filter((l) => l.state === "过期待核")),
      forecast: transit.filter((l) => l.state === "预计到柬"),
      transit,
    };
  });
}
export type KitItem = ReturnType<typeof describeKit>[number];
export function supported(m: KitItem, color: KitColor, amount: number) {
  if (m.reason || !positive(m.rate) || !m.sum || !m.applicable || amount < 0 || !Number.isFinite(amount)) return null;
  // For shared material, partition by garment mix before rounding; size-specific material
  // contributes only its own applicable fraction to an average garment in this colour.
  return Math.min(color.qty, Math.floor((amount * color.qty) / (m.rate * m.applicable) + 1e-8));
}
export function colorView(items: KitItem[], color: KitColor, index: number, stage: Phase, includeLate = false) {
  const all = items.filter((m) => !m.colors.length || m.colors.includes(index));
  const relevant = all.filter((m) => stage === "包装" || m.phase === stage || (stage === "上线" && m.phase === "面料"));
  const verified = relevant.filter((m) => !m.reason);
  const unknown = relevant.filter((m) => m.reason);
  const forecastDates = [...new Set(verified.flatMap((m) => m.forecast.map((l) => l.eta)))].sort();
  const limit = (date: string) => {
    const rows = verified
      .map((m) => {
        const qty = add(m.received, add(includeLate ? m.expired : 0, total(m.forecast.filter((l) => l.eta <= date))));
        return { m, qty, count: supported(m, color, qty)! };
      })
      .sort((a, b) => a.count - b.count || a.m.id - b.m.id);
    return { count: rows[0]?.count ?? null, bottleneck: rows[0]?.m };
  };
  const start = limit("");
  const steps = forecastDates.map((date) => ({ date, qty: limit(date).count ?? 0 }));
  const full = limit("9999-12-31");
  return {
    all,
    relevant,
    verified,
    unknown,
    steps,
    limitAt: limit,
    now: start.count,
    possible: full.count,
    limit: start.bottleneck,
    missingFabric: !verified.some((m) => m.phase === "面料"),
    expired: verified.filter((m) => m.expired > 0).length,
  };
}
export function kitTiming(views: ReturnType<typeof colorView>[], start: string, daily: number, q: number) {
  const complete = views.length > 0 && views.every((v) => v.now !== null && !v.missingFabric);
  const now = complete ? views.reduce((n, v) => n + v.now!, 0) : null;
  const dates = [...new Set(views.flatMap((v) => v.steps.map((s) => s.date)))].sort();
  const steps = complete
    ? dates.map((date) => ({
        date,
        qty: views.reduce((n, v) => n + (v.steps.filter((t) => t.date <= date).at(-1)?.qty ?? v.now!), 0),
      }))
    : [];
  const timing = continuity(start, daily, q, now, steps);
  return { ...timing, now, steps, uncertain: !complete || views.some((v) => v.unknown.length > 0) };
}
export function primaryFabric(ms: KitItem[]) {
  const fabrics = ms.filter((m) => m.phase === "面料" && !m.reason);
  if (fabrics.some((m) => m.unit !== fabrics[0].unit)) return fabrics[0];
  return fabrics.sort((a, b) => (b.need || 0) - (a.need || 0))[0] ?? ms.find((m) => m.phase === "面料");
}
export const pieces = (n: number | null) => (n == null ? "待核" : n.toLocaleString("zh-CN") + " 件");
export const measure = (n: number, m: KitItem) =>
  n.toLocaleString("zh-CN", { maximumFractionDigits: 6 }) + " " + (m.unit || "单位待核");
export function firstGap(views: ReturnType<typeof colorView>[], start: string, daily: number, q: number) {
  return whole(q) && whole(daily) ? kitTiming(views, start, daily, q) : undefined;
}
