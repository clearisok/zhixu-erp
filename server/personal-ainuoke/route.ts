import { request, type IncomingMessage, type ServerResponse } from "node:http";
import type { IdentityAuthority } from "../auth/identity-authority.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import {
  accountPath,
  actorPattern,
  parseChange,
  type AccountResponse,
  type PersonalPort,
} from "./contract.js";

export function accountPort(socketPath: string, edgeOnly = false): PersonalPort {
  return (actor, command) =>
    new Promise((resolve) => {
      const unavailable = () => resolve({ error: "unavailable" });
      const req = request(
        {
          socketPath,
          path: "/command",
          method: "POST",
          agent: false,
          headers: { "Content-Type": "application/json", Connection: "close" },
        },
        (res) => {
          let bytes = "";
          res.setEncoding("utf8");
          res.on("data", (part) => {
            bytes += part;
            if (bytes.length > 2048) {
              res.destroy();
              unavailable();
            }
          });
          res.on("error", unavailable);
          res.on("end", () => {
            try {
              if (res.statusCode !== 200) return unavailable();
              const data = JSON.parse(bytes);
              if (data.error) {
                if (["conflict", "busy", "limit"].includes(data.error))
                  return resolve({ error: data.error });
                return unavailable();
              }
              // Explicit projection. Never forward an upstream response or internal object.
              if (
                !/^[a-f0-9]{64}$/.test(data.revision) ||
                !["enabled", "blocked", "empty", "paused"].includes(
                  data.state,
                ) ||
                typeof data.connected !== "boolean" ||
                ![
                  null,
                  "rejected",
                  "unavailable",
                  "seats",
                  "interrupted",
                ].includes(data.problem) ||
                !(data.account === null || /^.?••••.?$/u.test(data.account)) ||
                !(
                  data.lastLoginAt === null ||
                  new Date(data.lastLoginAt).toISOString() === data.lastLoginAt
                )
              )
                return unavailable();
              resolve({
                revision: data.revision,
                state: data.state,
                account: data.account,
                connected: data.connected,
                lastLoginAt: data.lastLoginAt,
                problem: data.problem,
              });
            } catch {
              unavailable();
            }
          });
        },
      );
      req.on("error", unavailable);
      req.setTimeout(18000, () => {
        req.destroy();
        unavailable();
      });
      // A stale or non-edge daemon must refuse a recovery instead of
      // interpreting it as a local login. No browser accepts this envelope.
      const restricted = edgeOnly && (command.action === "auto" || command.action === "connect");
      req.end(JSON.stringify({ actor, command: restricted ? { ...command, edgeOnly: true } : command }));
    });
}

const errors = {
  unavailable: [503, "个人连接服务暂时不可用，请稍后刷新状态。"],
  busy: [409, "正在处理连接请求，请稍后刷新。"],
  conflict: [409, "账号状态已变化，请刷新后重新操作。"],
  limit: [429, "登录尝试过于频繁，请稍后再试。"],
} as const;

export async function routePersonalAccount(
  request: IncomingMessage,
  response: ServerResponse,
  deps: {
    identityAuthority: IdentityAuthority;
    allowedOrigins: readonly string[];
    localEdition?: { personalAccount?: PersonalPort };
  },
) {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname !== accountPath) return false;
  const run = deps.localEdition?.personalAccount;
  if (!run || deps.identityAuthority.mode !== "session")
    throw new HttpError(404, "not_found", "此环境未启用个人连接");
  if (url.search || !["GET", "POST"].includes(request.method ?? ""))
    throw new HttpError(400, "invalid_request", "不支持的请求");
  const actor = await deps.identityAuthority.resolve(request);
  if (!actor || !actorPattern.test(actor.userId))
    throw new HttpError(401, "authentication_required", "请重新登录织序");
  // This header is only a stale-tab precondition. The session is the sole identity authority.
  if (request.headers["x-zhixu-current-user"] !== actor.userId)
    throw new HttpError(
      409,
      "account_changed",
      "织序登录账号已更换，请刷新页面。",
    );
  let result: AccountResponse;
  if (request.method === "POST") {
    assertMutationBoundary(request, deps.allowedOrigins);
    const command = parseChange(await readJsonBody(request, 3072));
    if (!command)
      throw new HttpError(
        400,
        "invalid_account_request",
        "请核对账号、密码和操作确认。",
      );
    result = await run(actor.userId, command);
  } else result = await run(actor.userId, { action: "view" });
  if ("error" in result) {
    const [status, message] = errors[result.error];
    throw new HttpError(status, "account_" + result.error, message);
  }
  sendJson(response, 200, result);
  return true;
}
