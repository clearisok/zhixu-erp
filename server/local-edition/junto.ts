import type { IncomingHttpHeaders } from "node:http";

export const juntoHost = "next.weaveops.top";
export const juntoOrigin = "https://" + juntoHost;
export const juntoBuild = "weaveops-next-junto-v5";

// Only the local tunnel connector can reach the port published on loopback.
// Never use forwarded host, scheme or a request target to construct the origin.
export function juntoRequest(
  headers: IncomingHttpHeaders,
  method: string | undefined,
  target: string | undefined,
) {
  if (
    headers.host !== juntoHost ||
    !target?.startsWith("/") ||
    target.startsWith("//") ||
    target.includes("\\") ||
    (headers.origin !== undefined && headers.origin !== juntoOrigin)
  )
    return "reject";
  const read = method === "GET" || method === "HEAD";
  if (headers["x-forwarded-proto"] === "http" && read) return "https";
  if (
    headers["x-forwarded-proto"] !== "https" ||
    (!read && headers.origin !== juntoOrigin)
  )
    return "reject";
  if (read && target.split("?")[0] === "/") return "workbench";
  return "allow";
}

export function assertJuntoBuild(
  info: Record<string, unknown>,
  commit: string,
) {
  if (
    info.buildId !== juntoBuild ||
    !/^[0-9a-f]{40}$/.test(commit) ||
    info.gitCommit !== commit.slice(0, 8) ||
    info.environment !== "production" ||
    info.identityMode !== "session" ||
    info.quoteAuthority !== "server" ||
    info.quoteWriterMode !== "writable" ||
    info.masterSettingsAuthority !== "server" ||
    info.orderRead !== "snapshot"
  )
    throw Error("wrong_junto_build");
}
