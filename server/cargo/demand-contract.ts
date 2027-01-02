// Shared wire contract. Commands never carry calculated balances or actor identity.
export type DemandSelection =
  | { kind: "lines"; ids: string[] }
  | { kind: "purchase" }
  | { kind: "undo" };
export type SavedDemand = {
  fingerprint: string;
  quantity: number;
  unit: string;
  label: string;
  style: string;
  color: string;
  name: string;
  sourceIds: string[];
  selection: DemandSelection;
  reason: string;
};
export type DecisionRecord = {
  orderId: string;
  key: string;
  version: number;
  by: string;
  at: string;
  value: SavedDemand | null;
};
export type UnitRule = {
  kind: string;
  name: string;
  from: string;
  to: string;
  factor: number | null;
  version: number;
  by: string;
  at: string;
};
// A single rate keyed only by name and units cannot describe different spools.
export function usesSpoolSpec(name: string, from: string, to: string) {
  return name.trim() === "涤纶线" &&
    ((from === "码" && to === "个") || (from === "个" && to === "码"));
}
export type DemandState = {
  key: string;
  quantity: number | null;
  status: "auto" | "review" | "confirmed" | "changed" | "blocked" | "overseas";
  reason: string;
  issue?: string; // issue always prevents a numeric receipt balance
};
export type DemandChoice = {
  id: string;
  date: string;
  way: string;
  part: string;
  info: string;
  n: number;
  unit: string;
  amount: number | null; // after any verified conversion
  link: string; // same-version peers, never match an empty string
};
export type DemandRow = DemandState & {
  orderId: string;
  style: string;
  name: string;
  color: string;
  contract: string;
  spec: string;
  unit: string;
  version: number;
  fingerprint: string;
  yardsPerSpool?: number;
  choices: DemandChoice[];
  recommended: DemandSelection | null;
  saved: SavedDemand | null;
  received: number | null;
  purchase: number | null;
  purchaseNos: string[];
};
export type DemandPanel = {
  row: DemandRow;
  peers: DemandRow[];
  history: DecisionRecord[];
  canEdit: boolean;
  canViewHistory?: boolean;
};
export type DemandChange = Pick<
  DemandRow,
  "orderId" | "key" | "version" | "fingerprint"
> & { selection: DemandSelection };
export type DemandSettings = {
  rules: UnitRule[];
  canEdit: boolean;
  canViewHistory?: boolean;
  history: DecisionRecord[];
};
export type DemandBody =
  | { changes: DemandChange[] }
  | { unit: Omit<UnitRule, "by" | "at"> };
