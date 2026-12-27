import type { Order } from "../features/next-desk/model.ts";
import { validDay, type Input } from "./model.ts";

/** Stable local link for colour/size rows of the same preview contract.
 * Never use the demo id for a real server order lookup. */
export function demoOrders(p: Input): Order[] {
  const grouped = new Map<string, Input["orders"]>();
  for (const row of p.orders) {
    if (!row.contract.trim()) continue;
    if (!grouped.has(row.contract)) grouped.set(row.contract, []);
    grouped.get(row.contract)!.push(row);
  }
  return [...grouped].map(([contract, rows]) => {
    const head = rows.reduce((a, b) => (a.id < b.id ? a : b));
    const sum = rows.reduce((n, row) => n + row.qty, 0);
    return {
      id: head.id,
      orderNo: head.internal ?? head.id,
      styleNo: [...new Set(rows.map((o) => o.style))].join(" / "),
      brandName: [...new Set(rows.map((o) => o.brand).filter(Boolean))].join(
        " / ",
      ),
      quantity: rows.every(
        (o) =>
          Number.isSafeInteger(o.qty) &&
          o.qty >= 0 &&
          (o.total === undefined || o.total === sum),
      )
        ? sum
        : null,
      contractDeliveryDate:
        validDay(head.due) && rows.every((o) => o.due === head.due)
          ? head.due
          : null,
      salesContractNo: contract,
      businessSource: p.version.startsWith("LOCAL-")
        ? "本机副本试排"
        : "本机模拟",
      lifecycleState: p.version.startsWith("LOCAL-") ? "draft" : "active",
      attribution: { historicalDuplicate: false },
    };
  });
}
