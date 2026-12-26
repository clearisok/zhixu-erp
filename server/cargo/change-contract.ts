export const changeFields = [
  "申购",
  "采购",
  "入库",
  "出库",
  "出运",
  "人工确认",
] as const;
export type Field = (typeof changeFields)[number];
export type ChangeTarget = {
  order: string;
  sourceId: string;
  contract: string;
  anchor: string;
};
export type Proof = {
  style: string;
  name: string;
  color: string;
  spec: string;
  kind: string;
  supplier: string;
  unit: string;
  doc: string;
  date: string;
  buy: string;
  line: string;
  parent: string;
  author?: string;
  basis?: string;
};
export type Evidence = Proof & {
  field: Field;
  old: number | null;
  after: number | null;
  flag: "新增" | "缺行" | "回退" | "确认" | "更正" | "撤销" | "待核" | "";
  segment: string;
  before?: Proof;
  previousAt?: string;
};
export type ChangeEvent = ChangeTarget & {
  id: string;
  at: string;
  evidence: Evidence;
};
export type ChangeHealth = {
  at: string;
  initial: boolean;
  gapFrom: string | null;
  gapTo: string | null;
  interrupted: boolean;
};
export type ChangeStep = {
  id: string;
  at: string;
  old: number | null;
  after: number | null;
  flag: Evidence["flag"];
  doc: string;
  unit: string;
  previousUnit: string;
};
export type ChangeGroup = {
  id: string;
  day: string;
  field: Field;
  order: string;
  contract: string;
  name: string;
  color: string;
  style: string;
  supplier: string;
  unit: string;
  steps: ChangeStep[];
  unread: string[];
  net: number | null;
  alert: boolean;
};
export type ChangePage = {
  ownerId: string;
  health: ChangeHealth;
  groups: ChangeGroup[];
  total: number;
  size: number;
  page: number;
  suppliers: string[];
  unread: number;
  ids: string[];
  token: string;
  version: string;
};
export type MaterialNotes = {
  ownerId: string;
  anchor: string;
  canWrite: boolean;
  notes: { id: string; body: string; by: string; at: string }[];
};
