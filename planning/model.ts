// A physical order can have several immutable colour / size / PO lines.
// All dates are local business dates. Numeric quantities are in the pool unit.
import type { StockEvent } from "./stock.ts";
import type { ShippingOptions } from "./shipping.ts";
export { offset as plus, round } from "../server/cargo/tracking-values.ts";
export function validDay(day: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  );
}
export type Order = {
  sourceOrderId?: string;
  id: string;
  contract: string;
  style: string;
  color: string;
  size?: string;
  body?: string;
  qty: number;
  done: number;
  due: string;
  priority: number;
  internal?: string;
  brand?: string;
  customer?: string;
  owner?: string;
  po?: string;
  code?: string;
  styleRef?: string;
  shipped?: number;
  shipDate?: string;
  total?: number;
};
export type Group = {
  id: string;
  capacity: number | null;
  priority: number;
  week: number[];
  off: string[];
  on: string[];
  daily?: Record<string, number>;
  site?: string;
  workshop?: string;
  type?: "内部" | "样衣" | "外发";
};
export type Segment = {
  id: string;
  order: string;
  group: string;
  start: string;
  qty: number;
  mode: "capacity" | "average" | "history" | "custom" | "ramp";
  rate?: number;
  days?: number;
  ramp?: number[];
  daily?: Record<string, number>;
  pause?: string[];
  locked?: boolean;
};
export type Slot = {
  segment: string;
  order: string;
  group: string;
  date: string;
  qty: number;
  capacity: number | null;
};
export type Warning = {
  reason: string;
  order?: string;
  group?: string;
  material?: string;
  date?: string;
  source?: string;
};
export type Material = {
  id: string;
  name: string;
  unit: string;
  contracts: string[];
  supplier: string;
  stale?: boolean;
  review?: string;
  factors?: Record<string, number>;
  safety?: number;
  purchaseDays?: number;
  quantum?: number;
  spec?: string;
  color?: string;
  kind?: string;
  way?: "厂供" | "自购" | "客供" | "海外采购";
  ready?: string;
  // Hypothetical domestic supply in the pool unit, never a physical receipt.
  supplements?: { qty: number; ready: string }[];
  supplierDate?: string;
  allowed?: string[];
  purchase?: number;
};
export const stages = ["裁剪", "上线", "车缝", "包装", "出运"] as const;
export type Stage = (typeof stages)[number];
export type Usage = {
  order: string;
  material: string;
  stage: Stage;
  process?: string;
  part?: string;
  source?: string;
  gross?: number;
  net?: number;
  loss?: number;
  fixed?: number;
  confirmed?: number;
  applicable?: number;
  original?: number;
  offset?: number;
  prep?: number;
  inspect?: number;
  buffer?: number;
  whole?: boolean;
  minimum?: number;
};
export type Basis = "confirmed" | "expected" | "simulation";
export const policies = [
  "上线优先",
  "交期优先",
  "组别优先",
  "指定优先",
  "按比例",
  "整批优先",
  "减少停工",
] as const;
export type Input = {
  version: string;
  updated: string;
  today: string;
  orders: Order[];
  groups: Group[];
  segments: Segment[];
  materials: Material[];
  events: StockEvent[];
  usage: Usage[];
  basis: Basis;
  autoTransport?: boolean;
  policy: (typeof policies)[number];
  shipping: ShippingOptions;
};
