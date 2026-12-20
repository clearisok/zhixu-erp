export type FxPlan = {
  id: string;
  name: string;
  rate: string;
  labor: string;
  quoted: string;
  confirmed: string | null;
};
export type FxStyle = {
  id: string;
  version: number;
  style: string;
  brandId: string;
  brand: string;
  brandVersion: number;
  plans: FxPlan[];
};
export type FxLine = { id: string; version: number; brandVersion: number; plan: string; delta: string };
export type FxPreview = {
  fingerprint: string;
  orders: { id: string; number?: string; lines: { name: string; before: string; after: string }[] }[];
  changes: {
    brand?: string;
    delta?: string;
    oldRate?: string;
    suggested?: string;
    style: string;
    name: string;
    before: string;
    after: string;
    confirmed: string | null;
    adjusted: string | null;
  }[];
};
// Positive amounts are reductions. Round only once at the cent boundary.
export function suggestedReduction(labor: string, before: string, after: string) {
  const parts = [labor, before, after].map((v) => {
    if (!/^\d+(?:\.\d+)?$/.test(v)) throw new Error("汇率与工价须为有效数字");
    const [a, b = ""] = v.split(".");
    return { n: BigInt(a + b), d: BigInt(10) ** BigInt(b.length) };
  });
  const [l, b, a] = parts;
  const value = l.n * (b.n * a.d - a.n * b.d) * BigInt(113);
  const denominator = l.d * b.d * a.d;
  const cents = ((value < BigInt(0) ? -value : value) + denominator / BigInt(2)) / denominator;
  const digits = cents.toString().padStart(3, "0");
  return (value < BigInt(0) && cents ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2);
}

export type FxBrand = { id: string; name: string; rate: string | null };
export type FxCandidate = {
  id: string;
  version: number;
  style: string;
  name: string;
  brand: string;
  brandId: string;
  revision: string;
};
export type FxHistory = {
  id: string;
  date: string;
  actor: string;
  rate: string;
  changes: (FxPreview["changes"][number] & {
    id: string;
    priceVersionId: string;
    oldRate: string;
    brand?: string;
    delta?: string;
    suggested: string;
  })[];
  orders: FxPreview["orders"] | null;
};
