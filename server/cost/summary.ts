import { normalizeAinuokeInsideOrderNo as norm } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.ts";
import { MICRO, type Demand } from "./detail.ts";
import { check, integer, rounded, scaled } from "./numeric.ts";
import { warnings, type Contract, type Category } from "./model.ts";

export const eligible = (c: Contract) => c.status === "生效" && c.shipped > 0;
export const qualifies = (c: Contract) => c.status === "生效";
export function costStatus(cs: Contract[]) {
  const states = new Set(
    cs.map((c) =>
      eligible(c) ? "已出清" : qualifies(c) ? "已生效无实出" : "未生效",
    ),
  );
  return [...states].join(" / ") || "—";
}
export function factoryName(cs: Contract[]) {
  const names = new Set<string>();
  for (const c of cs) {
    if (c.factoryName) {
      names.add(c.factoryName);
      continue;
    }
    const suppliers = c.detail?.work
      .map((w) => w.supplierShortName)
      .filter(Boolean);
    if (!suppliers?.length) names.add("待核");
    else for (const name of suppliers) names.add("外协：" + name);
  }
  return [...names].join(" / ") || "待核";
}

export function warningGroup(label: string) {
  if (label.includes("工价")) return "工价";
  if (label.includes("运费")) return "运费";
  if (label.includes("外协数量")) return "外协数量";
  if (/面料|辅料|物料|采购|零金额|单据金额差异/.test(label)) return "面辅料";
  return "其他";
}
export function groupWarnings(cs: Contract[]) {
  const counts = { 工价: 0, 运费: 0, 面辅料: 0, 外协数量: 0, 其他: 0 };
  for (const c of cs)
    for (const w of warnings(c)) counts[warningGroup(w.label)]++;
  return counts;
}

// Use only matched totals from compareCosts(...).comparable and .issue.
// Both inputs have already been rounded to millionths of the same unit.
export function delta(
  purchase: number | null | undefined,
  issue: number | null | undefined,
) {
  if (purchase == null || issue == null) return null;
  const difference = Number((issue - purchase).toFixed(6));
  return { difference, rate: purchase === 0 ? null : difference / purchase };
}

export const basisLabel = (c: Contract) =>
  qualifies(c) ? costStatus([c]) : "未生效 · 合同" + c.status;

export function validRate(rate: unknown): rate is string {
  return (
    typeof rate === "string" &&
    /^\d{1,6}(?:\.\d{1,6})?$/.test(rate) &&
    Number(rate) > 0
  );
}
export function requireRate(rate: unknown): string {
  check(
    validRate(rate),
    "请填写每美元对应的人民币金额，须大于零，整数和小数各最多六位",
  );
  return rate;
}

// Convert the rounded decimal once. Even a valid FX preview can make
// the intermediate number of millionths exceed MAX_SAFE_INTEGER.
function decimalCost(value: bigint, divisor: bigint) {
  const micros = (value + divisor / BigInt(2)) / divisor;
  return Number(micros.toString() + "e-6");
}
type Quantity = { quantity: string; unit: string; cents: number };
function usage(rows: Quantity[], count: number) {
  if (
    !rows.length ||
    !count ||
    !rows[0].unit ||
    rows.some((r) => r.unit !== rows[0].unit)
  )
    return null;
  const qty = rows.reduce(
    (n, r) => n + BigInt(scaled(r.quantity, MICRO)),
    BigInt(0),
  );
  const amount = rows.reduce(
    (n, r) => n + BigInt(r.cents) * centsScale,
    BigInt(0),
  );
  return {
    unit: rows[0].unit,
    quantity: integer(Number(qty)) / MICRO,
    perPiece: rounded(qty, BigInt(count)) / MICRO,
    price: qty ? decimalCost(amount, qty) : null,
  };
}
export function demandUsage(c: Contract, d: Demand) {
  const unitRows = (r: { category: Category; ref: string }, refs: string[]) =>
    d.kind.endsWith(r.category.slice(-2)) && refs.includes(r.ref);
  const p = c.purchases.filter((r) => unitRows(r, d.purchases));
  const o = c.detail!.issues.filter((r) => unitRows(r, d.issues));
  return {
    purchase: usage(p, c.ordered),
    issue: eligible(c) ? usage(o, c.shipped) : null,
  };
}

// Labor prices, freight and FX use up to six decimal places. Multiply the
// dollar amount by FX before rounding, then divide once for the whole scope.
const scale = BigInt(MICRO),
  centsScale = (scale * scale) / BigInt(100);
