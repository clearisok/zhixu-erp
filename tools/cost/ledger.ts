import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  calculate,
  CostError,
  short,
  summarize,
  type HistoryItem,
  type Report,
  type Evidence,
} from "../../server/cost/model.ts";

function match(s: string) {
  return s.normalize("NFKC").trim().toUpperCase();
}

export class Ledger {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS history (seq INTEGER PRIMARY KEY,id TEXT NOT NULL UNIQUE,style TEXT NOT NULL,body TEXT NOT NULL) STRICT",
    );
  }
  close() {
    this.db.close();
  }
  list() {
    return this.db
      .prepare(
        "SELECT id, json_extract(body,'$.at') AS at, json_extract(body,'$.syncedAt') AS syncedAt, json_extract(body,'$.style') AS style, json_extract(body,'$.event') AS event FROM history ORDER BY seq DESC",
      )
      .all() as HistoryItem[];
  }
  get(id: string): Report {
    const row = this.db.prepare("SELECT body FROM history WHERE id=?").get(id);
    if (!row) throw new CostError("没有找到核算记录");
    const report = JSON.parse(String(row.body)) as Report;
    if (report.version !== 1) throw new CostError("本机记录版本不匹配");
    return report;
  }
  private latest(style: string) {
    const row = this.db
      .prepare("SELECT id FROM history WHERE style=? ORDER BY seq DESC LIMIT 1")
      .get(match(style));
    return row ? this.get(String(row.id)) : null;
  }
  private append(report: Report) {
    summarize(report.contracts);
    this.db
      .prepare("INSERT INTO history (id,style,body) VALUES (?,?,?)")
      .run(report.id, match(report.style), JSON.stringify(report));
    return report;
  }
  sync(e: Evidence, query: string) {
    const style = e.contracts[0]?.order.GoodsDesc;
    if (
      !style ||
      !(
        match(style) === query ||
        e.contracts.some(({ order }) => {
          const name = match(order.InsideOrderNo);
          return name === query || name.split("(")[0].trim() === query;
        })
      )
    )
      throw new CostError("查到的款号与请求不符");
    const contracts = calculate(e, this.latest(style)?.contracts);
    const at = new Date().toISOString();
    return this.append({
      version: 1,
      id: randomUUID(),
      style,
      contracts,
      at,
      syncedAt: at,
      event: "同步核算",
    });
  }
  decide(id: string, contractId: string, confirmed: boolean, note: string) {
    const previous = this.get(id);
    if (this.latest(previous.style)?.id !== id)
      throw new CostError("此记录已有更新，请查看最新核算");
    const contract = previous.contracts.find((c) => c.id === contractId);
    if (
      !contract ||
      !short(contract) ||
      typeof confirmed !== "boolean" ||
      !!contract.decision?.confirmed === confirmed
    )
      throw new CostError("仅支持对未出完合同确认或撤回短装完结");
    const reason = note.trim();
    if (!reason || reason.length > 200)
      throw new CostError("请填写 1 至 200 字的依据");
    const at = new Date().toISOString();
    contract.decision = { reason, at, confirmed };
    return this.append({
      ...previous,
      id: randomUUID(),
      at,
      event:
        (confirmed ? "确认短装完结" : "撤回短装完结") + " · " + contract.number,
    });
  }
}
