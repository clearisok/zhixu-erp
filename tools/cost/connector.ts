import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { CostError, type Evidence } from "../../server/cost/model.ts";

export function costStyle(value: unknown) {
  const style =
    typeof value === "string"
      ? value.normalize("NFKC").trim().toUpperCase()
      : "";
  if (!/^[\p{L}\p{N} ./\\()+_&-]{1,100}$/u.test(style))
    throw new CostError("请输入完整业务款号或工厂款号");
  return style;
}

export type Progress = { done: number; total: number };
export type Reader = (
  style: string,
  progress: (p: Progress) => void,
) => Promise<Evidence>;
const explanations = new Map(
  Object.entries({
    missing: "未找到精确匹配的业务款号或工厂款号",
    ambiguous: "款号对应多个业务款，请输入完整业务款号",
    changed: "两次查询结果发生变化，请重新同步",
    network: "只读连接超时或中断，请稍后重试",
    limit: "超过本次安全查询上限，请核对查询范围",
    incomplete: "来源报表不完整",
    identity: "来源合同或明细归属不一致",
    schema: "来源报表格式变化",
    auth: "只读账号无法登录或会话已过期",
    busy: "艾诺科正在同步或即将开始同步，请稍后再试",
    paused: "艾诺科同步已暂停或尚未就绪，请检查来源状态",
    source: "成本只读采集未完成，请检查来源服务",
  }),
);
function failure(error?: string, stage?: string) {
  const source =
    typeof stage === "string" && /^\d{7}$/.test(stage)
      ? "（报表 " + stage + "）"
      : "";
  return new CostError(
    (explanations.get(error || "") || "无法完成只读查询，请检查连接服务") +
      source,
  );
}
// Both transports carry one bounded sequence of progress lines and exactly
// one terminal response. Never forward raw diagnostics or an incomplete result.
function receive(
  stream: Readable,
  progress: (p: Progress) => void,
  stop: () => void,
  resolve: (value: Evidence) => void,
  reject: (error: CostError) => void,
) {
  let tail = "",
    size = 0,
    result: Evidence | undefined,
    fault: CostError | undefined;
  stream.on("error", () => reject(failure()));
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    try {
      size += chunk.length;
      if (size > 12000000) throw failure("limit");
      const lines = (tail + chunk).split("\n");
      tail = lines.pop() || "";
      for (const line of lines) {
        const msg = JSON.parse(line);
        if (fault || result) throw failure();
        if (msg.error) fault = failure(msg.error, msg.stage);
        else if (msg.result) result = msg.result;
        else if (
          Number.isInteger(msg.done) &&
          Number.isInteger(msg.total) &&
          msg.done >= 0 &&
          msg.done <= msg.total &&
          msg.total <= 80
        )
          progress({ done: msg.done, total: msg.total });
        else throw failure();
      }
    } catch {
      fault = failure();
      stop();
    }
  });
  return (finished: boolean) => {
    if (fault || !finished || tail || !result) reject(fault || failure());
    else if (result.schema !== 2)
      reject(new CostError("只读服务未更新双口径采集，未保存新记录"));
    else resolve(result);
  };
}

export function localReader(home: string): Reader {
  return (style, progress) =>
    new Promise((resolve, reject) => {
      const child = spawn(join(home, "reader"), [], {
        stdio: ["pipe", "pipe", "ignore"],
        timeout: 230000,
      });
      child.on("error", () => reject(failure()));
      child.stdin.on("error", () => reject(failure()));
      const finish = receive(
        child.stdout,
        progress,
        () => child.kill(),
        resolve,
        reject,
      );
      child.on("close", (code) => finish(code === 0));
      child.stdin.end(JSON.stringify({ style }) + "\n");
    });
}

// The app has a read-only channel mount and no source credentials.
export function nextCostReader(path = "/cost-channel/reader.sock"): Reader {
  return (style, progress) =>
    new Promise((resolve, reject) => {
      const query = costStyle(style);
      const socket = createConnection(path);
      const finish = receive(
        socket,
        progress,
        () => socket.destroy(),
        resolve,
        reject,
      );
      // This is an absolute deadline, including connection establishment.
      const deadline = setTimeout(() => {
        reject(failure("network"));
        socket.destroy();
      }, 235000);
      socket.on("close", (error) => {
        clearTimeout(deadline);
        finish(!error && socket.readableEnded);
      });
      socket.end(JSON.stringify({ style: query }) + "\n");
    });
}
