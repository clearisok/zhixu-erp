import type { IncomingMessage, ServerResponse } from "node:http";
import { currentGrants, type GrantPolicy } from "./auth/toolbox-grants.js";
import type { Pool } from "pg";
import { invoiceReviewPath, toolbox, type Tool, type ToolEntry } from "../features/toolbox/catalog.js";
import { loginHref } from "../features/server-auth/login-route.js";
import type { IdentityAuthority } from "./auth/identity-authority.js";
import { HttpError } from "./http/errors.js";
import { sendJson } from "./http/responses.js";
import { assertMutationBoundary, readJsonBody } from "./http/request.js";
import { actorPattern } from "./personal-ainuoke/contract.js";
import { edgeToolUsers, sendTool, taskPrefix, toolOperation, type EdgeToolUsers } from "./personal-ainuoke/tool-port.js";
import { configuredToolSite, type ToolSite, siteUnavailable } from "./toolbox-site.js";
import { readPlanRule, requirePlanAdmin, savePlanRule } from "./toolbox-plan-rules.js";

import { planRecords, planResult, recordsRoute } from "./toolbox-plan-records.js";

export type ToolboxPolicy = EdgeToolUsers & {
  // A test installation may narrow its synthetic audience. Live sites use the intranet gate.
  planDraftUsers?: ReadonlySet<string>;
  allPlanUsers?: boolean;
  managedGrants?: GrantPolicy;
  audience: Record<Tool["group"], ReadonlySet<string>>;
  enabled: ReadonlySet<string>;
  origin?: string;
  // undefined is legacy-only. null means the site was requested but is not ready.
  site?: ToolSite | null;
};

// Explicit opt-in per group and task. Never infer a tool grant from an ERP role.
export function nextToolbox(
  env: NodeJS.ProcessEnv,
  site: ToolSite | null | undefined = configuredToolSite(env),
): ToolboxPolicy | undefined {
  if (env.WEAVEOPS_NEXT_TOOLBOX !== "1") return;
  const list = (value?: string) =>
    new Set(
      value
        ?.split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    );
  const audience = {
    upload: list(env.WEAVEOPS_TOOLBOX_UPLOAD_USERS),
    reconcile: list(env.WEAVEOPS_TOOLBOX_RECONCILE_USERS),
  };
  const enabled = list(env.WEAVEOPS_TOOLBOX_ACTIONS);
  const edge = site?.intranet && !site.writes ? edgeToolUsers(env) : {};
  let managedGrants: GrantPolicy | undefined;
  if (env.WEAVEOPS_TOOLBOX_MANAGED === "1") {
    if (!site?.intranet || site.writes || env.WEAVEOPS_EDGE_ONLY !== "1" ||
        env.WEAVEOPS_TOOLBOX_WRITES !== "0" || env.WEAVEOPS_EDGE_AUTO_UPLOAD_USERS)
      throw Error("invalid_managed_toolbox");
    managedGrants = {
      legacy: {
        upload: new Set([...audience.upload].filter(id => edge.edgeUploadUsers?.has(id))),
        review: new Set([...audience.reconcile].filter(id => edge.edgeReviewUsers?.has(id))),
      },
      enabled: {
        upload: enabled.has("upload") && !!edge.edgeUploadUsers,
        review: enabled.has("review") && !!edge.edgeReviewUsers,
      },
    };
  }
  return {
    audience, enabled, managedGrants, ...edge,
    ...(env.WEAVEOPS_EDGE_ONLY === "1" && env.WEAVEOPS_PLAN_DRAFTS === "1" &&
      env.WEAVEOPS_TOOLBOX_WRITES === "0" && site?.intranet && !site.writes
      ? { allPlanUsers: true } : {}),
    origin: site === undefined ? env.WEAVEOPS_TOOLBOX_ORIGIN : undefined,
    site,
  };
}

function trustedOrigin(raw: string | undefined, siteOrigins: readonly string[]) {
  if (!raw || !siteOrigins.length) return;
  const target = URL.parse(raw);
  if (!target || target.protocol !== "https:" || target.origin !== raw) return;
  // Host-only session cookies are shared across ports on the same host.
  const host = (url: URL) => url.hostname.replace(/\.$/, "");
  if (siteOrigins.some((site) => host(new URL(site)) === host(target))) return;
  return target.origin;
}

