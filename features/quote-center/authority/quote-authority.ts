import { isOrderReadRoute, orderReadEnabled } from "../../order-center/server/read-capability.js";
export type QuoteAuthority = "browser" | "server";
declare const __ZHIXU_BUILD_INFO__: { quoteAuthority?: string; nextDesk?: boolean; buildId?: string };
export function parseQuoteAuthority(value?: string): QuoteAuthority {
  if (value === undefined || value === "" || value === "browser") return "browser";
  if (value === "server") return "server";
  throw new Error("invalid_quote_authority");
}
export function validateQuoteAuthority(authority: QuoteAuthority, masters: string, writer: string): void {
  if (authority === "server" && (masters !== "server" || writer !== "writable")) throw new Error("invalid_server_quote_authority_combination");
}
export function quoteAuthority(): QuoteAuthority {
  return parseQuoteAuthority(typeof __ZHIXU_BUILD_INFO__ !== "undefined" ? __ZHIXU_BUILD_INFO__.quoteAuthority : process.env.NEXT_PUBLIC_ZHIXU_QUOTE_AUTHORITY);
}
export function nextDeskEnabled(){
  return typeof __ZHIXU_BUILD_INFO__ !== "undefined" && __ZHIXU_BUILD_INFO__.nextDesk === true;
}
export function isServerQuoteRoute(path: string): boolean {
  return ["/", "/quote-center", "/quote-center/new", "/quote-center/detail", "/basic-settings/brands", "/basic-settings/customer-salespeople", "/basic-settings/fabrics", "/basic-settings/trims", "/system-settings/quote-settings", "/system-settings/operation-logs", "/system-settings/ainuoke-sync-records", "/system-settings/ainuoke-account", "/basic-settings/user-permissions", "/order-center", "/order-center/server-detail", "/order-center/style-progress/detail", "/system-settings/progress-settings", "/system-settings/roles", "/system-settings/users", "/basic-settings/production-groups", "/basic-settings/outsource-factories", "/system-settings/production-infrastructure", "/production-scheduling", "/closing-center", "/closing-center/detail", "/workbench", "/styles", "/materials", "/transit", "/costing", "/toolbox"].includes(path);
}

export function isEnabledServerRoute(path:string):boolean {
  if ((path === "/system-settings/ainuoke-account" || path === "/toolbox") && (!nextDeskEnabled() || __ZHIXU_BUILD_INFO__.buildId !== "weaveops-next-junto-v5")) return false;
  if (["/workbench","/styles","/materials","/transit","/costing"].includes(path) && !nextDeskEnabled()) return false;
  return isServerQuoteRoute(path) && (!(isOrderReadRoute(path) || path === "/production-scheduling" || path.startsWith("/closing-center")) || orderReadEnabled());
}
