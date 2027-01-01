import { navigationReadCache } from "../../server-auth/session-read-cache";
import type { QuoteResponseRecord as QuoteRecord, QuoteSaveContent as ServerQuote } from "../../../server/quotes/quote-response";
import type { QuoteVersionCommand } from "../../../server/quotes/version-workflows";
import type { EstimateCommand } from "../../../server/quotes/estimate-workflows";
import type { QuoteConfirmationCommand } from "../../../server/quotes/confirmation-workflows";
import type { BusinessColumn, BusinessValues } from "../model/quote-business-view";
import type { BoardTask, BoardTaskCounts } from "../model/board-tasks";

export type QuoteServerListItem = {
  id: string;
  quoteCode: string;
  defaultRevisionId: string;
  version: number;
  filingRevision?: number;
  nextAction?: string;
  nextTask?: BoardTask;
  fxCount?: number;
  unitCosts?: (number | null)[] | null;
  planAmounts?: { price?: string; confirmed?: string }[];
  /** Only selected styleImage, proven default Revision relation; never an object URL/key. */
  styleImage?: { attachmentId: string; mimeType: string; byteSize: number; sha256: string } | null;
  schemeQuantities?: Array<string|null>;
  estimate?:number|null;
  estimateDisplay?: string;
  estimateSource?:string;
  plans?:Array<{id:string;name:string;target:string|null}>;
  business?: BusinessValues;
  confirmationSources?: Array<{ priceVersionId: string; linkage: "linked" | "unlinked" | "unknown"; termsVersion: number | null }>;
  summary?: { quoteStyleNo: string; styleName: string; brandName: string; salespersonName: string; status: string; quoteType: string; quoteDate: string | null; revisionLabel: string; priceVersionCount: number };
};

export type QuoteServerPage = {
  limit: number;
  offset: number;
  count: number;
  total?: number;
};

type QuoteListResult = { quotes: QuoteServerListItem[]; page: QuoteServerPage; taskCounts?: BoardTaskCounts };

export class QuoteServerError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "QuoteServerError";
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = await response.json() as T & { error?: { code?: string; message?: string } };
  if (!response.ok) {
    throw new QuoteServerError(
      response.status,
      payload.error?.code ?? "quote_request_failed",
      payload.error?.message ?? "Quote Server request failed",
    );
  }
  return payload;
}

export type QuoteServerClient = {
  list(query?: { limit?: number; offset?: number; search?: string; type?: string; status?: string; columns?: BusinessColumn[]; filing?: "active" | "archived"; board?: boolean; task?: BoardTask | "all" }, options?: { preload?: boolean }): Promise<QuoteListResult>;
  getById(quoteId: string): Promise<QuoteRecord>;
  create(): Promise<QuoteRecord>;
  save(quote: ServerQuote, expectedVersion: number): Promise<QuoteRecord>;
  versionWorkflow(quoteId: string, command: QuoteVersionCommand): Promise<QuoteRecord>;
  estimateWorkflow(quoteId: string, command: EstimateCommand): Promise<QuoteRecord>;
  confirmationWorkflow(quoteId: string, command: QuoteConfirmationCommand): Promise<QuoteRecord>;
};

export function createQuoteServerClient(options: { baseUrl?: string; fetchImpl?: typeof fetch; applicationCache?: boolean } = {}): QuoteServerClient {
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/u, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const request = async <T>(path: string, init?: RequestInit) => parseResponse<T>(await fetchImpl(`${baseUrl}${path}`, {
    credentials: "include",
    cache: "no-store",
    ...init,
  }));
  const mutation = (method: "POST" | "PUT", path: string, body: Record<string, unknown>) => request<{ quote: QuoteRecord }>(path, {
    method,
    headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
    body: JSON.stringify(body),
  }).then((payload) => payload.quote);
  return {
    list(query = {}, readOptions = {}) {
      const params = new URLSearchParams();
      if (query.limit !== undefined) params.set("limit", String(query.limit));
      if (query.offset !== undefined) params.set("offset", String(query.offset));
      for (const key of ["search", "type", "status"] as const) if (query[key]) params.set(key, query[key]);
      if (query.filing) params.set("filing", query.filing);
      if (query.board) params.set("board", "1");
      if (query.board && query.filing === "active" && query.task) params.set("task", query.task);
      if (query.columns) params.set("columns", query.columns.join(","));
      const path = `/api/v1/quotes${params.size ? `?${params}` : ""}`;
      const load = () => request<QuoteListResult>(path);
      return options.applicationCache ? readOptions.preload ? navigationReadCache.preload(path, load) : navigationReadCache.read(path, load) : load();
    },
    getById(quoteId) {
      return request<{ quote: QuoteRecord }>(`/api/v1/quotes/${encodeURIComponent(quoteId)}`).then((payload) => payload.quote);
    },
    create() {
      return mutation("POST", "/api/v1/quotes", {});
    },
    save(quote, expectedVersion) {
      const content = { ...quote };
      delete content.activeEstimateCost;
      delete content.estimateCostHistory;
      return mutation("PUT", `/api/v1/quotes/${encodeURIComponent(quote.id)}`, { quote: content, expectedVersion });
    },
    versionWorkflow(quoteId, command) {
      return mutation("POST", `/api/v1/quotes/${encodeURIComponent(quoteId)}/version-workflows`, command);
    },
    estimateWorkflow(quoteId, command) {
      return mutation("POST", `/api/v1/quotes/${encodeURIComponent(quoteId)}/estimate-workflows`, command);
    },
    confirmationWorkflow(quoteId, command) {
      return mutation("POST", `/api/v1/quotes/${encodeURIComponent(quoteId)}/confirmation-workflows`, command);
    },
  };
}

export const quoteServerClient = createQuoteServerClient({ applicationCache: true });

export async function changeQuote(id:string, expectedVersion:number, command:{action:"delete"}|{action:"copy";styleNo:string}|{action:"default";revisionId:string}){
  const result=await parseResponse<{quote:QuoteRecord}>(await fetch(`/api/v1/quotes/${encodeURIComponent(id)}/lifecycle`,{
    method:"POST",credentials:"include",headers:{"Content-Type":"application/json","X-Zhixu-Request":"1"},
    body:JSON.stringify({...command,expectedVersion})
  }));
  if (command.action === "delete") navigationReadCache.clear();
  return result.quote;
}

export async function fileQuote(row: QuoteServerListItem, archived: boolean, owner: string) {
  if (row.filingRevision === undefined) throw new Error("missing_personal_scope");
  try {
    return await parseResponse<{ archived: boolean; revision: number }>(await fetch(
      `/api/v1/quotes/${encodeURIComponent(row.id)}/personal-archive`,
      {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
        body: JSON.stringify({ archived, owner, expectedRevision: row.filingRevision, expectedVersion: row.version }),
      },
    ));
  } finally {
    navigationReadCache.clear();
  }
}
