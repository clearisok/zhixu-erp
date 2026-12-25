import { createHash } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isAbsolute, join } from "node:path";
import { costingPermissions } from "../../features/cost-tool/access.js";
import {
  costStyle,
  localReader,
  type Progress,
  type Reader,
} from "../../tools/cost/connector.js";
import { Ledger } from "../../tools/cost/ledger.js";
import type { IdentityAuthority } from "../auth/identity-authority.js";
import { HttpError } from "../http/errors.js";
import { assertMutationBoundary, readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { CostError, type Report } from "./model.js";
import { requireRate } from "./summary.js";

export type CostingRoute = (
  request: IncomingMessage,
  response: ServerResponse,
  dependencies: {
    identityAuthority: IdentityAuthority;
    allowedOrigins: readonly string[];
  },
) => Promise<void>;

// One private home per installation. Never open the standalone application's
// ledger, even for the same person, or accept a path from a browser.
export function createCosting(
  home: string,
  read: Reader = localReader(home),
): CostingRoute {
  if (!isAbsolute(home)) throw new Error("invalid_costing_home");
  const folder = join(home, "zhixu");
  mkdirSync(folder, { mode: 0o700, recursive: true });
  for (const dir of [home, folder]) {
    const info = lstatSync(dir);
    if (
      !info.isDirectory() ||
      (info.mode & 0o077) !== 0 ||
      info.uid !== process.getuid?.()
    )
      throw new Error("invalid_costing_home");
  }

  // The source account handles one read at a time. Its progress is private.
  let job: { user: string; progress: Progress } | undefined;
  return async (request, response, { identityAuthority, allowedOrigins }) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const authorize = async () => {
      const actor =
        identityAuthority.mode === "session" &&
        (await identityAuthority.resolve(request));
      if (!actor)
        throw new HttpError(401, "authentication_required", "请重新登录织序");
      if (
        actor.userId !== request.headers["x-costing-user"] ||
        !costingPermissions.every((p) => actor.permissions.includes(p))
      )
        throw new HttpError(
          403,
          "costing_denied",
          "账号或成本核算权限已变更，请刷新页面",
        );
      return actor.userId;
    };
    const url = new URL(request.url ?? "", "http://localhost");
    const path = url.pathname.slice("/api/v1/costing".length);
    if (url.search)
      throw new HttpError(
        400,
        "invalid_costing_query",
        "请勿在地址中指定查询条件",
      );
    const write =
      request.method === "POST" && (path === "/sync" || path === "/rate");
    if (write) assertMutationBoundary(request, allowedOrigins);
    const input = write ? await readJsonBody(request, 4096) : {};
    const user = await authorize();
    const progress = () => (job?.user === user ? job.progress : null);
    if (request.method === "GET" && path === "/progress")
      return sendJson(response, 200, { progress: progress() });
    const name = createHash("sha256").update(user).digest("hex");
    const ledger = new Ledger(join(folder, name + ".sqlite"));
    const state = (report?: Report) =>
      sendJson(response, 200, {
        report,
        history: ledger.list(),
        progress: progress(),
      });
    try {
      if (request.method === "GET") {
        if (path === "/history") return state();
        const match = /^\/(report|export)\/([a-f0-9-]{36})$/.exec(path);
        if (match) {
          const report = ledger.get(match[2]);
          if (match[1] === "report") return state(report);
          const { exportReport } = await import("../../tools/cost/export.js");
          const data = await exportReport(report);
          await authorize();
          response.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          );
          response.end(data);
          return;
        }
      }
      if (write) {
        const key = path === "/sync" ? "style" : "id";
        if (
          Object.keys(input).some((k) => k !== key && k !== "exchangeRate") ||
          typeof input[key] !== "string"
        )
          throw new CostError("核算请求不完整");
        if (job?.user === user || (job && path === "/sync"))
          throw new HttpError(409, "costing_busy", "正在同步，请稍后重试");
        if (path === "/rate")
          return state(
            ledger.changeRate(input.id as string, input.exchangeRate),
          );
        const style = costStyle(input.style);
        if (input.exchangeRate !== undefined && input.exchangeRate !== "")
          requireRate(input.exchangeRate);
        const current = { user, progress: { done: 0, total: 0 } };
        job = current;
        try {
          const evidence = await read(style, (p) => {
            current.progress = p;
          });
          if (evidence.schema !== 2)
            throw new CostError("本机连接程序未提供双口径数据");
          await authorize();
          if (response.destroyed) return;
          job = undefined;
          return state(ledger.sync(evidence, style, input.exchangeRate));
        } finally {
          job = undefined;
        }
      }
      throw new HttpError(404, "not_found", "找不到核算接口");
    } catch (error) {
      if (error instanceof CostError)
        throw new HttpError(422, "invalid_costing", error.message);
      throw error;
    } finally {
      ledger.close();
    }
  };
}
