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
  original?: CalendarRow;
  history?: { event: string; rate: string; confirmed: string; quoted: string };
  originHash: string;
  conflict?: string;
};
export type FxInput = FxSource & {
  version: number;
  brandVersion: number;
  previousId: string;
  historicalEvent?: string;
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
  shortReason?: string;
  reason: string;
  lines: FxInput[];
};
/** A single plan shares the immutable price ledger, not the brand defaults. */
export type PlanAdjustmentBasis = {
  option: PriceOption;
  currency: "CNY" | "USD";
  estimateVersion?: number;
  values?: import("./plan-estimate.ts").PlanEstimateInputs;
  draft?: FxDraft;
  readOnly: boolean;
};
export type FxChange = FxSource & {
  brand: string;
  style: string;
  revision: string;
  name: string;
  before: CalendarRow;
  after: CalendarRow;
  suggested: string;
  evidence: string;
  historicalEvent?: string;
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
export type FxExclusion = FxSource & { label: string };
export type FxPreviewV5 = {
  fingerprint: string;
  shortReason: string;
  reason: string;
  changes: FxChange[];
  excluded: FxExclusion[];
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
  shortReason?: string;
  reason: string;
  at: string;
  actor: string;
  changes: FxChange[];
  brands: FxPreviewV5["brands"];
  orders: OrderProposal[];
  selected: string[];
  excluded: FxExclusion[];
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
  confirmedStatus?: boolean;
  target?: string | null;
  estimateVersion?: number;
  costNeedsReview?: boolean;
  revisionShortName?: string;
  shortName?: string;
  quantity?: string | null;
  shortReason?: string | null;
  estimateTotal?: number | null;
  frozenEstimate?: number | null;
  revision: string;
  name: string;
  price: CalendarRow;
  labor: string | null;
  currency: string;
  fabric: number | null;
  trim: number | null;
  other: number | null;
  archived: boolean;
  current: boolean;
  until: string | null;
  evidence?: string;
  batchSeq?: number;
  eligible: boolean;
  conflict?: string;
};
export type QuoteOrder = OrderProposal & {
  /** Related successor only. revisionId and lines still describe the actual deal. */
  followUp?: { revisionId: string; awaitingConfirmation: boolean };
};
export type FollowUpChoice = { colorId: string | null; mode: "new" | "keep" };
export type FollowUpSelection = {
  kind: "quote";
  quoteId: string;
  revisionId: string;
  followUp: { version: number; choices: FollowUpChoice[]; laborChoices?: FollowUpChoice[] };
};
export type FollowUpPreview = {
  day: string | null;
  lines: {
    colorId: string | null;
    colorName: string | null;
    quantity: string;
    name: string;
    before: string;
    basis: string;
    confirmed: string;
    /** A negotiated line has no new deal until the user chooses a pricing rule. */
    after: string | null;
    labor: {
      before: { price: string; currency: "CNY" | "USD" };
      proposed: { price: string; currency: "CNY" | "USD" };
      independent: boolean;
      mode: FollowUpChoice["mode"] | null;
      canReplace: boolean;
    };
    /** Only production and material specifications. Never raw cost snapshots. */
    changes?: { field: string; before: string[]; after: string[] }[];
  }[];
};
export type FxOverview = {
  quoteType: import("./quote-view-model.ts").QuoteType;
  revisionDates: Record<string, string | null>;
  styleName?: string;
  styleImage?: { attachmentId: string; mimeType: string; byteSize: number; sha256: string } | null;
  prices: PriceSummary[];
  quoteCode: string;
  version: number;
  style: string;
  brand: string;
  canSeeOrders: boolean;
  orders: QuoteOrder[];
  activeOrderIds: string[];
  canAdjust: boolean;
  canEdit: boolean;
  canVerify: boolean;
  readOnly: boolean;
  deleteBlocked?: boolean;
};
export type FxReview = {
  proposal: OrderProposal;
  fingerprint: string;
  history: FxActivity[];
  canVerify: boolean;
  canAdjust: boolean;
  canDate: boolean;
  directoryAdoption: boolean;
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

export type EventRow = {
  eventId: string;
  seq: number;
  at: string;
  actor: string;
  rate: string;
  startsOn: string;
  reason: string;
  count: number;
  batches: number;
  styles: string[];
  brands: string[];
};
export type FxDesk = {
  events: EventRow[];
  drafts: FxDraft[];
  readOnly: boolean;
  brands: { id: string; name: string }[];
};
export type UnavailablePlan = Pick<
  PriceOption,
  "quoteId" | "revisionId" | "priceVersionId" | "brand" | "quoteCode" | "style" | "revision" | "name"
> & { reason: string };
export type FxSearch = { items: PriceOption[]; unavailable: UnavailablePlan[]; total: number };
export type FxSave = {
  batchId?: string;
  draftId?: string;
  version?: number;
  remainingId?: string;
  updated?: number;
  replayed?: boolean;
};
export type FxIntent = {
  quoteId: string;
  revisionId: string;
  assignments: { colorId: string | null; priceVersionId: string }[];
};
export type FxIntentState = {
  selection: FxIntent | null;
  followUp?: { originalLabel: string; revisionId: string; revisionLabel: string };
};
export type FxRange = {
  contractNo: string | null;
  quantity: string | null;
  date: FxDate;
  inherited?: { version: number; revisionId: string; assignments: FxIntent["assignments"] };
  options: (FxSource & { price: PriceChoice | null; all: CalendarRow[]; reason: string | null })[];
  canDate: boolean;
  directoryAdoption: boolean;
};
export type FxQueueRow = {
  id: string;
  number: string;
  style: string;
  brand: string;
  revision: string;
  quoteId: string;
  revisionId: string;
  status: string;
  reason: string | null;
  date: string | null;
  delta: string;
  version: number;
};

export type FxOutput = {
  revisionId: string;
  latest: number;
  choices: { priceVersionId: string; priceId: string; seq: number }[];
};
export type FxOutputItem = { quoteId: string; expectedVersion: number; output?: FxOutput };
export type FxOutputGroup = {
  quoteId: string;
  style: string;
  revisions: {
    id: string;
    name: string;
    latest: number;
    plans: { id: string; name: string; prices: CalendarRow[] }[];
  }[];
};
export function pricePeriod(row: CalendarRow, until: string | null) {
  if (row.startsOn && row.startsOn === until) return row.startsOn + " 同日起点已替代，仅供核对";
  if (!row.startsOn) return until ? until + " 前" : "全部交期";
  return row.startsOn + " 起" + (until ? "，至 " + until + " 前" : "");
}

export type RevisionOrderOptions = {
  token: string;
  orders: {
    id: string;
    number: string;
    contractNo: string | null;
    kind: "adoption" | "intent";
    quantity: string | null;
    lines: {
      colorId: string | null;
      colorName: string | null;
      quantity: string | null;
      priceVersionId: string;
      planName: string;
    }[];
  }[];
};
export type RevisionOrderSelection = { token: string; ids: string[] };
