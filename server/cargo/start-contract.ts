import type { FollowFacts, FollowPage } from "./follow-contract.js";
import type { Material, moveModes } from "./tracking-values.js";
import type { gpsShipment } from "./gps-view.js";

export type StartWindow = "week" | "all" | "none";
export type StartDispatch = {
  mode: (typeof moveModes)[number][0];
  urgency: "常规运输" | "需加急" | "紧急出运" | "开工风险";
  quantity: number;
  limit: string;
  eta: string; // only for the unshipped balance if dispatched today
  tooLate: boolean;
  transitRisk: "" | "备料偏紧" | "预计晚于上线";
};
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
  dispatch?: StartDispatch;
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
  dispatch?: Pick<StartDispatch, "mode" | "tooLate">;
  chase: boolean;
};
export type StartPage = Omit<FollowPage, "groups" | "detail" | "preview"> & {
  groups: StartGroup[];
  scopeRevision: string;
  allTotal: number;
  detail?: { id: string; rows: StartRow[]; page: number; size: number; total: number };
  shipment?: NonNullable<ReturnType<typeof gpsShipment>>["shipment"];
};
