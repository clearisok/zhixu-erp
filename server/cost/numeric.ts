export class CostError extends Error {}

export function check(ok: unknown, message = "单据归属不一致"): asserts ok {
  if (!ok) throw new CostError(message);
}
export function integer(n: number) {
  check(Number.isSafeInteger(n) && n >= 0, "数量或金额超出范围");
  return n;
}
// Decimal inputs stay exact, including purchase prices with six decimal places.
export function decimal(s: string) {
  // Some ERP decimal zeroes are emitted in exponent notation.
  if (typeof s === "string" && /^0(?:\.0+)?[Ee]-\d{1,2}$/.test(s)) s = "0";
  check(
    typeof s === "string" && /^\d{1,16}(?:\.\d{1,12})?$/.test(s),
    "数量、单价或金额缺失或格式异常",
  );
  const [whole, fraction = ""] = s.split(".");
  return {
    value: BigInt(whole + fraction),
    scale: BigInt(10) ** BigInt(fraction.length),
  };
}
export function scaled(s: string, factor = 1) {
  const { value, scale } = decimal(s);
  const n = value * BigInt(factor);
  check(n % scale === BigInt(0), "件数或金额精度异常");
  return integer(Number(n / scale));
}
export function equal(a: string, b: string) {
  const left = decimal(a),
    right = decimal(b);
  return left.value * right.scale === right.value * left.scale;
}
export function rounded(n: bigint, d: bigint) {
  return integer(Number((n + d / BigInt(2)) / d));
}
