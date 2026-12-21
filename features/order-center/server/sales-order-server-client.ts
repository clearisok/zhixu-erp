import { navigationReadCache } from "../../server-auth/session-read-cache";
import type {
  ServerSalesOrderDetailDto,
  ServerSalesOrderListQuery,
  ServerSalesOrderPage,
  ServerSalesOrderReadDto,
} from "./sales-order-server-model";
import type { DeliveryPlanSetDto } from "../../../server/sales-orders/delivery-plan-model";
import { createDeliveryPlanClient, DeliveryPlanClientError, type DeliveryPlanLease } from './delivery-plan-client';

export class SalesOrderServerReadError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SalesOrderServerReadError";
  }
}

export type SalesOrderServerClient = {
  list(query?: ServerSalesOrderListQuery, options?: { preload?: boolean; signal?: AbortSignal }): Promise<{ salesOrders: ServerSalesOrderReadDto[]; page: ServerSalesOrderPage }>;
  getById(id: string): Promise<ServerSalesOrderDetailDto>;
};

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = await response.json() as T & { error?: { code?: string; message?: string } };
  if (!response.ok) {
    throw new SalesOrderServerReadError(
      response.status,
      payload.error?.code ?? "sales_order_read_failed",
      payload.error?.message ?? "PostgreSQL SalesOrder 读取失败",
    );
  }
  return payload;
}

const listTimeoutMs = 15_000;

async function loadList(fetchImpl: typeof fetch, path: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const deadline = performance.now() + listTimeoutMs;
  const timeout = new SalesOrderServerReadError(0, "order_list_timeout", "订单加载超时，请重试。");
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(timeout), listTimeoutMs);
  try {
    const cancelled = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
    });
    const read = async () => {
      const response = await fetchImpl(path, { method: "GET", credentials: "include", cache: "no-store", signal: controller.signal });
      // Do not wait for an unavailable error body before invalidating access.
      if (response.status === 401 || response.status === 403) {
        void response.body?.cancel().catch(() => undefined);
        throw new SalesOrderServerReadError(response.status, "sales_order_read_denied", "订单访问受限");
      }
      const result = await parseResponse<{ salesOrders: ServerSalesOrderReadDto[]; page: ServerSalesOrderPage }>(response);
      // Synchronous JSON parsing can block the timer callback.
      if (performance.now() >= deadline) controller.abort(timeout);
      controller.signal.throwIfAborted();
      return result;
    };
    return await Promise.race([read(), cancelled]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export function createSalesOrderServerClient(options: {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  applicationCache?: boolean;
} = {}): SalesOrderServerClient {
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/u, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async list(query = {}, readOptions = {}) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") params.set(key, String(value));
      }
      const path = `${baseUrl}/api/v1/sales-orders${params.size ? `?${params}` : ""}`;
      const load = (signal?: AbortSignal) => loadList(fetchImpl, path, signal);
      if (!options.applicationCache) return load(readOptions.signal);
      return readOptions.preload ? navigationReadCache.preload(path, load)
        : navigationReadCache.read(path, load, 0, false, readOptions.signal);
    },
    async getById(id) {
      const response = await fetchImpl(`${baseUrl}/api/v1/sales-orders/${encodeURIComponent(id)}`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });
      return (await parseResponse<{ salesOrder: ServerSalesOrderDetailDto }>(response)).salesOrder;
    },
  };
}

export const salesOrderServerClient = createSalesOrderServerClient({ applicationCache: true });

/** Separate request/snapshot from order detail; no PATCH or Browser fallback. */
export async function readServerDeliveryPlans(id: string, options: {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  lease?: DeliveryPlanLease;
  signal?: AbortSignal;
} = {}): Promise<DeliveryPlanSetDto> {
  try { return await createDeliveryPlanClient(options).read(id, options.lease ?? (() => true), options.signal); }
  catch (error) {
    if (error instanceof DeliveryPlanClientError) throw new SalesOrderServerReadError(error.status, error.code, error.message);
    throw error;
  }
}
