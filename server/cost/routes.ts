import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { HostedCosting } from "./hosted.js";
import { digest, HostedLedger, inspect, requestKey, traceCost } from "./receipts.js";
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
  pool?: Pool,
): CostingRoute & { drain(): Promise<void> } {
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
  const hosted = background ? new HostedCosting(folder, read, directory, pool) : undefined;
  const route: CostingRoute = async (request, response, { identityAuthority, allowedOrigins }) => {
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
      request.method === "POST" && (path === "/sync" || path === "/rate" || (!!hosted && path === "/resolve"));
    if (write) assertMutationBoundary(request, allowedOrigins);
    const input = write ? await readJsonBody(request, 4096) : {};
    const user = await authorize();
    const name = createHash("sha256").update(user).digest("hex");
    const file = join(folder, name + ".sqlite");
    const progress = () => hosted
      ? inspect(file, ledger => hosted.progress(file, ledger?.running()))
      : job?.user === user ? job.progress : null;
    if (request.method === "GET" && path === "/progress")
      return sendJson(response, 200, { progress: progress() });
    const poll = request.method === "GET" && /^\/progress\/([a-f0-9-]{36})$/.exec(path);
    if (poll) {
      if (hosted && requestKey.test(poll[1]) && hosted.receipt(file, poll[1], response)) return;
      throw new HttpError(404, "costing_unknown", "尚未查到本次回执，请核对是否受理");
    }
    if (hosted && write) {
      try {
        return await hosted.submit(file, path === "/sync" ? "sync" : path === "/rate" ? "rate" : "resolve",
          input, authorize, response);
      } catch (error) {
        if (error instanceof CostError) throw new HttpError(422, "invalid_costing", error.message);
        throw error;
      }
    }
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
    if (hosted && request.method === "GET" && path === "/history")
      return inspect(file, ledger => sendJson(response, 200, {
        history: ledger?.list() ?? [], progress: hosted.progress(file, ledger?.running()),
        receipts: ledger?.recent() ?? [], scope: name,
      }));
    const ledger = hosted ? new HostedLedger(file, true) : new Ledger(file);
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
          const id = request.headers["x-costing-request"];
          if (hosted && id !== undefined && ledger instanceof HostedLedger) {
            const receipt = typeof id === "string" && requestKey.test(id) ? ledger.find(id) : undefined;
            if (!receipt || receipt.reportId !== match[2] || match[1] !== "report")
              throw new HttpError(404, "costing_unknown", "未找到本次核算结果");
            const report = ledger.verified(receipt);
            const factory = receipt.focus ?
              report.contracts.find(c => digest(costStyle(c.factory)) === receipt.focus)?.factory : undefined;
            traceCost(receipt.id, "retrieve", receipt.started, "verified");
            return sendJson(response, 200, {
              jobId: receipt.id, report, factory, history: ledger.list(), progress: progress(),
            });
          }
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
  return Object.assign(route, { drain: async () => hosted?.drain() });
}
