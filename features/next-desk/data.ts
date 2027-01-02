import type { Cargo, Order, Quote, Workbook } from "./model.ts";
import { columns, shipFields, reconcile, type Batch } from "./model.ts";
export async function json(path: string, options: RequestInit) {
  const res = await fetch("/api/v1/" + path, {
    ...options,
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!res.ok) {
    const x = await res.json().catch(() => null);
    throw Object.assign(
      Error(
        res.status === 401
          ? "登录已失效，请重新登录"
          : x?.error?.message || "无法读取数据，请重试",
      ),
      { status: res.status },
    );
  }
  return res.json();
}
class ListChanged extends Error {
  constructor() {
    super("分页数据已变化，请刷新");
  }
}

function cursor<T extends { id: string }>(
  path: string,
  key: string,
  enabled: boolean,
  signal: AbortSignal,
  bulk = false,
) {
  const limit = bulk ? 200 : 50;
  const rows: T[] = [];
  const seen = new Set<string>();
  let total: number | undefined = enabled ? undefined : 0;
  const remaining = () => total === undefined || rows.length < total;
  async function readPage(offset: number) {
    const result = await json(path + "limit=" + limit + "&offset=" + offset, {
      ...(key === "salesOrders"
        ? { headers: { "X-WeaveOps-View": "workbench" } }
        : {}),
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    });
    signal.throwIfAborted();
    const batch: T[] = result[key],
      page = result.page;
    if (
      !Array.isArray(batch) ||
      !Number.isSafeInteger(page?.total) ||
      page.total < 0 ||
      (total !== undefined && page.total !== total) ||
      ((bulk || page.offset !== undefined) && page.offset !== offset) ||
      (bulk && batch.length !== Math.min(limit, page.total - offset)) ||
      offset + batch.length > page.total ||
      (!batch.length && offset < page.total)
    )
      throw new ListChanged();
    return { batch, count: page.total as number };
  }
  async function next() {
    if (!remaining()) return;
    // Only complete order indexes fan out, after the first page establishes
    // the total. Promise.all preserves offset order even on a slow connection.
    const offsets = [rows.length];
    if (bulk && total !== undefined) {
      for (
        let i = rows.length + limit;
        i < total && offsets.length < 3;
        i += limit
      )
        offsets.push(i);
    }
    const pages = await Promise.all(offsets.map(readPage));
    signal.throwIfAborted();
    for (const { batch, count } of pages) {
      for (const row of batch) {
        if (!row?.id || seen.has(row.id)) throw new ListChanged();
        seen.add(row.id);
      }
      rows.push(...batch);
      total = count;
    }
  }
  async function finish() {
    while (remaining()) await next();
  }
  return { rows, seen, next, remaining, finish };
}

function fatal(error: unknown) {
  return (
    error instanceof ListChanged ||
    (error instanceof Error &&
      "status" in error &&
      (error.status === 401 || error.status === 403))
  );
}

// One cursor pair per refresh. A directly requested contract never advances the list offset.
export async function openWorkbook(
  signal: AbortSignal,
  canOrder: boolean,
  canQuote: boolean,
  focus = "",
  mode: "progressive" | "complete" = "progressive",
) {
  const orders = cursor<Order>(
    "sales-orders?",
    "salesOrders",
    canOrder,
    signal,
    mode === "complete",
  );
  const quotes = cursor<Quote>(
    "quotes?columns=styleImage&",
    "quotes",
    canQuote,
    signal,
  );
  const [cargo] = await Promise.all([
    canOrder
      ? (json("cargo", { signal }) as Promise<Cargo>)
      : { lines: [], shipments: [], history: [], links: [] },
    orders.next(),
    quotes.next(),
  ]);
  let pinned: Order | undefined;
  if (
    orders.remaining() &&
    !orders.seen.has(focus) &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(focus)
  ) {
    try {
      const { salesOrder } = await json("sales-orders/" + focus, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      });
      if (
        salesOrder?.id === focus &&
        salesOrder.attribution?.historicalDuplicate === false
      )
        pinned = salesOrder;
    } catch (error) {
      if (fatal(error) || signal.aborted) throw error;
      // The regular list can still resolve the contract.
    }
  }
  function snapshot(): Workbook {
    const moreOrders = orders.remaining(),
      moreQuotes = quotes.remaining();
    return {
      ...cargo,
      orders:
        (pinned && moreOrders && !orders.seen.has(pinned.id)
          ? [...orders.rows, pinned]
          : orders.rows).filter(o => o.lifecycleState !== "cancelled"),
      quotes: quotes.rows.slice(),
      ...(moreOrders || moreQuotes
        ? { partial: { orders: moreOrders, quotes: moreQuotes } }
        : {}),
    };
  }
  async function finish() {
    // Keep advancing the other list on a transport failure. Never display partial
    // data on permission loss or if offsets no longer describe the same list.
    const read = async (list: typeof orders | typeof quotes) => {
      try {
        await list.finish();
      } catch (error) {
        if (signal.aborted || fatal(error)) throw error;
      }
    };
    await Promise.all([read(orders), read(quotes)]);
    signal.throwIfAborted();
    return snapshot();
  }
  return { first: snapshot(), finish };
}

export async function load(
  signal: AbortSignal,
  canOrder: boolean,
  canQuote: boolean,
): Promise<Workbook> {
  const { first, finish } = await openWorkbook(
    signal,
    canOrder,
    canQuote,
    "",
    "complete",
  );
  const book = first.partial ? await finish() : first;
  if (book.partial) throw Error("无法读取全部记录，请重试");
  return book;
}
export const write = (body: unknown) =>
  json("cargo", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
    body: JSON.stringify(body),
  });
export async function exportRows(
  name: string,
  rows: (string | number)[][],
  format?: (sheet: import("exceljs").Worksheet) => void,
  signal?: AbortSignal,
) {
  const { Workbook } = await import("exceljs");
  signal?.throwIfAborted();
  const book = new Workbook(),
    sheet = book.addWorksheet(name);
  sheet.addRows(rows);
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.columns.forEach((col, i) => {
    col.width = i === rows[0].length - 1 ? 36 : 20;
  });
  sheet.getRow(1).font = { bold: true };
  format?.(sheet);
  const raw = await book.xlsx.writeBuffer();
  signal?.throwIfAborted();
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
