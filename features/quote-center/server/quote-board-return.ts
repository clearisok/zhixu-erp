import type { ServerSessionState } from "../../server-auth/server-session-model";

export type PricePosition = {
  tab?: "main" | "all" | "history" | "orders";
  revisionId: string;
  planKey: string;
  selectedKey: string;
  expanded: string[];
  rowId: string;
  scrollTop: number;
};

export type QuoteBoardPosition = {
  price?: PricePosition;
  selectedId: string;
  filter: string;
  scrollTop: number;
};

type BoardReturn = {
  query: { search: string; type: string; status: string; offset: number };
  archived: boolean;
  position: QuoteBoardPosition;
};

// The session provider replaces its value on logout and permission changes.
// Keep only navigation state in this tab, never quote rows or monetary values.
const returns = new WeakMap<ServerSessionState, Map<string, BoardReturn>>();

export function rememberQuoteBoard(session: ServerSessionState, state: BoardReturn) {
  const entries = returns.get(session) ?? new Map<string, BoardReturn>();
  if (entries.size >= 10) entries.delete(entries.keys().next().value!);
  const key = crypto.getRandomValues(new Uint32Array(3)).join("-");
  entries.set(key, state);
  returns.set(session, entries);
  return key;
}

type Params = Pick<URLSearchParams, "get">;
export function readQuoteBoard(session: ServerSessionState, params: Params) {
  if (params.get("view") !== "board") return;
  const state = returns.get(session)?.get(params.get("back") ?? "");
  return state?.archived === (params.get("filing") === "archived") ? state : undefined;
}

export function quoteListReturn(session: ServerSessionState, params: Params, id: string) {
  const view = params.get("view");
  if (view !== "board" && view !== "detail") return "/quote-center";
  const query = new URLSearchParams({ view });
  if (params.get("filing") === "archived") query.set("filing", "archived");
  if (readQuoteBoard(session, params)?.position.selectedId === id) query.set("back", params.get("back")!);
  return "/quote-center?" + query;
}
