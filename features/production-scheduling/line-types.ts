import type { PlanningRow } from "./planning-engine.js";
import type { Stock } from "./planning-stock.js";

export type Seed = PlanningRow & {
  reserved?: number;
  frozen?: boolean;
  oid: string;
  aid: string | null;
  home: string;
  groupNo: number;
  d: string;
  c: string;
  kit?: import("./line-readiness").Evidence;
  colorPlan?: { qty: number; shared: boolean; parts: import("./line-board-display").Part[] };
  stock: Stock;
  label?: string;
  version: number;
  days: number;
  daily: number | null;
};
export type PauseRule = { kind: "rush" | "supply" | "quality" | "transfer" | "other"; resume?: string; rushId?: number };
export type LinkChoice = { policy: "shift" | "smart"; signature: string };
export type ShortClose = { confirmedBy: string; reason: string };
export type Line = {
  id: number;
  order: number;
  group: number;
  q: number;
  daily: number;
  start: string;
  end: string;
  state: "planned" | "online" | "paused" | "done";
  completed: number;
  actualStart?: string;
  actualEnd?: string;
  original?: number;
  reason?: string;
  details?: string;
  // The waived balance is consumed for scheduling, never counted as output.
  endDifference?: number;
  // Historical short closures retain their original confirmation details.
  shortClose?: ShortClose & { quantity: number };
  forecastEnd?: string;
  manualEnd?: boolean;
  pauseRule?: PauseRule;
  pauseSequence?: number;
  releaseDate?: string;
  releases?: { id: number; q: number }[];
  // Persist only reported units. Older aggregate reports end at reportedThrough.
  actualByDate?: Record<string, number>;
  holidays?: string[];
  settlement?: { registered: number; reported: number; estimated: number; difference: number; reason: string; through: string };
  reportedThrough?: string;
  rateChanges?: { from: string; daily: number }[];
  earliest?: string;
  lastReport?: string;
  initialAdvice?: string;
  estimated?: boolean;
  plannedEnd?: string;
  plannedStart?: string;
  plannedDaily?: number;
};
export const accountedQuantity = (s: Line) => s.q + (s.endDifference ?? s.shortClose?.quantity ?? 0);
export type Group = { home: string; groupNo: number; name: string; disabled?: boolean };
export type Plan = {
  groups: Group[];
  slots: Line[];
  cleared?: Record<number, string>;
  supply?: Record<string, { date: string; note: string }>;
  stocks: Record<string, Stock>;
  urgent: number[];
  next: number;
};
export type Release = { v: number; time: string; name: string; note: string; plan: Plan };
export type Feedback = {
  id: number;
  action: "start" | "progress" | "pause" | "finish" | "forecast";
  date: string;
  completed: number;
  shortClose?: ShortClose;
  pauseRule?: PauseRule;
  adopt?: boolean;
  output?: number;
  replaceOutput?: number;
  holiday?: boolean;
  overtime?: boolean;
  registered?: number;
  differenceReason?: string;
  daily?: number;
  end?: string;
  reason?: string;
  details?: string;
};
export type BatchSpec = {
  basis: "pending";
  ids: number[];
  readyOnly: boolean;
  materialMode?: "ready" | "conditional" | "forecast";
};
