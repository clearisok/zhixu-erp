import { snapshot } from "./demo-runtime";
import type { OrderCenterServerListViewModel } from "../features/order-center/server/sales-order-server-model";
import type { Candidate } from "./local-catalog";
import type { Input } from "./model";
import type { Order } from "../features/next-desk/model";

// A module-local binding only for the Next boards' direct read. Never fall
// back to a browser request, including for new calls added by later versions.
export async function readDemoCargo(path: string, init?: RequestInit) {
  if (path !== "/api/v1/cargo" || (init?.method && init.method !== "GET"))
    throw Error("仅提供试排台账");
  init?.signal?.throwIfAborted();
  return Response.json(snapshot().book);
}
export function boardOrders(
  p: Input,
  orders: Order[],
  catalog?: Candidate[],
): OrderCenterServerListViewModel[] {
  return orders.map((o) => {
    const lines = p.orders.filter((row) => row.contract === o.salesContractNo);
    const original = catalog?.find((c) => c.contract === o.salesContractNo);
    return {
      id: o.id,
      version: 1,
      orderNo: o.orderNo,
      creationSource: original ? "ainuoke" : "manual",
      lifecycleState: original ? "draft" : "active",
      billNo: o.salesContractNo,
      factoryStyleNo: o.styleNo,
      styleNo: o.styleNo,
      customerName: lines[0]?.customer ?? "",
      companyName: "",
      brandName: o.brandName,
      initialQuantity: o.quantity,
      sourceLifecycleStatus: "",
      contractDate: null,
      contractDeliveryDate: original?.due ?? o.contractDeliveryDate,
      colorCount: original
        ? new Set(original.colors.map((c) => c.name)).size
        : new Set(lines.map((l) => l.color)).size,
      createdAt: p.updated,
      updatedAt: p.updated,
    };
  });
}
