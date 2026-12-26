import { createServer, type IncomingMessage } from "node:http";
import { CostError, type Report } from "../../server/cost/model.ts";
import {
  checkCostSelection,
  costSearchQuery,
  resolveCostLookup,
  searchCosts,
} from "../../server/cost/search.ts";
import { requireRate } from "../../server/cost/summary.ts";
import { exportReport } from "./export.ts";
import type { Ledger } from "./ledger.ts";
import { costStyle, type Reader, type Progress } from "./connector.ts";

export type Assets = Map<string, { mime: string; data: string | Uint8Array }>;
async function body(req: IncomingMessage) {
  if (req.headers["content-type"] !== "application/json")
    throw new CostError("需要 JSON 请求");
  let data = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 4096) throw new CostError("请求过长");
  }
  const input = JSON.parse(data);
  if (!input || typeof input !== "object") throw new CostError("请求不完整");
  return input;
}

export function localServer(ledger: Ledger, reader: Reader, assets: Assets) {
  let progress: (Progress & { factory?: string }) | null = null;
  return createServer(async (req, res) => {
    const path = req.url || "";
    const host = "127.0.0.1:" + req.socket.localPort;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
    );
    const json = (code: number, value: unknown) => {
      res.writeHead(code, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(value));
    };
    const state = (report?: Report) =>
      json(200, { report, history: ledger.list(), progress });
    const origin = req.headers.origin;
    if (req.headers.host !== host || (origin && origin !== "http://" + host))
      return json(403, { error: "仅本机同源访问" });
    try {
      const asset = assets.get(path);
      if (req.method === "GET" && asset) {
        res.writeHead(200, { "Content-Type": asset.mime });
        res.end(asset.data);
        return;
      }
      if (
        req.headers["x-weaveops-cost"] !== "1" ||
        (req.method === "POST" && !origin)
      )
        return json(403, { error: "限本机工具访问" });
      if (req.method === "GET") {
        if (path === "/progress") return json(200, { progress });
        if (path === "/history") return state();
        if (path === "/search" || path.startsWith("/search?")) {
          const q = costSearchQuery(new URL(path, "http://" + host).searchParams);
          if (q === undefined) return json(400, { error: "仅支持输入业务款号或工厂款号" });
          return json(200, { matches: q ? searchCosts(q, [], ledger.directory()) : [] });
        }
        const match = /^\/(report|export)\/([a-f0-9-]{36})$/.exec(path);
        if (match) {
          const report = ledger.get(match[2]);
          if (match[1] === "report") return state(report);
          const data = await exportReport(report);
          res.writeHead(200, {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          });
          res.end(data);
          return;
        }
      }
      if (req.method === "POST") {
        const input = await body(req);
        if (progress)
          return json(409, { error: "正在同步，请等待本次查询结束" });
        if (path === "/rate" && typeof input.id === "string")
          return state(ledger.changeRate(input.id, input.exchangeRate));
        if (path === "/sync") {
          if (input.exchangeRate !== undefined && input.exchangeRate !== "")
            requireRate(input.exchangeRate);
          const style = costStyle(input.style);
          const factory = input.factory === undefined ? undefined : costStyle(input.factory);
          const target = resolveCostLookup(style, ledger.directory());
          progress = { done: 0, total: 0, factory };
          try {
            const e = await reader(target.lookup, (p) => {
              progress = { ...p, factory };
            });
            if (factory || target.business) checkCostSelection(e, style, factory);
            const report = ledger.sync(e, style, input.exchangeRate);
            progress = null;
            return state(report);
          } finally {
            progress = null;
          }
        }
        if (
          path === "/decision" &&
          typeof input.reason === "string" &&
          typeof input.id === "string"
        )
          return state(
            ledger.decide(
              input.id,
              input.contractId,
              input.confirmed,
              input.reason,
            ),
          );
      }
      json(404, { error: "找不到本机资源" });
    } catch (error) {
      if (error instanceof CostError) json(422, { error: error.message });
      else json(500, { error: "本机处理失败，请检查来源或本机记录" });
    }
  });
}
