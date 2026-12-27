import ExcelJS from "exceljs";
import { fillWorkbook, type Scenario } from "./workbook.ts";
import type { Input } from "./model.ts";
import type { Result } from "./engine.ts";

export async function download(
  input: Input,
  result: Result,
  scenarios: Scenario[],
) {
  const book = new ExcelJS.Workbook();
  await fillWorkbook(
    book,
    input,
    result,
    scenarios,
    () => new Promise((resolve) => setTimeout(resolve, 0)),
  );
  return new Blob([await book.xlsx.writeBuffer()], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
