/** The review UI never needs the other plans' prices, quantities or cost values. */
export type ConfirmationIssue = {
  planId: string;
  name: string;
  page: "base" | "cost" | "price";
  field: string;
  message: string;
  blocking: boolean;
};
export type ConfirmationReadiness = {
  first: boolean;
  version: number;
  issues: ConfirmationIssue[];
  canExcept: boolean;
  estimateVersion?: number;
};
export const validException = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= 200 &&
  !/[\u0000-\u001f]|^(data:|javascript:)/i.test(value.trim());
