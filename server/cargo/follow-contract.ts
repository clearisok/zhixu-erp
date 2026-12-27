import type { Material } from "./tracking-values.js";

export type FollowFilter =
  | "all"
  | "chase"
  | "gap"
  | "transit"
  | "risk"
  | "check";
export type FollowFacts = {
  supplier: string; // single unambiguous supplier or empty for unassigned
  gap: number | null; // positive demand shortage against receipts
  outstanding: number | null; // purchase outstanding
  chase: boolean;
  transit: boolean; // arrival pending
  reason: string; // blocking review reason or empty
  copy: string[]; // safe per-purchase lines only when chase
  arrived: number | null; // dated registered only
  arrivalGap: number | null;
  covered: string; // recorded coverage date or ""
  expected: string; // forecast coverage date or ""
  deadline: string; // empty without an applicable plan
  risk: string; // actionable risk only or ""
};
export type FollowGroup = {
  id: string;
  name: string;
  count: number;
  chase: number;
  check: number;
  gaps: { unit: string; gap: number }[];
};
export type FollowPage = {
  history?: boolean;
  scopeRevision?: string;
  capturedAt: string;
  day: string;
  stale: boolean;
  changed: boolean;
  canPlan: boolean;
  pending: boolean;
  revision: string;
  unmatched: string[];
  groups: FollowGroup[];
  total: number;
  page: number;
  size: number;
  detail?: {
    id: string;
    rows: { material: Material; facts: Omit<FollowFacts, "copy"> }[];
    page: number;
    size: number;
    total: number;
  };
  preview?: {
    text: string;
    count: number;
    excluded: { reason: string; count: number }[];
  };
};
