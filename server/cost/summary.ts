import { normalizeAinuokeInsideOrderNo as norm } from "../../features/ainuoke-sync/source/ainuoke-garment-color-size-adapter.ts";
import { MICRO, type Demand } from "./detail.ts";
import { check, integer, rounded, scaled } from "./numeric.ts";
import type { Contract, Category } from "./model.ts";

export const eligible = (c: Contract) => c.status === "生效" && c.shipped > 0;
export const qualifies = (c: Contract) => c.status === "生效";
export const basisLabel = (c: Contract) =>
  eligible(c)
    ? "已出清"
    : c.status !== "生效"
      ? "合同" + c.status
      : "已出清 · 无实出";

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

type Quantity = { quantity: string; unit: string };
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
  return {
    unit: rows[0].unit,
    quantity: integer(Number(qty)) / MICRO,
    perPiece: rounded(qty, BigInt(count)) / MICRO,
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
  const usd = cs.some((c) => c.detail!.usdMicros === null)
    ? null
    : cs.reduce(
        (sum, c) => sum + BigInt(qty(c)) * BigInt(c.detail!.usdMicros!),
        BigInt(0),
      );
  const labor =
    usd !== null && validRate(rate) ? usd * BigInt(scaled(rate, MICRO)) : null;
  const total =
    own === null || labor === null ? null : own + (fees ?? BigInt(0)) + labor;
  const reference = total === null ? null : plus(total, customer);
  const display = (pieces: number) => {
    const divisor = BigInt(pieces) * scale;
    const val = (v: bigint | null) => {
      if (v === null) return null;
      // Convert the rounded decimal once. Even a valid FX preview can make
      // the intermediate number of millionths exceed MAX_SAFE_INTEGER.
      const micros = (v + divisor / BigInt(2)) / divisor;
      return Number(micros.toString() + "e-6");
    };
    return {
      fabric: val(fabric),
      trim: val(trim),
      own: val(own),
      customer: val(customer),
      freight: val(fees),
      department: val(dept),
      usd: val(usd === null ? null : usd * scale),
      labor: val(labor),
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
    missingMaterial: cs.some(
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
