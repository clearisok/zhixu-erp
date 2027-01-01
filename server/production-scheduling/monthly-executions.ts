import { HttpError } from "../http/errors.js";
import { productionResourceDate, productionResourceUuid } from "../production-resources/contract.js";
import { canonicalDecimal } from "../quotes/decimal-projection.js";
import { parseExecutionData, type ExecutionData } from "./execution-contract.js";
import { executionChangeNeedsReason } from "./execution-preview.js";
import { parsePlanListQuery } from "./read-contract.js";

export type MonthlyExecutionQuery = { month: string; groupId: string | null; search: string; offset: number; limit: number };
export type MonthlyEntry = ExecutionData & { version: number; recordedDate: string; reason: string };
export type MonthlyExecution = {
  assignmentId: string; orderId: string; orderNo: string; styleNo: string | null; factoryStyleNo: string | null;
  groupId: string; groupName: string; siteName: string; colorName: string | null; cancelled: boolean;
  version: number; history: MonthlyEntry[];
};
export type MonthlyExecutionLedger = {
  schemaVersion: "production-month.v1"; readOnly: true; query: MonthlyExecutionQuery; asOfDate: string;
  groups: { id: string; name: string; site: string; count: number }[]; total: number; items: MonthlyExecution[];
};

export function parseMonthlyExecutionQuery(params: URLSearchParams): MonthlyExecutionQuery {
  const invalid = (): never => { throw new HttpError(400, "invalid_production_plan_query", "Invalid month or filter"); };
  const month = params.get("month"), groupId = params.get("groupId");
  if (!month || !/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/u.test(month)
    || [...params.keys()].some(key => !["month","groupId","search","offset","limit"].includes(key) || params.getAll(key).length !== 1)) return invalid();
  const base = new URLSearchParams(params);
  base.delete("month"); base.delete("groupId");
  if (!base.has("limit")) base.set("limit", "20");
  const { search, offset, limit } = parsePlanListQuery(base, "orders");
  if (limit > 25) return invalid();
  try { return { month, groupId: groupId === null ? null : productionResourceUuid(groupId), search, offset, limit }; }
  catch { return invalid(); }
}

export function monthDates(month: string) {
  const [year, index] = month.split("-").map(Number);
  const last = (n: number) => new Date(Date.UTC(year,n,0)).toISOString().slice(0,10);
  return { first: month + "-01", previous: last(index - 1), last: last(index) };
}

// Compare cumulative registrations exactly. A decrease is never clamped to zero.
function difference(end: string, start: string) {
  const [a, af = ""] = end.split("."), [b, bf = ""] = start.split(".");
  const scale = Math.max(af.length, bf.length);
  const delta = BigInt(a + af.padEnd(scale, "0")) - BigInt(b + bf.padEnd(scale, "0"));
  if (delta < BigInt(0)) return null;
  const digits = delta.toString().padStart(scale + 1, "0");
  return canonicalDecimal(scale ? digits.slice(0, -scale) + "." + digits.slice(-scale) : digits);
}

export type MonthlyBlock = "start_missing" | "outside" | "late_change" | "correction" | "opening_missing" |
  "closing_missing" | "dates" | "unfinished_month" | "history" | "cross_month";

export function monthlyObservation(month: string, asOf: string, history: readonly MonthlyEntry[]) {
  const { first, previous, last } = monthDates(month);
  const before = history.filter(row => row.recordedDate < first).at(-1) ?? null;
  const during = history.filter(row => row.recordedDate >= first && row.recordedDate <= last);
  const end = during.at(-1) ?? null;
  const changes = history.filter((entry, index) => index > 0 &&
    (executionChangeNeedsReason(history[index - 1], entry) || history[index - 1].status === "completed"));
  const blocks = new Set<MonthlyBlock>();
  const current = history.at(-1);
  if (!current || history.some((entry, i) => entry.version !== i + 1 || (i > 0 && entry.recordedDate < history[i - 1].recordedDate))) blocks.add("history");
  const start = current?.actualStartDate;
  const completed = current?.actualCompletedDate;
  if (!start) blocks.add("start_missing");
  if ((start && start > last) || (completed && completed < first)) blocks.add("outside");
  if (history.some(entry => entry.recordedDate > asOf || (entry.actualStartDate && entry.actualStartDate > entry.recordedDate)
    || (entry.actualCompletedDate && entry.actualCompletedDate > entry.recordedDate))) blocks.add("dates");
  const corrections = changes.filter(entry => entry.recordedDate >= first && entry.recordedDate <= last);
  if (corrections.some(entry => {
    const prior = history[entry.version - 2];
    const shifted = (a: string | null, b: string | null) => a !== null && (b === null || a.slice(0,7) !== b.slice(0,7));
    return !entry.reason.trim() || !prior || prior.recordedDate < first
      || shifted(prior.actualStartDate,entry.actualStartDate) || shifted(prior.actualCompletedDate,entry.actualCompletedDate);
  })) blocks.add("correction");
  if (changes.some(entry => entry.recordedDate > last) ||
      (completed && completed <= last && current && current.recordedDate > last)) blocks.add("late_change");

  // Only a documented start inside this month can establish an opening of zero.
  // A registration date alone is not a production date or a month-end attestation.
  const startedHere = Boolean(start && start >= first && start <= last && !before && end
    && !blocks.has("dates") && !blocks.has("late_change") && !blocks.has("correction"));
  const finishedHere = Boolean(end?.actualCompletedDate && end.actualCompletedDate >= first && end.actualCompletedDate <= last);
  const opening = startedHere ? "0" : before?.recordedDate === previous ? before.completedQuantity : null;
  const closing = end && (finishedHere || (end.recordedDate === last && last < asOf)) ? end.completedQuantity : null;
  if (opening === null) blocks.add("opening_missing");
  if (closing === null) blocks.add(asOf <= last && asOf >= first ? "unfinished_month" : "closing_missing");
  const delta = opening !== null && closing !== null ? difference(closing, opening) : null;
  if (opening !== null && closing !== null && delta === null) blocks.add("correction");
  const observedChange = blocks.size === 0 ? delta : null;
  if (!startedHere || !finishedHere) blocks.add("cross_month");
  return { before, end, startedHere, finishedHere, changes, blocks: [...blocks], observedChange,
    trial: blocks.size === 0 ? observedChange : null };
}

