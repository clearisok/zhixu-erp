import type { FollowFacts, FollowPage } from "./follow-contract.js";
import type { Material } from "./tracking-values.js";
import type { gpsShipment } from "./gps-view.js";

export type StartWindow = "week" | "all" | "none";
export type StartLot = {
  group: string;
  label: string;
  date: string;
  n: number;
  unit: string;
  logged: boolean;
  cumulative: number | null;
  reason: string;
};
export type StartRow = {
  material: Material;
  facts: Omit<FollowFacts, "copy">;
  start: string;
  label: string;
  planVersion: number;
  assignments: { id: string; start: string; color: string | null }[];
  lots: StartLot[];
};
export type StartGroup = {
  id: string;
  count: number;
  contract: string;
  style: string;
  name: string;
  color: string;
  start: string;
  deadline: string;
  expected: string;
  covered: string;
  label: string;
  chase: boolean;
};
export type StartPage = Omit<FollowPage, "groups" | "detail" | "preview"> & {
  groups: StartGroup[];
  scopeRevision: string;
  allTotal: number;
  detail?: { id: string; rows: StartRow[]; page: number; size: number; total: number };
  shipment?: NonNullable<ReturnType<typeof gpsShipment>>["shipment"];
};
