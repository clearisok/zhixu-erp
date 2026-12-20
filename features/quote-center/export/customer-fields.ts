import type { ExportPriceVersionData } from "./quote-export-mappers";
export const customerFields = {
  unitPrices: "面辅料单价",
  amounts: "分项金额",
  labor: "经销工价",
  markup: "成本加成",
};
export type CustomerField = keyof typeof customerFields;
export function selectCustomerFields(data: ExportPriceVersionData, fields: CustomerField[] = []) {
  for (const row of [...data.fabricRows, ...data.trimRows, ...data.otherCostRows, ...data.outsourcingRows]) {
    if (!fields.includes("unitPrices")) row.unitPrice = null;
    if (!fields.includes("amounts")) {
      row.estimatedCost = null;
      row.actualCost = null;
    }
  }
  const s = data.summary;
  if (!fields.includes("amounts")) s.fabricCost = s.trimCost = s.otherCost = null;
  if (!fields.includes("labor")) {
    s.laborRmb = null;
    for (const row of data.laborRows) row.unitPrice = row.actualCost = row.estimatedCost = null;
  }
  if (!fields.includes("markup")) s.markupRate = null;
  if (!fields.includes("amounts") || !fields.includes("labor") || !fields.includes("markup")) s.preMarkupTotal = null;
  return data;
}
