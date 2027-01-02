import type { HistoryItem, Report } from "../../server/cost/model";

type Action = "sync" | "rate";
export type Progress = {
  done: number; total: number; jobId?: string; query?: string;
  factory?: string; action?: Action; checking?: boolean;
};
export type Task = {
  id: string; action?: Action; reportId?: string; query?: string; factory?: string;
  paused?: "unknown" | "offline" | "unavailable" | "ready";
};
export type ResponseData = {
  history: HistoryItem[];
  report?: Report;
  reportId?: string;
  jobId?: string;
  scope?: string;
  factory?: string;
  progress: Progress | null;
  receipts?: { id: string; action: Action; status: "running" | "saved" | "failed"; started: number }[];
};

const pending = "weaveops.cost.pending";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function remember(scope?: string, requestId?: string) {
  try {
    if (scope && requestId) sessionStorage.setItem(pending, scope + "/" + requestId);
    else sessionStorage.removeItem(pending);
  } catch { /* In private mode the server's receipt list still works. */ }
}
export function clearPendingCostRequest() {
  remember();
}
export function recalled(scope: string) {
  try {
    const key = sessionStorage.getItem(pending);
    if (key?.startsWith(scope + "/")) {
      const id = key.slice(scope.length + 1);
      if (uuid.test(id)) return id;
    }
    if (key) remember();
  } catch { /* Storage disabled. */ }
}

export class CostHttp extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number;
  constructor(response: Response, code: string, message: string) {
    super(message);
    this.status = response.status;
    this.code = code;
    const value = response.headers.get("retry-after")?.trim() || "";
    this.retryAfter = /^\d+$/.test(value) ? Number(value) * 1000 : Math.max(0, Date.parse(value) - Date.now()) || 0;
  }
}

export function retryDelay(error: unknown, attempt: number) {
  if (attempt >= 4) return;
  const temporary = error instanceof CostHttp
    ? error.status === 408 || error.status === 429 ||
      (error.status >= 500 && error.code !== "costing_report_unavailable")
    : error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError");
  if (temporary) return Math.max(1000 * 2 ** attempt, error instanceof CostHttp ? error.retryAfter : 0) + Math.random() * 200;
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

// GET only. Even a lost 202 must never replay the original read.
export async function follow(
  task: Task,
  signal: AbortSignal,
  get: (path: string, signal: AbortSignal, id?: string) => Promise<ResponseData>,
  update: (progress: Progress | null, message: string) => void,
): Promise<Task & { result?: ResponseData }> {
  const deadline = Date.now() + 330_000;
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(330_000)]);
  let failed = 0;
  let reportId = task.reportId;
  let query = task.query;
  let factory = task.factory;
  while (Date.now() < deadline) {
    try {
      if (!reportId) {
        const result = await get("/progress/" + task.id, bounded);
        bounded.throwIfAborted();
        if (result.jobId !== task.id) throw Error();
        if (result.progress) {
          const p = result.progress;
          if (p.jobId !== task.id) throw Error();
          query = p.query ?? query;
          factory = p.factory ?? factory;
          update(p, p.checking ? "正在核对本次结果，请勿重复同步" : "");
          failed = 0;
          await wait(p.checking ? 4000 : 1200, bounded);
          continue;
        }
        if (!result.reportId || !uuid.test(result.reportId)) throw Error();
        reportId = result.reportId;
        update(null, "已保存，正在打开本次结果");
      }
      const result = await get("/report/" + reportId, bounded, task.id);
      bounded.throwIfAborted();
      if (result.jobId !== task.id || result.report?.id !== reportId ||
          result.report.version !== 2 || !result.history.some(h => h.id === reportId)) throw Error();
      return { ...task, reportId, query, factory: result.factory ?? factory, result };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CostHttp && !reportId) {
        if (error.code === "costing_failed") throw error;
        if (error.code === "costing_unknown") return { ...task, paused: "unknown" as const };
      }
      const ms = retryDelay(error, failed++);
      if (!ms || Date.now() + ms >= deadline) break;
      update(null, reportId ? "已保存，正在重新打开本次结果" : "正在核对本次结果，请勿重复同步");
      await wait(ms, signal);
    }
  }
  return { ...task, query, factory, reportId, paused: reportId ? "unavailable" as const : "offline" as const };
}
