import { createHash, randomUUID } from "node:crypto";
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
import {
  checkCostSelection,
  costSearchQuery,
  resolveCostLookup,
  searchCosts,
  type CostDirectory,
} from "./search.js";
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
  background = false,
  directory?: CostDirectory,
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
  type Job = { user: string; progress: Progress & { jobId?: string; query?: string; factory?: string } };
  let job: Job | undefined;
  // Keep only short-lived completion receipts. The evidence remains private
  // to the user's ledger, and a later sync cannot replace an earlier result.
  const receipts = new Map<string, { user: string; reportId?: string; error?: string }>();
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
    const search = request.method === "GET" && path === "/search";
    if (url.search && !search)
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
    const poll = request.method === "GET" && /^\/progress\/([a-f0-9-]{36})$/.exec(path);
    if (poll) {
      const id = poll[1];
      if (progress()?.jobId === id)
        return sendJson(response, 200, { progress: progress() });
      const receipt = receipts.get(id);
      if (!receipt || receipt.user !== user)
        throw new HttpError(404, "costing_expired", "同步状态已失效，请查看核算历史");
      if (receipt.error) throw new HttpError(422, "costing_failed", receipt.error);
      return sendJson(response, 200, { progress: null, reportId: receipt.reportId });
    }
    const name = createHash("sha256").update(user).digest("hex");
    const file = join(folder, name + ".sqlite");
    if (search) {
      const q = costSearchQuery(url.searchParams);
      if (q === undefined)
        throw new HttpError(400, "invalid_costing_query", "仅支持输入业务款号或工厂款号");
      if (!q) return sendJson(response, 200, { matches: [] });
      const rows = directory ? await directory() : [];
      const matches = searchCosts(q, rows, Ledger.directory(file));
      await authorize();
      return sendJson(response, 200, { matches });
    }
    const ledger = new Ledger(file);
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
          Object.keys(input).some((k) =>
            k !== key && k !== "exchangeRate" && !(path === "/sync" && k === "factory")) ||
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
        const factory = input.factory === undefined ? undefined : costStyle(input.factory);
        if (input.exchangeRate !== undefined && input.exchangeRate !== "")
          requireRate(input.exchangeRate);
        const current: Job = { user, progress: { done: 0, total: 0 } };
        if (factory) current.progress.factory = factory;
        job = current;
        const collect = async () => {
          const published = directory
            ? resolveCostLookup(style, await directory())
            : undefined;
          const target = published?.business
            ? published
            : resolveCostLookup(style, Ledger.directory(file));
          const evidence = await read(target.lookup, (p) => {
            current.progress.done = p.done;
            current.progress.total = p.total;
          });
          if (evidence.schema !== 2)
            throw new CostError("只读连接未提供双口径数据");
          if (factory || target.business) checkCostSelection(evidence, style, factory);
          // Revalidate the original cookie, not a later poller's session.
          if (job !== current || (await authorize()) !== user)
            throw new CostError("登录已变更，未保存新记录");
          return evidence;
        };
        if (background) {
          const id = randomUUID();
          current.progress.jobId = id;
          current.progress.query = factory ?? style;
          // A full read can exceed the public proxy's request lifetime.
          // Race only collection, so a late source reply cannot write.
          const run = async () => {
            let timer: NodeJS.Timeout | undefined;
            try {
              const timeout = new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new CostError("同步超时，请重试")), 300_000);
              });
              const evidence = await Promise.race([collect(), timeout]);
              const store = new Ledger(file);
              try {
                const report = store.sync(evidence, style, input.exchangeRate);
                receipts.set(id, { user, reportId: report.id });
              } finally {
                store.close();
              }
            } catch (error) {
              const reason = error instanceof CostError ? error.message :
                error instanceof HttpError && [401, 403].includes(error.status)
                  ? "登录或权限已变更，未保存新记录"
                  : "同步失败，请检查只读连接或稍后重试";
              receipts.set(id, { user, error: reason });
            } finally {
              clearTimeout(timer);
              setTimeout(() => receipts.delete(id), 600_000).unref();
              job = undefined;
            }
          };
          void run();
          return sendJson(response, 202, { progress: current.progress });
        }
        try {
          const evidence = await collect();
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