function material(
  lines: { category: Category; cents: number }[],
  category: Category,
) {
  const terms = lines.filter((r) => r.category === category);
  return terms.length
    ? terms.reduce((t, r) => t + BigInt(r.cents) * centsScale, BigInt(0))
    : null;
}
function plus(a: bigint | null, b: bigint | null) {
  return a === null ? b : b === null ? a : a + b;
}
export function costing(
  contracts: Contract[],
  kind: "purchase" | "issue",
  rate: string,
) {
  const issue = kind === "issue";
  const cs = issue ? contracts.filter(eligible) : contracts;
  if (!cs.length) return null;
  const qty = (c: Contract) => (issue ? c.shipped : c.ordered);
  const quantity = integer(cs.reduce((n, c) => n + qty(c), 0));
  check(
    quantity && cs.every((c) => c.detail),
    "该记录没有双口径依据，请重新同步",
  );
  const lines = issue
    ? cs.flatMap((c) => c.detail!.issues)
    : cs.flatMap((c) => c.purchases);
  const fabric = material(lines, "自购面料"),
    trim = material(lines, "自购辅料"),
    customer = material(lines, "客供辅料");
  const own = plus(fabric, trim);
  const gaps = cs.flatMap((c) => c.exceptions.flatMap((w) => w.fabric ?? []));
  const statuses = new Set(gaps.map((g) => g.status));
  const missingFabric = cs
    .flatMap((c) => c.missing)
    .filter((k) => k === "自购面料").length;
  const allocations = cs.flatMap((c) => c.detail!.fees);
  const known = allocations.filter((a) => a.micros !== null);
  const freight = (department: boolean) =>
    known.length
      ? known.reduce(
          (sum, f) =>
            !department || f.department ? sum + BigInt(f.micros!) * scale : sum,
          BigInt(0),
        )
      : null;
  const fees = freight(false),
    dept = freight(true);
  const priced = cs.filter((c) => c.detail!.usdMicros !== null);
  const knownUsd = priced.reduce(
    (sum, c) => sum + BigInt(qty(c)) * BigInt(c.detail!.usdMicros!),
    BigInt(0),
  );
  const knownLabor =
    priced.length && validRate(rate)
      ? knownUsd * BigInt(scaled(rate, MICRO))
      : null;
  const usd = priced.length === cs.length ? knownUsd : null;
  const labor = usd === null ? null : knownLabor;
  const subtotal = plus(plus(own, fees), knownLabor);
  const total =
    own === null || labor === null ? null : own + (fees ?? BigInt(0)) + labor;
  const reference = total === null ? null : plus(total, customer);
  const display = (pieces: number) => {
    const divisor = BigInt(pieces) * scale;
    const val = (v: bigint | null) =>
      v === null ? null : decimalCost(v, divisor);
    return {
      fabric: val(fabric),
      trim: val(trim),
      own: val(own),
      customer: val(customer),
      freight: val(fees),
      department: val(dept),
      usd: val(usd === null ? null : usd * scale),
      labor: val(labor),
      known: val(subtotal),
      total: val(total),
      reference: val(reference),
    };
  };
  return {
    quantity,
    contracts: cs.length,
    factories: new Set(cs.map((c) => norm(c.factory))).size,
    unit: display(quantity),
    amount: display(1),
    usage: usage(
      lines.filter((r) => r.category === "自购面料"),
      quantity,
    ),
    pending:
      allocations.length -
      known.length +
      cs.filter((c) => !c.detail!.fees.length).length,
    noBill: allocations.filter((f) => !f.number).length,
    allocations: allocations.length,
    fabricStatus:
      !issue &&
      fabric === null &&
      statuses.size === 1 &&
      gaps.length === missingFabric
        ? gaps[0].status
        : undefined,
    missingMaterial:
      missingFabric > 0 ||
      cs.some(
        (c) =>
          !(issue ? c.detail!.issues : c.purchases).some(
            (p) => p.category !== "客供辅料",
          ),
      ),
  };
}
export type Costing = NonNullable<ReturnType<typeof costing>>;
export function compareCosts(cs: Contract[], rate: string) {
  return {
    purchase: costing(cs, "purchase", rate)!,
    issue: costing(cs, "issue", rate),
    comparable: costing(cs.filter(eligible), "purchase", rate),
    active: costing(cs.filter(qualifies), "purchase", rate),
  };
}
