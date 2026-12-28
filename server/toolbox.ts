import type { IncomingMessage, ServerResponse } from "node:http";
import { toolbox, type Tool, type ToolEntry } from "../features/toolbox/catalog.js";
import { loginHref } from "../features/server-auth/login-route.js";
import type { IdentityAuthority } from "./auth/identity-authority.js";
import { HttpError } from "./http/errors.js";
import { sendJson } from "./http/responses.js";

export type ToolboxPolicy = {
  audience: Record<Tool["group"], ReadonlySet<string>>;
  enabled: ReadonlySet<string>;
  origin?: string;
};

// Explicit opt-in per group and task. Never infer a tool grant from an ERP role.
export function nextToolbox(env: NodeJS.ProcessEnv): ToolboxPolicy | undefined {
  if (env.WEAVEOPS_NEXT_TOOLBOX !== "1") return;
  const list = (value?: string) => new Set(value?.split(",").map(v => v.trim()).filter(Boolean));
  return {
    audience: {
      upload: list(env.WEAVEOPS_TOOLBOX_UPLOAD_USERS),
      reconcile: list(env.WEAVEOPS_TOOLBOX_RECONCILE_USERS),
    },
    enabled: list(env.WEAVEOPS_TOOLBOX_ACTIONS),
    origin: env.WEAVEOPS_TOOLBOX_ORIGIN,
  };
}

function trustedOrigin(raw: string | undefined, siteOrigins: readonly string[]) {
  if (!raw || !siteOrigins.length) return;
  const target = URL.parse(raw);
  if (!target || target.protocol !== "https:" || target.origin !== raw) return;
  // Host-only session cookies are shared across ports on the same host.
  const host = (url: URL) => url.hostname.replace(/\.$/, "");
  if (siteOrigins.some(site => host(new URL(site)) === host(target))) return;
  return target.origin;
}

export async function routeToolbox(
  request: IncomingMessage,
  response: ServerResponse,
  deps: { localCargo: boolean; identityAuthority: IdentityAuthority; allowedOrigins: readonly string[]; toolbox?: ToolboxPolicy },
) {
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  const policy = deps.toolbox;
  const catalog = request.url === "/api/v1/toolbox";
  // Exact raw matches exclude query selectors, arbitrary URLs and encoded paths.
  const tool = toolbox.find(t => request.url === "/api/v1/toolbox/open/" + t.id);
  if (!deps.localCargo || deps.identityAuthority.mode !== "session" || (!catalog && !tool))
    throw new HttpError(404, "not_found", "未找到工具入口");
  if (request.method !== "GET")
    throw new HttpError(405, "method_not_allowed", "仅支持读取");
  if (tool && (request.headers["sec-purpose"] || request.headers.purpose ||
      request.headers["sec-fetch-site"] === "cross-site"))
    throw new HttpError(403, "toolbox_navigation_required", "请从工具箱打开");

  const actor = await deps.identityAuthority.resolve(request);
  if (!actor) {
    if (tool && request.headers["sec-fetch-mode"] === "navigate") {
      response.writeHead(303, { Location: loginHref("/toolbox") });
      response.end();
      return;
    }
    throw new HttpError(401, "authentication_required", "请重新登录");
  }
  const origin = trustedOrigin(policy?.origin, deps.allowedOrigins);
  const entries: ToolEntry[] = toolbox
    .filter(t => policy?.audience[t.group].has(actor.userId))
    .map(t => ({
      id: t.id,
      state: !policy?.enabled.has(t.id) ? "disabled" : origin ? "available" : "unconfigured",
    }));
  if (!tool) return sendJson(response, 200, { userId: actor.userId, entries });

  const entry = entries.find(item => item.id === tool.id);
  if (!entry) throw new HttpError(403, "toolbox_denied", "当前账号没有此工具的使用权限");
  if (entry.state !== "available" || !origin)
    throw new HttpError(503, "toolbox_unavailable", "该入口暂不可用，请返回工具箱");
  // Only a server-defined action can select the destination fragment.
  response.writeHead(302, { Location: origin + "/#" + tool.id });
  response.end();
}
