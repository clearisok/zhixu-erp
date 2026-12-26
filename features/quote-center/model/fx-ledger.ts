/** Versioned Next DTOs. Product snapshots, CCT data and credentials stay server-side. */
export type FxSource = { quoteId: string; revisionId: string; priceVersionId: string };
export function sourceKey(p: FxSource) {
  return JSON.stringify([p.quoteId, p.revisionId, p.priceVersionId]);
}
export type CalendarRow = {
  id: string;
  startsOn: string | null;
  rate: string;
  confirmed: string;
  quoted: string;
  confirmedOn: string;
  eventId: string | null;
  seq: number;
};
export function eligiblePrice<T extends CalendarRow>(prices: readonly T[], date: string | null) {
  if (!date || !validDay(date)) return null;
  let best: T | null = null;
  for (const p of prices) {
    if (p.startsOn && p.startsOn > date) continue;
    if (!best || (p.startsOn ?? "") > (best.startsOn ?? "") || (p.startsOn === best.startsOn && p.seq > best.seq))
      best = p;
  }
  return best;
}
export function validDay(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function shanghaiToday() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}
// Preserve the decimal precision of an existing commercial price, including sub-cent negotiations.
function units(s: string) {
  if (s.length > 2000 || !/^-?\d+(?:\.\d+)?$/.test(s)) throw new Error("金额无效");
  const [i, f = ""] = s.split(".");
  return { n: BigInt(i + f), d: f.length };
}
function decimal(n: bigint, d: number) {
  const a = (n < BigInt(0) ? -n : n).toString().padStart(d + 1, "0");
  return (n < BigInt(0) ? "-" : "") + (d ? (a.slice(0, -d) + "." + a.slice(-d)).replace(/\.?0+$/, "") : a);
}
export function total(...values: string[]) {
  const a = values.map(units),
    d = a.reduce((m, v) => Math.max(m, v.d), 0);
  return decimal(
    a.reduce((sum, v) => sum + v.n * BigInt(10) ** BigInt(d - v.d), BigInt(0)),
    d,
  );
}
export function difference(after: string, before: string) {
  return total(after, before.startsWith("-") ? before.slice(1) : "-" + before);
}
export function extended(value: string, qty: string) {
  const v = units(value),
    q = units(qty);
  return decimal(v.n * q.n, v.d + q.d);
}
export function nextDeal(price: string, adopted: string, target: string) {
  return total(target, difference(price, adopted));
}
export type PriceOption = FxSource & {
  quoteCode: string;
  style: string;
  brand: string;
  brandId: string;
  revision: string;
  name: string;
  version: number;
  brandVersion: number;
  labor: string;
  previous: CalendarRow;
  originHash: string;
  conflict?: string;
};
export type FxInput = FxSource & {
  version: number;
  brandVersion: number;
  previousId: string;
  originHash: string;
  delta: string;
  confirmed: string;
  confirmedOn: string;
  evidence: string;
  ack: boolean;
};
export type FxDraft = {
  id: string;
  appendTo?: string;
  version: number;
  rate: string;
  startsOn: string;
  reason: string;
  lines: FxInput[];
};
export type FxChange = FxSource & {
  brand: string;
  style: string;
  revision: string;
  name: string;
  before: CalendarRow;
  after: CalendarRow;
  suggested: string;
  delta: string;
};
export type FxDate = {
  contract: string | null;
  directory: string | null;
  day: string | null;
  pending: boolean;
  observedAt: string | null;
  warning: string | null;
  fingerprint: string;
};
export type FxColor = {
  colorId: string | null;
  colorName: string | null;
  quantity: string;
  name: string;
  priceVersionId: string;
  priceId: string | null;
  before: string;
  basis: string | null;
  legacyEvent?: string;
  rate: string | null;
  target: CalendarRow | null;
  after: string;
  difference: string;
};
export type OrderProposal = {
  id: string;
  number: string;
  quoteId: string;
  revisionId: string;
  version: number;
  date: FxDate;
  lines: FxColor[];
  locked: boolean;
  reason: string | null;
  pending: boolean;
  months: string[];
  delta: string;
  before: string;
  after: string;
  target: string;
  needsBasis: boolean;
  classification: "A" | "B" | "C";
  kept: boolean;
  skipped: boolean;
  applicable: boolean;
  previousDay: string | null;
  frozen: boolean;
};
export type FxPreviewV5 = {
  fingerprint: string;
  changes: FxChange[];
  orders: OrderProposal[];
  brands: { name: string; before: string | null; after: string | null; enabled: boolean }[];
  canAdjust: boolean;
};
export type FxBatch = {
  id: string;
  eventId: string;
  seq: number;
  rate: string;
  startsOn: string;
  reason: string;
  at: string;
  actor: string;
  changes: FxChange[];
  brands: FxPreviewV5["brands"];
  orders: OrderProposal[];
  selected: string[];
};
export type FxActivity = { kind: string; at: string; actor: string; reason: string; detail?: string };
export type PriceChoice = {
  id: string;
  rate: string;
  confirmed: string;
  startsOn: string | null;
  until: string | null;
  seq: number;
};
export type FxAssignment = {
  priceId: string;
  rate: string;
  confirmed: string;
  deliveryDate: string;
  evidenceHash: string;
  cost: string | null;
};
export type PriceSummary = FxSource & {
  revision: string;
  name: string;
  price: CalendarRow;
  labor: string | null;
  currency: string;
  fabric: number | null;
  trim: number | null;
  other: number | null;
  archived: boolean;
  eligible: boolean;
  conflict?: string;
};
export type FxOverview = {
  prices: PriceSummary[];
  orders: OrderProposal[];
  canAdjust: boolean;
  canEdit: boolean;
  canVerify: boolean;
  readOnly: boolean;
};
export type FxReview = {
  proposal: OrderProposal;
  fingerprint: string;
  history: FxActivity[];
  canVerify: boolean;
  canAdjust: boolean;
  canDate: boolean;
  readOnly: boolean;
};
export type FxVerification = {
  colorId: string | null;
  rate: string;
  confirmed: string;
  from: string;
  evidence: string;
};
export type FxDecision = "date" | "keep_date" | "apply" | "keep" | "lock" | "unlock" | "verify" | "finance";
