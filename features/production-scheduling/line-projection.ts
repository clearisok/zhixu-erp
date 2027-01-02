import { factoryDate } from "./line-board-display.js";
import { parseParts } from "./line-board-display.js";
import { colorView, describeKit, kitTiming, labelKey, selectColor, type KitContract, type KitItem } from "./line-kits.js";
import { type Seed } from "./line-types.js";
import type { Evidence } from "./line-readiness.js";

// Compare the original schedule rows once. A pause, split or rebooking is
// another use of the same order, never an additional colour requirement.
function checkAllocation(c: KitContract, claims: Seed[]) {
  if (claims.length < 2 || c.issue || !c.colors.length || c.qty <= 0) return "";
  const fmt = (n: number) => n.toLocaleString("zh-CN");
  const sums = c.colors.map(() => 0);
  let unresolved = 0,
    total = 0;
  for (const row of claims) {
    total += row.q;
    const parts = parseParts(row.color || "", row.q);
    for (const part of parts.length ? parts : [{ name: row.color || "", qty: row.q }]) {
      const name = labelKey(part.name);
      // A free-text remark is not a quantity or a colour assignment.
      const matches = c.colors.flatMap((color, i) => {
        const key = labelKey(color.name);
        const code = key.match(/^(\d{3,})(?=[^\d])/u)?.[1];
        return name && (key === name || (code && (name === code + "色" || name === key.slice(code.length)))) ? [i] : [];
      });
      if (matches.length === 1) sums[matches[0]] += part.qty;
      else unresolved += part.qty;
    }
  }
  const balanced = c.colors.reduce((n, part) => n + part.qty, 0) === c.qty;
  const over = balanced && c.colors.some((part, i) => sums[i] > part.qty);
  if (total <= c.qty && !over) return "";
  const result = [
    "原排量 " + fmt(total) + " / 合同 " + fmt(c.qty) + " 件" + (total > c.qty ? "，多 " + fmt(total - c.qty) + " 件" : ""),
  ];
  if (balanced)
    for (const [i, color] of c.colors.entries()) {
      const delta = sums[i] - color.qty;
      if (delta > 0 || (delta < 0 && !unresolved && total >= c.qty))
        result.push(color.name + (delta > 0 ? " 多 " : " 少 ") + fmt(Math.abs(delta)) + " 件");
    }
  if (unresolved) result.push(fmt(unresolved) + " 件分色待核");
  return result.join(" · ");
}

