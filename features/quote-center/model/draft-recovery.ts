import type { QuoteEditorData as Quote } from "./quote-editor-data";
import type { OtherCostLine, PriceVersion, QuoteRevision } from "./quote-view-model";
import { costLineAmount } from "./quote-calculations.ts";
import { costSyncFieldDefinitions, type CostSyncCategory } from "./price-version-cost-sync.ts";

export type DraftChoice = "local" | "server";
export type DraftConflict = {
  id: string;
  label: string;
  base: string;
  local: string;
  server: string;
  serverOnly?: boolean;
};
export type DraftMerge = { merged: Quote; conflicts: DraftConflict[]; changed: boolean };

type Line = PriceVersion[CostSyncCategory][number];
const categories = ["fabrics", "trims", "otherCosts"] as const;
const customer = ["brandId", "brandName", "salespersonId", "salespersonName"];
const preset = ["manufacturingPresetId", "manufacturingPresetName", "manufacturingCountry"];
const freight = ["includeFreight", "freightName", "freightAmount"];
const settings = [...preset, "laborCurrency", "usdCnyRate", "markupRate", ...freight];
const labels: Record<string, string> = {
  quoteStyleNo: "款号", styleName: "款式名称", note: "备注", quoteDate: "报价日期",
  fabricLeadDate: "面料交期", garmentLeadDate: "成衣交期", quantity: "数量",
  brandName: "品牌", salespersonName: "客户业务员", manufacturingCountry: "制作国家",
  manufacturingPresetName: "制作方案", laborCurrency: "工价币种", value: "工价", description: "工价说明",
  usdCnyRate: "USD/CNY 汇率", markupRate: "加成率（%）", includeFreight: "计入运费",
  freightName: "运费名称", freightAmount: "运费", amount: "金额", pricingParameters: "报价设置",
  labor: "加工费", fabrics: "面料", trims: "辅料", otherCosts: "其他费用",
  ...Object.fromEntries(categories.flatMap(category => costSyncFieldDefinitions[category].fields.map(f => [f.key, f.label]))),
  name: "名称",
};

// Compare only explicitly projected fields in a fixed order. Never format, round,
// or calculate monetary values to decide whether an edit overlapped another one.
function pick(source: object, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter(key => Reflect.get(source, key) !== undefined)
    .map(key => [key, Reflect.get(source, key)]));
}
function same(a: unknown, b: unknown): boolean {
  return a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));
}
function display(value: unknown): string {
  if (value === undefined) return "无此项";
  if (value === null || value === "") return "（空）";
  if (typeof value === "boolean") return value ? "是" : "否";
  if (Array.isArray(value)) return value.map(display).join("；") || "无";
  if (typeof value === "object") return Object.entries(value)
    .filter(([key, item]) => labels[key] && item !== undefined)
    .map(([key, item]) => labels[key] + " " + display(item)).join("，");
  return String(value);
}

function rowFields(category: CostSyncCategory) {
  const sources = category === "otherCosts" ? ["source", "globalSettingId", "overridden", "amount"]
    : category === "trims" ? ["sourceLibraryItemId", "sourceOrigin"] : ["sourceLibraryItemId"];
  return ["id", "lineGroupId", ...sources, ...costSyncFieldDefinitions[category].fields.map(f => f.key)];
}
function planInputs(plan: PriceVersion) {
  return {
    quantity: plan.quantity, labor: pick(plan.labor, ["value", "description"]),
    pricingParameters: pick(plan.pricingParameters, settings),
    ...Object.fromEntries(categories.map(key => [key, plan[key].map(line => pick(line, rowFields(key)))])),
  };
}
function unique(rows: { id: string }[]) {
  return rows.every(row => !!row.id) && new Set(rows.map(row => row.id)).size === rows.length;
}
const isFreight = (line: OtherCostLine) => line.globalSettingId?.startsWith("manufacturing-preset:") === true;

