import type { previewCatalog } from "./catalog.js";
import { inspect, SourceError } from "./contract.js";
import { verifyOrderRead, type OrderRead } from "./next-order-capture.js";
export type OrderBatch = {
  version: 1;
  phase: "priority" | "verify" | "automatic";
  reads: OrderRead[];
};
function valid(v: unknown): asserts v {
  if (!v) throw new SourceError("next_order_batch_invalid");
}
export function validateOrderBatch(
  orders: unknown,
  checked: Awaited<ReturnType<typeof previewCatalog>>,
  now: number,
): asserts orders is OrderBatch {
  const b = orders as OrderBatch;
  valid(
    b &&
      typeof b === "object" &&
      Object.keys(b).sort().join(",") === "phase,reads,version" &&
      b.version === 1 &&
      ["priority", "verify", "automatic"].includes(b.phase) &&
      Array.isArray(b.reads) &&
      b.reads.length > 0 &&
      b.reads.length <= 25,
  );
  inspect(b);
  const available = new Set(checked.rows.map((r) => r.salesContractNo));
  const at = Date.parse(checked.capturedAt);
  valid(
    Number.isFinite(now) &&
      at <= now &&
      now - Date.parse(checked.bundle.discoveryBefore[0].fetchedAt) <= 600000,
  );
  for (const r of b.reads) {
    valid(r && available.delete(r.contract));
    verifyOrderRead(r, now);
    if ("pages" in r)
      valid(
        [...r.pages, ...r.verification].every(
          (p) => Date.parse(p.fetchedAt) >= at,
        ),
      );
  }
}
