import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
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

import { compareCosts, requireRate } from "../../server/cost/summary.ts";

function match(s: string) {
  return s.normalize("NFKC").trim().toUpperCase();
}

function directoryRows(db: DatabaseSync) {
  return db.prepare(`
    SELECT json_extract(h.body, '$.style') AS style,
           json_extract(c.value, '$.factory') AS factory,
           json_extract(c.value, '$.ordered') AS quantity
    FROM history h, json_each(h.body, '$.contracts') c
    WHERE h.seq IN (SELECT max(seq) FROM history GROUP BY style)
  `).all() as { style: string; factory: string; quantity: number }[];
}

export class Ledger {
  protected readonly db: DatabaseSync;
  // A suggestion request must not initialise a history file or count prior
  // syncs and FX adjustments twice. Only project the latest row per style.
  static directory(path: string) {
    if (!existsSync(path)) return [];
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      return directoryRows(db);
    } finally {
      db.close();
    }
  }
  constructor(path: string, readOnly = false) {
    this.db = new DatabaseSync(path, { readOnly });
    if (readOnly) return;
    try {
      this.db.exec(
        "CREATE TABLE IF NOT EXISTS history (seq INTEGER PRIMARY KEY,id TEXT NOT NULL UNIQUE,style TEXT NOT NULL,body TEXT NOT NULL) STRICT",
      );
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  close() {
    this.db.close();
  }
  directory() {
    return directoryRows(this.db);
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
    if (report.version !== 1 && report.version !== 2)
      throw new CostError("本机记录版本不匹配");
    return report;
  }
  private latest(style: string) {
    const row = this.db
      .prepare("SELECT id FROM history WHERE style=? ORDER BY seq DESC LIMIT 1")
      .get(match(style));
    return row ? this.get(String(row.id)) : null;
  }
  private append(report: Report) {
    if (report.version === 2)
      compareCosts(report.contracts, report.exchangeRate || "");
    else summarize(report.contracts);
    this.db
      .prepare("INSERT INTO history (id,style,body) VALUES (?,?,?)")
      .run(report.id, match(report.style), JSON.stringify(report));
    return report;
  }
  sync(e: Evidence, query: string, rate?: unknown) {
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
    const prior = this.latest(style);
    const contracts = calculate(e, prior?.contracts);
    const fx = rate === undefined ? prior?.exchangeRate || "" : rate;
    const at = new Date().toISOString();
    return this.append({
      version: e.schema,
      ...(e.schema === 2
        ? { exchangeRate: fx === "" ? "" : requireRate(fx) }
        : {}),
      id: randomUUID(),
      style,
      contracts,
      at,
      syncedAt: at,
      event: e.schema === 2 ? "双口径核算" : "同步核算",
    });
  }
  changeRate(id: string, value: unknown) {
    const exchangeRate = requireRate(value);
    const previous = this.get(id);
    if (previous.version !== 2 || this.latest(previous.style)?.id !== id)
      throw new CostError("请在最新双口径记录上修改汇率");
    if (Number(previous.exchangeRate) === Number(exchangeRate)) return previous;
    return this.append({
      ...previous,
      exchangeRate,
      id: randomUUID(),
      at: new Date().toISOString(),
      event: "调整汇率 · " + exchangeRate + " 元/美元",
    });
  }
  decide(id: string, contractId: string, confirmed: boolean, note: string) {
    const previous = this.get(id);
    if (this.latest(previous.style)?.id !== id)
      throw new CostError("此记录已有更新，请查看最新核算");
    if (previous.version !== 1)
      throw new CostError("双口径按成衣销售合同状态出清");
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