/**
 * Merge a personal editor draft onto a fresh, authorized browser projection.
 * The caller checks session, lock and version, and must resolve every conflict
 * before accepting the result. This function never saves or synchronizes peers.
 */
export function mergeDraft(
  base: Quote, local: Quote, server: Quote, choices: Record<string, DraftChoice> = {},
  permissions = { costs: true, settings: true },
): DraftMerge {
  const merged = structuredClone(server);
  const conflicts: DraftConflict[] = [];
  let changed = false;
  const revisionId = base.defaultRevisionId;
  const current = (quote: Quote) => quote.revisions.find(r => r.revisionId === revisionId);
  const before = current(base), draft = current(local), latest = current(merged);
  if (base.id !== local.id || base.id !== server.id || !before || !draft || !latest ||
      [base, local, server].some(q => q.deletedAt || q.defaultRevisionId !== revisionId) ||
      [before, draft, latest].some(r => r.readOnly || r.baseInfo.quoteType !== before.baseInfo.quoteType)) {
    return { merged, changed, conflicts: [{
      id: JSON.stringify([base.id, revisionId]), label: "报价版本已变化，不能套用草稿",
      base: before?.revisionLabel ?? "无此版本", local: draft?.revisionLabel ?? "无此版本",
      server: server.revisions.find(r => r.revisionId === server.defaultRevisionId)?.revisionLabel ?? "无此版本",
      serverOnly: true,
    }] };
  }

  // Keys are stable across resorting. Missing choices always leave the latest
  // server value in place, including when re-rendering a partially filled form.
  function take(path: string[], label: string, old: unknown, mine: unknown, saved: unknown, allowed = true) {
    if (same(mine, old) || same(mine, saved)) return false;
    if (!allowed || !same(saved, old)) {
      const id = JSON.stringify([base.id, revisionId, ...path]);
      conflicts.push({ id, label, base: display(old), local: display(mine), server: display(saved),
        ...(!allowed && { serverOnly: true }) });
      if (!allowed || choices[id] !== "local") return false;
    }
    changed = true;
    return true;
  }
  function fields(path: string[], prefix: string, old: object, mine: object, saved: object,
    keys: string[], allowed = true) {
    for (const key of keys) {
      const input = Reflect.get(mine, key);
      if (take([...path, key], prefix + labels[key], Reflect.get(old, key), input, Reflect.get(saved, key),
        allowed && (input === null || typeof input === "string" || Number.isFinite(input)))) {
        Reflect.set(saved, key, input);
      }
    }
  }
  fields(["base"], "基础资料 · ", before.baseInfo, draft.baseInfo, latest.baseInfo,
    ["quoteStyleNo", "styleName", "note", "quoteDate", "fabricLeadDate", "garmentLeadDate"]);
  // A salesperson is scoped to a brand. Never combine a label from one choice
  // with another choice's id, even when both labels happen to be identical.
  const customerOf = (revision: QuoteRevision) => pick(revision.baseInfo, customer);
  if (take(["base", "customer"], "品牌与客户业务员", customerOf(before), customerOf(draft), customerOf(latest)))
    Object.assign(latest.baseInfo, customerOf(draft));

  function mergeRows(planId: string, prefix: string, category: CostSyncCategory,
    old: Line[], mine: Line[], saved: Line[], skipFreight = false) {
    const path = ["plan", planId, category];
    const label = prefix + labels[category];
    const keys = rowFields(category);
    const snapshot = (row: Line) => pick(row, keys);
    if (![old, mine, saved].every(unique)) {
      take(path, label + " · 行标识重复", old.map(snapshot), mine.map(snapshot), saved.map(snapshot), false);
      return;
    }
    const previous = new Map(old.map(row => [row.id, row]));
    const input = new Map(mine.map(row => [row.id, row]));
    const currentRows = new Map(saved.map(row => [row.id, row]));
    for (const id of new Set([...previous.keys(), ...input.keys()])) {
      const b = previous.get(id), l = input.get(id), s = currentRows.get(id);
      if (skipFreight && [b, l, s].some(row => row && "amount" in row && isFreight(row))) continue;
      const rowPath = [...path, id];
      const rowLabel = label + " · " + (b?.name || l?.name || "未命名行");
      const was = b && snapshot(b), wanted = l && snapshot(l), now = s && snapshot(s);
      if (same(was, wanted) || same(wanted, now)) continue;
      if (!b && l) {
        // Independent additions coexist. A collision is not a match.
        const collision = s || (l.lineGroupId && saved.some(row => row.lineGroupId === l.lineGroupId));
        if (take(rowPath, rowLabel + " · 新增", undefined, wanted, now, permissions.costs && !collision))
          saved.push(snapshot(l) as unknown as Line);
        continue;
      }
      if (!b || !s || b.lineGroupId !== s.lineGroupId || (l && b.lineGroupId !== l.lineGroupId) ||
          was?.sourceLibraryItemId !== now?.sourceLibraryItemId || was?.globalSettingId !== now?.globalSettingId) {
        take(rowPath, rowLabel + (s ? " · 来源已变化" : " · 已被删除"), was, wanted, now, false);
        continue;
      }
      if (!l) {
        if (take(rowPath, rowLabel + " · 删除", was, undefined, now, permissions.costs))
          saved.splice(saved.indexOf(s), 1);
        continue;
      }
      if (was?.sourceLibraryItemId !== wanted?.sourceLibraryItemId || was?.sourceOrigin !== wanted?.sourceOrigin ||
          was?.globalSettingId !== wanted?.globalSettingId) {
        if (take(rowPath, rowLabel + " · 更换来源", was, wanted, now, permissions.costs)) Object.assign(s, wanted);
        continue;
      }
      let editable = costSyncFieldDefinitions[category].fields.map(f => f.key);
      const unit = category === "fabrics" ? "purchaseUnit" : "unit";
      if (was?.[unit] !== wanted?.[unit] || was?.[unit] !== now?.[unit]) {
        const dependent = category === "fabrics" ? [unit, "unitPrice"] : [unit, "usage", "unitPrice"];
        if (take([...rowPath, unit], rowLabel + " · 单位与计价", pick(b, dependent), pick(l, dependent), pick(s, dependent), permissions.costs))
          Object.assign(s, pick(l, dependent));
        editable = editable.filter(key => !dependent.includes(key));
      }
      fields(rowPath, rowLabel + " · ", b, l, s, editable, permissions.costs);
      if ("amount" in s && "amount" in l && "amount" in b) {
        const factors = ["usage", "lossRate", "unitPrice"];
        if (!same(pick(s, factors), pick(now!, factors))) {
          s.amount = same(pick(s, factors), pick(l, factors)) ? l.amount : costLineAmount(s);
        } else if (same(pick(b, factors), pick(l, factors)) && same(pick(b, factors), pick(s, factors))) {
          fields(rowPath, rowLabel + " · ", b, l, s, ["amount"], permissions.costs);
        }
        if (!same(snapshot(s), now) && s.source === "global") s.overridden = true;
      }
    }
  }

  function mergePlan(b: PriceVersion, l: PriceVersion, s: PriceVersion, processing: boolean) {
    const path = ["plan", b.id];
    const prefix = (s.shortName || s.name) + " · ";
    fields(path, prefix, b, l, s, ["quantity"]);
    const bp = b.pricingParameters, lp = l.pricingParameters, sp = s.pricingParameters;
    const settingsPath = [...path, "settings"];
    if (bp.manufacturingPresetId !== lp.manufacturingPresetId || bp.manufacturingPresetId !== sp.manufacturingPresetId) {
      if (take([...settingsPath, "preset"], prefix + "制作方案", pick(bp, preset), pick(lp, preset), pick(sp, preset), permissions.settings))
        Object.assign(sp, pick(lp, preset));
    } else fields(settingsPath, prefix, bp, lp, sp, ["manufacturingCountry"], permissions.settings);
    fields([...path, "labor"], prefix, b.labor, l.labor, s.labor, ["description"], permissions.costs);
    // A numerical amount cannot be taken out of the currency in which it was entered.
    if (bp.laborCurrency !== lp.laborCurrency || bp.laborCurrency !== sp.laborCurrency) {
      const wage = (plan: PriceVersion) => ({ value: plan.labor.value, ...pick(plan.pricingParameters,
        processing ? ["laborCurrency"] : ["laborCurrency", "usdCnyRate"]) });
      const allowed = (permissions.costs || l.labor.value === s.labor.value) &&
        (permissions.settings || (lp.laborCurrency === sp.laborCurrency && (processing || lp.usdCnyRate === sp.usdCnyRate)));
      if (take([...path, "currency"], prefix + "工价与币种", wage(b), wage(l), wage(s), allowed)) {
        s.labor.value = l.labor.value;
        sp.laborCurrency = lp.laborCurrency;
        if (!processing) sp.usdCnyRate = lp.usdCnyRate;
      }
    } else {
      fields([...path, "labor"], prefix, b.labor, l.labor, s.labor, ["value"], permissions.costs);
      if (!processing) fields(settingsPath, prefix, bp, lp, sp, ["usdCnyRate"], permissions.settings);
    }
    if (processing) return;
    fields(settingsPath, prefix, bp, lp, sp, ["markupRate"], permissions.settings);
    const freightOf = (plan: PriceVersion) => ({ ...pick(plan.pricingParameters, freight),
      otherCosts: plan.otherCosts.filter(isFreight).map(row => pick(row, rowFields("otherCosts"))) });
    const freightChanged = !same(pick(bp, freight), pick(lp, freight)) || !same(pick(bp, freight), pick(sp, freight));
    if (freightChanged) {
      const mine = freightOf(l), now = freightOf(s);
      const replaceRow = !same(mine.otherCosts, now.otherCosts);
      const allowed = (permissions.settings || same(pick(lp, freight), pick(sp, freight))) &&
        (!replaceRow || (permissions.costs && unique([...s.otherCosts.filter(row => !isFreight(row)), ...l.otherCosts.filter(isFreight)])));
      if (take([...settingsPath, "freight"], prefix + "运费设置与费用行", freightOf(b), mine, now, allowed)) {
        Object.assign(sp, pick(lp, freight));
        if (replaceRow) {
          const replacements = l.otherCosts.filter(isFreight).map(line => {
            const existing = s.otherCosts.find(row => row.id === line.id);
            return { ...existing, ...pick(line, rowFields("otherCosts")) } as OtherCostLine;
          });
          s.otherCosts = [...s.otherCosts.filter(row => !isFreight(row)), ...replacements];
        }
      }
    }
    for (const key of categories)
      mergeRows(b.id, prefix, key, b[key], l[key], s[key], key === "otherCosts" && freightChanged);
  }

  if (![before, draft, latest].every(r => unique(r.priceVersions))) {
    take(["plans"], "方案标识重复", before.priceVersions.map(planInputs), draft.priceVersions.map(planInputs),
      latest.priceVersions.map(planInputs), false);
  } else {
    for (const plan of draft.priceVersions) {
      const old = before.priceVersions.find(p => p.id === plan.id);
      const saved = latest.priceVersions.find(p => p.id === plan.id);
      if (!old || !saved) {
        take(["plan", plan.id], (plan.shortName || plan.name) + (old ? " · 方案已删除" : " · 方案不匹配"),
          old && planInputs(old), planInputs(plan), saved && planInputs(saved), false);
      } else mergePlan(old, plan, saved, latest.baseInfo.quoteType === "processing");
    }
  }
  return { merged, conflicts, changed };
}
