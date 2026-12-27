import { PassThrough } from "node:stream";
import { setImmediate } from "node:timers/promises";
import ExcelJS from "exceljs";
import { fillWorkbook, type Scenario } from "./workbook.ts";
import type { Input } from "./model.ts";
import type { Result } from "./engine.ts";
export async function workbook(
  input: Input,
  result: Result,
  comparisons: Scenario[],
): Promise<Buffer> {
  const stream = new PassThrough(),
    chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => chunks.push(chunk));
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
    useSharedStrings: false,
    zip: { zlib: { level: 3 } },
  });
  await fillWorkbook(book, input, result, comparisons, setImmediate);
  await book.commit();
  return Buffer.concat(chunks);
}
