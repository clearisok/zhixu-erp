import { spawn } from "node:child_process";
import { join } from "node:path";
import { CostError, type Evidence } from "../../server/cost/model.ts";

export function costStyle(value: unknown) {
  const style =
    typeof value === "string"
      ? value.normalize("NFKC").trim().toUpperCase()
      : "";
  if (!/^[\p{L}\p{N} ./()+_&-]{1,100}$/u.test(style))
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
  }),
);
function failure(error?: string, stage?: string) {
  const source =
    typeof stage === "string" && /^\d{7}$/.test(stage)
      ? "（报表 " + stage + "）"
      : "";
  return new CostError(
    (explanations.get(error || "") || "无法完成只读查询，请检查本机连接程序") +
      source,
  );
}
// No shell, no logging of stdout, stderr, identifiers or query arguments.
export function localReader(home: string): Reader {
  return (style, progress) =>
    new Promise((resolve, reject) => {
      const child = spawn(join(home, "reader"), [], {
        stdio: ["pipe", "pipe", "ignore"],
        timeout: 230000,
      });
      let tail = "",
        size = 0,
        result: Evidence | undefined,
        fault: CostError | undefined;
      child.on("error", () => reject(failure()));
      child.stdin.on("error", () => reject(failure()));
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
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
          child.kill();
        }
      });
      child.on("close", (code) => {
        if (fault || code !== 0 || tail || !result) reject(fault || failure());
        else if (result.schema !== 2)
          reject(new CostError("本机连接程序未更新双口径采集，未保存新记录"));
        else resolve(result);
      });
      child.stdin.end(JSON.stringify({ style }) + "\n");
    });
}