export function attachKits(rows: Seed[], contracts: Map<string, KitContract>, asOf: string) {
  const ids = (r: Seed) => [...new Set(r.refs?.map((t) => t.con?.trim()).filter(Boolean) || [])];
  const refs = new Map<number, string[]>(),
    uses = new Map<string, number>();
  for (const r of rows) {
    const keys = ids(r);
    refs.set(r.j, keys);
    for (const key of keys) uses.set(key, (uses.get(key) || 0) + 1);
  }
  const alerts = new Map<string, string>();
  for (const [key, count] of uses) {
    const c = contracts.get(key);
    if (!c || count < 2) continue;
    // Do not assign a multi-contract row's entire quantity to every contract.
    const claims = rows.filter((r) => refs.get(r.j)?.length === 1 && refs.get(r.j)![0] === key);
    if (claims.length !== count) continue;
    const warning = checkAllocation(c, claims);
    if (warning) alerts.set(key, warning);
  }
  function project(r: Seed): Evidence {
    const keys = refs.get(r.j)!;
    const empty = (issue: string): Evidence => ({
      asOf,
      q: r.q,
      now: null,
      steps: [],
      source: "合同物料",
      issue,
      limit: "",
      shortage: "",
    });
    if (!asOf) return empty("物料快照不可用");
    if (!keys.length) return empty("未关联合同");
    if (keys.length > 1) return empty("多合同分配待核");
    const c = contracts.get(keys[0]);
    if (!c) return empty("无物料快照");
    if (c.issue || !c.colors.length) return empty(c.issue || "颜色待核");
    const selected = selectColor(c, r.color || "");
    const whole = r.q === c.qty;
    const indices = c.colors.map((_, i) => i).filter((i) => whole || selected === i);
    if (!indices.length) return empty("分色数量待核");
    if (uses.get(c.contract)! > 1) {
      // Separate colours may use their own pro-rata share; never grant two rows the same colour.
      const siblings = rows.filter((t) => t.j !== r.j && refs.get(t.j)!.includes(c.contract));
      if (
        alerts.has(c.contract) ||
        whole ||
        selected < 0 ||
        siblings.some((t) => {
          const other = selectColor(c, t.color || "");
          return other < 0 || other === selected || t.q !== c.colors[other].qty;
        })
      )
        return empty("共用合同分配待核");
    }
    const items = describeKit(c, asOf);
    const views = indices.map((i) => colorView(items, c.colors[i], i, "上线"));
    const actual = kitTiming(views, factoryDate(), r.p, r.q);
    const relevant = items.filter((m) => views.some((v) => v.relevant.includes(m)));
    const identified = (m: KitItem) => !m.reason && (m.received > 0 || !!m.forecast.length);
    const partialViews = indices.map((i) => colorView(items.filter(identified), c.colors[i], i, "上线"));
    const known = kitTiming(partialViews, factoryDate(), r.p, r.q);
    const amount = indices.reduce((sum, i) => sum + c.colors[i].qty, 0);
    const unknown = relevant.find((m) => m.reason);
    const noBatch = relevant.find((m) => !m.received && !m.forecast.length);
    let issue =
      amount !== r.q
        ? "合同与排量待核"
        : unknown
          ? unknown.name + " · " + unknown.reason
          : noBatch
            ? noBatch.name +
              (noBatch.imputed ? "仅预计日补录" : noBatch.expired ? "逾期未签收" : noBatch.open ? "到期未定" : "缺收发记录")
            : actual.uncertain
              ? "面料待核"
              : "";
    const audit = ledgerDifference(relevant, amount === r.q, actual.covered !== null && actual.covered >= r.q);
    const { shortage, limit } = audit;
    if (audit.issue && (!issue || !issue.includes("补录") || !audit.issue.includes("补录")))
      issue = [audit.issue, issue].filter(Boolean).join(" · ");
    return {
      asOf,
      q: r.q,
      source: "到柬齐套",
      issue,
      now: actual.now,
      steps: actual.steps,
      limit,
      shortage,
      partial: { now: known.now, steps: known.steps },
    };
  }
  return rows.map((r) => {
    const keys = refs.get(r.j)!;
    const c = keys.length === 1 ? contracts.get(keys[0]) : undefined;
    const colorPlan =
      c && !c.issue
        ? { qty: c.qty, shared: (uses.get(c.contract) || 0) > 1, parts: c.colors.map(({ name, qty }) => ({ name, qty })) }
        : undefined;
    const kit = project(r);
    const allocation = c && alerts.get(c.contract);
    if (allocation) kit.allocation = allocation;
    return { ...r, kit, colorPlan: colorPlan ?? r.colorPlan };
  });
}

function ledgerDifference(items: KitItem[], sameVolume: boolean, alreadyCovered: boolean) {
  let shortage = "",
    limit = "",
    issue = "",
    worst = 0;
  if (!sameVolume || alreadyCovered) return { shortage, limit, issue };
  const fmt = (n: number) => Number(n.toFixed(4)).toLocaleString("zh-CN", { maximumFractionDigits: 4 });
  for (const m of items) {
    if (m.reason || !m.lots.length || !m.rate || !m.applicable || m.phase === "包装") continue;
    const sent = m.lots.reduce((sum, l) => sum + (l.qty || 0) + Math.max(0, l.extra ?? 0), 0);
    const upper = Math.max(sent, m.outbound ?? 0);
    const demand = m.rate * m.applicable;
    if (upper + 1e-6 >= demand) {
      if (!issue && m.imputed) issue = m.name + "含预计日补录";
      if (!issue && m.received + m.open < demand - 1e-6) issue = m.name + "出库与出运差异待核";
      continue;
    }
    if (m.lots.some((l) => l.extra == null) || m.outbound == null || m.partial) {
      issue ||= m.name + "出运或适用数量待核";
      continue;
    }
    if (
      items.some(
        (o) =>
          o !== m &&
          o.name === m.name &&
          o.color === m.color &&
          o.unit === m.unit &&
          (o.spec === m.spec || /标|唛|贴|印花/.test(m.name)),
      )
    ) {
      issue = m.name + "同名用料分配待核";
      continue;
    }
    const net = m.bom?.net && m.bom.net > 0 && m.bom.net <= m.rate ? m.bom.net * m.applicable : null;
    if (net !== null && upper >= net - 1e-6) {
      issue ||= m.name + "净用够，损耗余量待核";
      continue;
    }
    const required = net ?? demand;
    const weight = (net !== null ? 2 : 0) + (required - upper) / required;
    if (weight <= worst) continue;
    worst = weight;
    limit = [m.name, m.color === "通用" ? "" : m.color].filter(Boolean).join(" ");
    shortage =
      limit +
      (net !== null ? " · 净用差 " : " · 按需求差 ") +
      fmt(required - upper) +
      " " +
      m.unit +
      "（" +
      fmt(required) +
      " − " +
      fmt(upper) +
      "）";
  }
  return { shortage, limit, issue };
}