export async function routeToolbox(
  request: IncomingMessage,
  response: ServerResponse,
  deps: {
    pool: Pool;
    localCargo: boolean;
    identityAuthority: IdentityAuthority;
    allowedOrigins: readonly string[];
    toolbox?: ToolboxPolicy;
  },
  showLogin?: () => Promise<boolean>,
) {
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  const policy = deps.toolbox;
  const raw = request.url ?? "";
  const catalog = raw === "/api/v1/toolbox";
  const local = policy?.site !== undefined;
  const settings = local && raw === "/toolbox/plan/settings";
  const ruleApi = local && raw === "/api/v1/toolbox/plan-rule";
  const records = local && recordsRoute(raw);
  const invoices = local && raw === invoiceReviewPath;
  const page = local && toolbox.find((t) => settings ? t.id === "plan" : invoices ? t.id === "review" : raw === t.path);
  const asset = local && policy.site?.assets.get(raw);
  const path = local && raw.startsWith(taskPrefix) ? raw.slice(taskPrefix.length) : "";
  const operation = path ? toolOperation(request.method, path) : undefined;
  // Exact raw matches exclude query selectors, arbitrary URLs and encoded paths.
  const tool = toolbox.find((t) => request.url === "/api/v1/toolbox/open/" + t.id);
  if (
    !deps.localCargo ||
    deps.identityAuthority.mode !== "session" ||
    (!catalog && !tool && !page && !asset && !operation && !ruleApi && !records)
  )
    throw new HttpError(404, "not_found", "未找到工具入口");
  if (!operation && request.method !== "GET" && !((ruleApi || records) && request.method === "POST"))
    throw new HttpError(405, "method_not_allowed", "仅支持读取");
  // A disabled directory has no per-user state. Do not renew inactive sessions.
  if (catalog && !policy) {
    response.writeHead(204);
    response.end();
    return;
  }
  if (
    tool &&
    (request.headers["sec-purpose"] ||
      request.headers.purpose ||
      request.headers["sec-fetch-site"] === "cross-site")
  )
    throw new HttpError(403, "toolbox_navigation_required", "请从工具箱打开");

  const actor = await deps.identityAuthority.resolve(request);
  if (!actor) {
    if (page || (tool && request.headers["sec-fetch-mode"] === "navigate")) {
      if (showLogin && page) {
        await showLogin();
        return;
      }
      response.writeHead(303, { Location: showLogin ? "/login" : loginHref(page ? raw : "/toolbox") });
      response.end();
      return;
    }
    throw new HttpError(401, "authentication_required", "请重新登录");
  }
  const origin = trustedOrigin(policy?.origin, deps.allowedOrigins);
  const grants = policy?.managedGrants
    ? await currentGrants(deps.pool, policy.managedGrants, actor.userId) : undefined;
  const entries: ToolEntry[] = toolbox
    .filter((t) => policy?.audience[t.group].has(actor.userId) ||
      (t.id !== "plan" && !!grants?.[t.id]) ||
      (t.id === "plan" && policy?.allPlanUsers && policy.enabled.has(t.id)))
    .map((t) => ({
      id: t.id,
      state: !policy?.enabled.has(t.id)
        ? "disabled"
        : (local ? policy.site : origin)
          ? "available"
          : "unconfigured",
      ...(local ? { site: true as const } : {}),
    }));
  if (catalog) return sendJson(response, 200, { userId: actor.userId, entries });
  if (local) {
    const allowed = entries.filter((e) => e.state === "available").map((e) => e.id);
    const site = policy.site;
    if (asset && site && allowed.length) return asset(request, response);
    const selected = page || tool || toolbox.find((t) => t.id === (ruleApi || records ? "plan" : operation?.id));
    if (!selected || !actorPattern.test(actor.userId))
      throw new HttpError(403, "toolbox_denied", "无权使用此工具");
    if (operation?.fromUploads && (!site?.intranet || !allowed.includes("upload") || !allowed.includes("review")))
      throw new HttpError(403, "toolbox_denied", "已上传发票对账需要同时具有上传和对账工具权限。");
    if (!site || !allowed.includes(selected.id)) {
      const status = entries.some((e) => e.id === selected.id) ? 503 : 403;
      if (page || tool) return siteUnavailable(response, status);
      throw new HttpError(status, "toolbox_denied", "无权使用此工具或该工具已停用");
    }
    if (tool) {
      response.writeHead(303, { Location: selected.path });
      response.end();
      return;
    }
    // A dedicated grant does not imply access to the tool or the other action.
    // This is evaluated again for every task, including already-open pages.
    const edge = {
      autoUpload: !grants && !!policy.edgeAutoUploadUsers?.has(actor.userId),
      upload: site.intranet && !site.writes && allowed.includes("upload") && (grants?.upload ?? !!policy.edgeUploadUsers?.has(actor.userId)),
      review: site.intranet && !site.writes && allowed.includes("review") && (grants?.review ?? !!policy.edgeReviewUsers?.has(actor.userId)),
    };
    if (page) {
      if (page.id !== "plan") return site.render(request, response, actor.userId, page, allowed, undefined, edge);
      let administrator = false;
      try {
        await requirePlanAdmin(deps.pool, actor);
        administrator = true;
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 403) throw error;
        if (settings) return siteUnavailable(response, 403);
      }
      return site.render(request, response, actor.userId, page, allowed, {
        rule: await readPlanRule(deps.pool),
        administrator,
        settings,
      });
    }
    if (operation?.payment && (!site.intranet || site.writes))
      throw new HttpError(403, "payment_intranet", "付款资料需要本人内网连接。");
    if (request.method === "POST") assertMutationBoundary(request, deps.allowedOrigins);
    if (
      request.headers["sec-fetch-site"] === "cross-site" ||
      ((!operation?.file || operation.payment) && request.headers["x-zhixu-current-user"] !== actor.userId)
    )
      throw new HttpError(409, "toolbox_changed", "织序账号已切换，请刷新后重试。");
    const context = {
      pool: deps.pool, actor, socket: site.socket, drafts: !!policy.allPlanUsers || !!policy.planDraftUsers?.has(actor.userId),
    };
    if (records) return sendJson(response, 200, await planRecords(context, request, records));
    if (ruleApi) {
      const rule = request.method === "GET"
        ? await readPlanRule(deps.pool)
        : await savePlanRule(deps.pool, actor, await readJsonBody(request, 1024));
      return sendJson(response, 200, rule);
    }
    if (!operation) throw new HttpError(404, "not_found", "未找到工具");
    const headers: Record<string, string> = { "X-Tool-Actor": actor.userId };
    if (operation.payment) {
      if (request.headers["content-type"] !== "application/json" || Number(request.headers["content-length"]) > 512)
        throw new HttpError(400, "payment_format", "请核对付款单号。");
      headers["X-Payment-Scope"] = grants?.revision ?? "audience";
    }
    if (operation.edgeWrite && site.intranet) {
      if (edge[operation.edgeWrite] && (path !== "batches" || edge.autoUpload)) {
        if (grants?.revision) headers["X-Tool-Grant"] = grants.revision;
        headers[operation.edgeWrite === "upload" ? "X-Tool-Upload" : "X-Tool-Review"] = "1";
      } else if (path !== "batches") {
        // Batch creation also supports check-only imports. The private
        // engine rejects auto mode when the upload grant is absent.
        throw new HttpError(403, "toolbox_write_disabled", "当前未开放这项写入，请重新核对。");
      }
    }
    let transform: ReturnType<typeof planResult> | undefined;
    if (operation.id === "plan") {
      const rule = await readPlanRule(deps.pool);
      if (request.headers["x-plan-version"] !== String(rule.version))
        throw new HttpError(409, "plan_rule_conflict", "上限规则已变化，请重新生成开票需求。");
      // The browser can pin a version, never supply the actual factors.
      headers["X-Plan-Rule"] = JSON.stringify(rule);
      transform = planResult(context, rule);
    }
    const revision = request.headers["x-tool-revision"];
    return sendTool(
      request,
      response,
      site.socket,
      "/tasks/" + path,
      {
        ...headers,
        // Only server policy can grant a write to the private service.
        ...(site.writes && operation.needsAccount ? { "X-Tool-Writes": "1" } : {}),
        ...(typeof revision === "string" && /^[a-f0-9]{64}$/.test(revision)
          ? { "X-Tool-Revision": revision }
          : {}),
      },
      !!operation.file,
      transform,
      operation.payment ? async () => {
        const latest = await deps.identityAuthority.resolve(request);
        if (latest?.userId !== actor.userId || !policy.enabled.has("review")) return false;
        const now = policy.managedGrants ? await currentGrants(deps.pool, policy.managedGrants, actor.userId) : undefined;
        return now?.revision === grants?.revision && (policy.audience.reconcile.has(actor.userId) || !!now?.review);
      } : undefined,
    );
  }
  if (!tool) throw new HttpError(404, "not_found", "未找到工具入口");

  const entry = entries.find((item) => item.id === tool.id);
  if (entry?.state !== "available" || !origin) {
    const status = entry ? 503 : 403;
    const message = entry ? "此入口暂不可用" : "当前账号没有此工具的使用权限";
    if (request.headers["sec-fetch-mode"] === "navigate") {
      response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(message + "，请返回工具箱。");
      return;
    }
    throw new HttpError(status, entry ? "toolbox_unavailable" : "toolbox_denied", message);
  }
  // Only a server-defined action can select the destination fragment.
  response.writeHead(302, { Location: origin + "/#" + tool.id });
  response.end();
}