// The server and browser validate the same narrow projection. Both reject
// partial chains and foreign filters. The browser computes no result from DOM text.
export function verifyMonthlyLedger(raw: unknown, query: MonthlyExecutionQuery): MonthlyExecutionLedger {
  const invalid = (): never => { throw new Error("invalid monthly execution projection"); };
  function exact(value: unknown, fields: string) {
    if (!value || typeof value !== "object" || Array.isArray(value)
      || Object.keys(value).sort().join(" ") !== fields.split(" ").sort().join(" ")) invalid();
  }
  function label(value: unknown, max: number, blank = false) {
    if (typeof value !== "string" || (!blank && !value.trim()) || value.length > max || value.includes("\0")) invalid();
  }
  const data = raw as MonthlyExecutionLedger;
  exact(data,"schemaVersion readOnly query asOfDate groups total items");
  exact(data.query,"month groupId search offset limit");
  if (data.schemaVersion !== "production-month.v1" || data.readOnly !== true
    || (Object.keys(query) as (keyof MonthlyExecutionQuery)[]).some(key => query[key] !== data.query[key])) invalid();
  productionResourceDate(data.asOfDate);
  if (!Array.isArray(data.groups) || data.groups.length > 500 || !Array.isArray(data.items)) invalid();
  const groups = new Map<string,number>();
  for (const group of data.groups) {
    exact(group,"id name site count");
    if (!Number.isSafeInteger(group.count) || group.count < 1 || groups.has(productionResourceUuid(group.id))) invalid();
    label(group.name,200); label(group.site,200);
    groups.set(group.id,group.count);
  }
  const total = query.groupId ? groups.get(query.groupId) ?? 0 : [...groups.values()].reduce((sum, n) => sum + n, 0);
  if (!Number.isSafeInteger(total) || data.total !== total || data.items.length !== Math.min(query.limit, Math.max(0, total - query.offset))) invalid();
  const seen = new Set<string>();
  const { first, last } = monthDates(query.month);
  const inMonth = (day:string|null) => day !== null && day >= first && day <= last;
  let entries = 0;
  for (const row of data.items) {
    exact(row, "assignmentId orderId orderNo styleNo factoryStyleNo groupId groupName siteName colorName cancelled version history");
    if (seen.has(productionResourceUuid(row.assignmentId)) || !groups.has(productionResourceUuid(row.groupId))
      || (query.groupId !== null && row.groupId !== query.groupId) || typeof row.cancelled !== "boolean") invalid();
    seen.add(row.assignmentId); productionResourceUuid(row.orderId);
    label(row.orderNo,500); label(row.groupName,200); label(row.siteName,200);
    for (const value of [row.styleNo, row.factoryStyleNo, row.colorName]) if (value !== null) label(value,2000,true);
    if (!Array.isArray(row.history) || !row.history.length || row.history.length !== row.version || (entries += row.history.length) > 2000) invalid();
    for (const [index, item] of row.history.entries()) {
      exact(item,"version recordedDate status completedQuantity actualStartDate actualCompletedDate reason");
      const { version, recordedDate, reason, ...facts } = item;
      if (version !== index + 1 || parseExecutionData(facts).completedQuantity !== facts.completedQuantity) invalid();
      productionResourceDate(recordedDate); label(reason,2000,true);
    }
    const head = row.history[row.history.length-1];
    const overlaps = (head.actualStartDate ?? row.history[0].recordedDate) <= last && (head.actualCompletedDate ?? data.asOfDate) >= first;
    if (!overlaps && !row.history.some(entry => inMonth(entry.recordedDate)
      || inMonth(entry.actualStartDate) || inMonth(entry.actualCompletedDate))) invalid();
    const remaining = groups.get(row.groupId);
    if (!remaining) return invalid();
    groups.set(row.groupId,remaining-1);
  }
  return data;
}
