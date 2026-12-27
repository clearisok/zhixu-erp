import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { calculate } from "./engine.ts";
import { workbook } from "./excel.ts";
import { plus } from "./model.ts";
import { sample } from "./sample.ts";

async function reopen(bytes: Buffer) {
  const excel = new ExcelJS.Workbook();
  await excel.xlsx.load(bytes as unknown as ArrayBuffer);
  return excel.worksheets;
}
function audit(bytes: Buffer, original = false) {
  const file = fileURLToPath(new URL("./check_excel.py", import.meta.url));
  const report = execFileSync(
    "python3",
    [file, "-", ...(original ? ["--sample"] : [])],
    { input: bytes, encoding: "utf8" },
  );
  return JSON.parse(report);
}

test("六表回读 · Python 独立核对示例、逐行余量和跨表合计", async () => {
  const input = sample(),
    result = calculate(input);
  const alternate = sample();
  alternate.basis = "confirmed";
  const bytes = await workbook(input, result, [
    { name: "仅确认", input: alternate, result: calculate(alternate) },
  ]);
  const counts = audit(bytes, true);
  assert.equal(counts.orders, input.orders.length);
  assert.equal(counts.advice, result.advice.length);
  assert.equal(counts.warnings, result.warnings.length);
  assert.equal(counts.scenarios, 2);
  const sheets = await reopen(bytes);
  assert.equal(sheets.length, 6);
  for (const s of sheets) {
    assert.equal(s.views[0].state, "frozen");
    assert.equal(
      s.autoFilter,
      "A1:" + s.getColumn(s.columnCount).letter + s.rowCount,
    );
    assert.equal(s.getCell("A1").font.bold, true);
  }
  assert.equal(sheets[0].getCell("H2").numFmt, "yyyy-mm-dd");
  assert.equal(
    (sheets[0].getCell("H2").value as Date).toISOString(),
    input.today + "T00:00:00.000Z",
  );
  assert.equal(sheets[1].getCell("K2").value, 1.2);
  assert.equal(sheets[4].getCell("A3").value, "仅确认");
  assert.equal(sheets[4].getCell("B3").value, "仅确认库存");
});

test("共用库存到货按池和日期仅计一次，保留无生产日的到货", async () => {
  const input = sample();
  for (const [id, offset, qty] of [
    ["r1", 2, 216],
    ["r2", 2, 34],
    ["r3", 16, 18],
  ] as const) {
    input.events.push({
      id,
      material: "L04",
      qty,
      kind: "ship",
      date: input.today,
      unit: "个",
      eta: plus(input.today, offset),
    });
  }
  const bytes = await workbook(input, calculate(input), []);
  const [, daily] = await reopen(bytes);
  const arrivals: number[] = [];
  daily.eachRow((row) => {
    if (row.getCell(6).value === "L04" && row.getCell(7).value != null)
      arrivals.push(Number(row.getCell(7).value));
  });
  assert.deepEqual(arrivals, [250, 18]);
  audit(bytes);
});

test("文本保持字面值，未知量和零不合并，重复导出不改动结果", async () => {
  const input = sample();
  input.orders[0].brand = "=2+2";
  const result = calculate(input);
  const snapshot = structuredClone({ input, result });
  const bytes = await workbook(input, result, []);
  const [summary] = await reopen(bytes);
  assert.equal(summary.getCell("V2").type, ExcelJS.ValueType.String);
  assert.equal(summary.getCell("V2").value, "=2+2");
  const known = summary.findRow(
    result.summary.findIndex((s) => s.order === "B1") + 2,
  )!;
  const unknown = summary.findRow(
    result.summary.findIndex((s) => s.order === "G1") + 2,
  )!;
  assert.equal(known.getCell("I").value, 0);
  assert.equal(unknown.getCell("I").value, "待核");
  await workbook(input, result, []);
  assert.deepEqual({ input, result }, snapshot);
});

test("无排单或无缺口时保留表头，不制造占位业务明细", async () => {
  const input = {
    ...sample(),
    orders: [],
    segments: [],
    events: [],
    usage: [],
    materials: [],
  };
  const bytes = await workbook(input, calculate(input), []);
  const sheets = await reopen(bytes);
  assert.deepEqual(
    sheets.map((s) => s.rowCount),
    [1, 1, 1, 1, 2, 1],
  );
  assert.equal(audit(bytes).orders, 0);
});
