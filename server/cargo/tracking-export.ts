import { coverage } from "./follow-coverage.ts";
import { adviceRows } from "./tracking-advice.ts";
import { fieldColumns, fieldModes, isGarmentField } from "./material-fields.ts";
import {
  draft, iname, missing, purchaseReceipts, spec, values, ways,
  type Material, type Options,
} from "./tracking-values.ts";

export const itemDescription = (r: Material) => [r.kind, ways(r), spec(r)].filter(Boolean).join(" · ");
export const unitLabel = (r: Material) => r.unit || (r.unitMixed ? "单位不统一" : "缺少单位");

// Keep the table and the workbook on the same quantity and review indicators.
export function quantityDisplay(
  r: Material,
  x: string | number | null,
  j: number,
  normal: boolean,
  day: string,
  fmt: (value: number | null) => string,
) {
  const status = j === 7 ? r.demand?.status : undefined;
  const hint =
    status === "changed" ? "有更新" : status === "review" ? "待确认" : "";
  const text =
    j === 11 && x === null && r.demand?.issue
      ? r.demand.issue
      : typeof x === "string" ? x : fmt(x);
  const check = j === 18 && missing(r).length > 0;
  const hasDraft = (j === 15 || (normal && j === 19)) && draft(r).length > 0;
  const shortage = j === 20 && text === "已发批次均到厂"
    ? coverage(r, day, "").arrivalGap
    : null;
  const arrivalHint = shortage && shortage > 0 ? "尚差 " + fmt(shortage) + " " + unitLabel(r) : "";
  return { text, status, hint, check, hasDraft, arrivalHint };
}

// Accept an existing preset or ordered, public field keys only. Flattening the
// group headings into a worksheet requires one style column on every row.
export function exportFields(selection: string) {
  if (Object.hasOwn(fieldModes, selection)) {
    const cols = fieldModes[selection as keyof typeof fieldModes];
    return { fields: cols.includes(1) ? cols : [1, ...cols], normal: selection === "常用列" };
  }
  const fields = fieldColumns(selection.split(","), true);
  return fields && { fields, normal: false };
}

const quantity = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
const fmt = (n: number | null) => n === null ? "待核" : quantity.format(n);

// Keep each colour on the same line across the three fields, even when
// one of its values is unknown. A single number stays numeric in Excel.
export function garmentCell(r: Material, j: number) {
  const suffix = j === 25 ? "件" : j === 26 ? r.unit + "/件" : "";
  const parts = r.garment?.map((g) => j === 24 ? g.color : j === 25 ? g.pieces : g.usage) ?? [];
  const text = parts.map((v) => typeof v === "number" ? fmt(v) + " " + suffix : v ?? "待核").join("\n") || "待核";
  const value = parts.length === 1 && typeof parts[0] === "number" ? parts[0] : text;
  return { text, value, suffix };
}

export function adviceExport(
  items: readonly { r: Material; start: string }[], opt: Options, day: string, canPlan: boolean,
) {
  const suffixes: { row: number; col: number; text: string }[] = [];
  const rows: (string | number)[][] = [];
  for (const { r, start } of items) {
    for (const line of adviceRows(r, start, opt, day, canPlan)) {
      if (line.qty !== null && line.unit)
        suffixes.push({ row: rows.length + 2, col: 5, text: line.unit });
      rows.push([
        [r.style, r.contract].filter(Boolean).join("\n"), line.name,
        line.received ?? "待核", line.sent ?? "待核",
        line.qty ?? ("待核 " + line.unit).trim(),
        line.start, line.due, line.flag, line.date, line.eta,
      ]);
    }
  }
  return { rows, suffixes, canPlan };
}

export function trackingExport(
  items: readonly { r: Material }[],
  { fields, normal }: NonNullable<ReturnType<typeof exportFields>>,
  opt: Options,
  day: string,
) {
  const suffixes: { row: number; col: number; text: string }[] = [];
  const rows = items.map(({ r }, i) => {
    const po = purchaseReceipts(r);
    const v = values(r, opt, day, po);
    return fields.map((j, k) => {
      if (j === -1) return [iname(r), itemDescription(r)].filter(Boolean).join(" · ");
      if (j === 6) return unitLabel(r);
      if (isGarmentField(j)) {
        const { value, suffix } = garmentCell(r, j);
        if (typeof value === "number") suffixes.push({ row: i + 2, col: k + 1, text: suffix });
        return value;
      }
      const x = v[j];
      if (j < 7 || j === 21) return x || "—";
      if (j === 22 && x === null)
        return po.reason ? (po.reason === "未见采购单" ? "无采购单" : "待核")
          : `欠 ${fmt(po.short)} · 余 ${fmt(po.over)}`;
      const d = quantityDisplay(r, x, j, normal, day, fmt);
      const suffix = [
        normal && j === 7 && unitLabel(r),
        d.status === "confirmed" ? "已确认" : d.hint,
        d.check && "待核",
        d.hasDraft && "含草拟",
        d.arrivalHint,
      ].filter(Boolean).join(" ");
      if (typeof x !== "number") return [d.text, suffix].filter(Boolean).join(" ");
      if (suffix) suffixes.push({ row: i + 2, col: k + 1, text: suffix });
      return x;
    });
  });
  return { rows, suffixes };
}
