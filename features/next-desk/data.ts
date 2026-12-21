import type { Cargo, Order, Quote, Workbook } from "./model";
import { columns, shipFields, reconcile, type Batch } from "./model";
async function json(path: string, options: RequestInit) {
  const res = await fetch("/api/v1/" + path, {
    ...options,
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!res.ok) {
    const x = await res.json().catch(() => null);
    throw Error(
      res.status === 401
        ? "登录已失效，请重新登录"
        : x?.error?.message || "无法读取数据，请重试",
    );
  }
  return res.json();
}
async function pages<T>(path: string, key: string, signal: AbortSignal) {
  const list: T[] = [];
  for (;;) {
    const result = await json(path + "limit=50&offset=" + list.length, {
      signal,
    });
    list.push(...result[key]);
    if (list.length >= result.page.total) return list;
    if (!result[key].length) throw Error("分页数据已变化，请刷新");
  }
}
export async function load(
  signal: AbortSignal,
  canOrder: boolean,
  canQuote: boolean,
): Promise<Workbook> {
  const [cargo, orders, quotes] = await Promise.all([
    canOrder
      ? (json("cargo", { signal }) as Promise<Cargo>)
      : { lines: [], shipments: [], history: [], links: [] },
    canOrder ? pages<Order>("sales-orders?", "salesOrders", signal) : [],
    canQuote
      ? pages<Quote>("quotes?columns=styleImage&", "quotes", signal)
      : [],
  ]);
  return { ...cargo, orders, quotes };
}
export const write = (body: unknown) =>
  json("cargo", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
    body: JSON.stringify(body),
  });
export async function exportRows(name: string, rows: (string | number)[][]) {
  const { Workbook } = await import("exceljs");
  const book = new Workbook(),
    sheet = book.addWorksheet(name);
  sheet.addRows(rows);
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.columns.forEach((col, i) => {
    col.width = i === rows[0].length - 1 ? 36 : 20;
  });
  sheet.getRow(1).font = { bold: true };
  const raw = await book.xlsx.writeBuffer();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([raw]));
  a.download = name + ".xlsx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const exportShips = (list: Batch[], now: string) =>
  exportRows("出运批次", [columns, ...list.map((s) => shipFields(s, now))]);
export async function compareFile(file: File, ship: Batch[], now: string) {
  if (file.size > 2 * 1024 * 1024 || !file.name.endsWith(".xlsx"))
    throw Error("请选择 2 MB 以内的出运批次 .xlsx");
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  if (!sheet || sheet.rowCount > 5001) throw Error("单次最多核对 5000 条记录");
  const rows: string[][] = [];
  sheet.eachRow((r) =>
    rows.push(columns.map((_, i) => r.getCell(i + 1).text.trim())),
  );
  return reconcile(rows, ship, now);
}
import type { projectOrderCommercialState } from "../../server/sales-orders/commercial-projection";
export async function adopted(
  id: string,
  signal: AbortSignal,
): Promise<ReturnType<typeof projectOrderCommercialState>> {
  const state = await json(
    "sales-orders/" + encodeURIComponent(id) + "/commercial-versions",
    { signal },
  );
  if (
    !["order-commercial-read.v1", "order-commercial-read.v2"].includes(
      state.contract,
    ) ||
    (state.current && state.current.salesOrderId !== id)
  )
    throw Error("无法核对订单成交依据");
  return state;
}
