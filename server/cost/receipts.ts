import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Ledger } from "../../tools/cost/ledger.js";
import { HttpError } from "../http/errors.js";
import type { Report } from "./model.js";

export const jobLifetime = 300_000;
export const drainWindow = 330_000;
export const requestKey = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

export type Receipt = {
  id: string;
  action: "sync" | "rate" | "cancel";
  fingerprint: string;
  owner: string;
  status: "running" | "saved" | "failed";
  started: number;
  ended: number | null;
  reason: string | null;
  reportId: string | null;
  checksum: string | null;
  focus: string | null;
};

export function traceCost(id: string, phase: string, started: number, outcome: string) {
  console.info(JSON.stringify({ event: "cost_task", id, phase, outcome,
    elapsed: Date.now() - started, revision: process.env.WEAVEOPS_REVISION?.match(/^[a-f0-9]{8}(?=[a-f0-9]{32}$)/)?.[0] }));
}

// Only the hosted app opens the extension. Old readers continue to use history.
export class HostedLedger extends Ledger {
  private available() {
    return !!this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='cost_tasks'").get();
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  find(id: string) {
    if (!this.available()) return;
    return this.db.prepare("SELECT * FROM cost_tasks WHERE id=?").get(id) as Receipt | undefined;
  }

  running() {
    if (!this.available()) return;
    return this.db.prepare("SELECT * FROM cost_tasks WHERE status='running'").get() as Receipt | undefined;
  }

  recent() {
    if (!this.available()) return [];
    return this.db.prepare(`SELECT id,action,status,started,reportId FROM cost_tasks
      WHERE action!='cancel' AND (status!='failed' OR ended>=?)
      ORDER BY started DESC, rowid DESC LIMIT 15`).all(Date.now() - 30 * 86400_000);
  }

  // An absent POST can arrive after an explicit check. A tombstone in the
  // same key space wins that race without ever submitting another read.
  register(id: string, action: Receipt["action"], fingerprint: string, focus?: string) {
    return this.transaction(() => {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS cost_tasks (
          id TEXT PRIMARY KEY, action TEXT NOT NULL, fingerprint TEXT NOT NULL,
          owner TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER,
          status TEXT NOT NULL CHECK(status IN ('running','saved','failed')),
          reportId TEXT, checksum TEXT, reason TEXT, focus TEXT,
          CHECK ((status='saved')=(reportId IS NOT NULL AND checksum IS NOT NULL))
        ) STRICT;
        CREATE UNIQUE INDEX IF NOT EXISTS cost_one_active ON cost_tasks(status) WHERE status='running';
        CREATE INDEX IF NOT EXISTS cost_task_order ON cost_tasks(started DESC);
      `);
      const now = Date.now();
      this.db.prepare(`UPDATE cost_tasks SET reason=NULL, focus=NULL WHERE status='failed'
        AND ended < ? AND (reason IS NOT NULL OR focus IS NOT NULL)`).run(now - 30 * 86400_000);
      const prior = this.find(id);
      if (prior) return { task: prior, created: false };
      if (action !== "cancel" && this.running())
        throw new HttpError(409, "costing_busy", "上次核算尚未结束，请先核对进度");
      const cancel = action === "cancel";
      this.db.prepare(`INSERT INTO cost_tasks
        (id,action,fingerprint,owner,started,status,ended,reason,focus)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(id, action, fingerprint, randomUUID(), now,
          cancel ? "failed" : "running", cancel ? now : null,
          cancel ? "请求未受理，未保存新记录" : null, focus ? digest(focus) : null);
      return { task: this.find(id)!, created: true };
    });
  }

  // Report and receipt must commit on this very same SQLite connection.
  publish(task: Receipt, owns: () => boolean, write: () => Report) {
    return this.transaction(() => {
      const assertCurrent = () => {
        if (!owns() || Date.now() >= task.started + jobLifetime)
          throw new Error("cost_execution_lost");
      };
      assertCurrent();
      const current = this.find(task.id);
      if (current?.owner !== task.owner || current.status !== "running")
        throw new Error("cost_obsolete");
      const report = write();
      const checksum = digest(report);
      assertCurrent();
      const result = this.db.prepare(`UPDATE cost_tasks SET status='saved',reportId=?,checksum=?,ended=?
        WHERE id=? AND owner=? AND status='running'`).run(report.id, checksum, Date.now(), task.id, task.owner);
      if (result.changes !== 1) throw new Error("cost_obsolete");
      assertCurrent();
      return report;
    });
  }

  fail(task: Receipt, reason: string) {
    return this.db.prepare(`UPDATE cost_tasks SET status='failed',reason=?,ended=?,focus=NULL
      WHERE id=? AND owner=? AND status='running'`).run(reason, Date.now(), task.id, task.owner).changes === 1;
  }

  verified(task: Receipt) {
    try {
      if (task.status === "saved" && task.reportId) {
        const report = this.get(task.reportId);
        if (report.id === task.reportId && report.version === 2 && digest(report) === task.checksum)
          return report;
      }
    } catch { /* Preserve the successful mapping even if history is unreadable. */ }
    throw new HttpError(503, "costing_report_unavailable", "已保存，暂时无法核对本次核算记录");
  }
}

export function inspect<T>(file: string, read: (ledger?: HostedLedger) => T): T {
  if (!existsSync(file)) return read();
  const ledger = new HostedLedger(file, true);
  try { return read(ledger); } finally { ledger.close(); }
}

// Caller holds the global execution lock. Never expose another user's
// unresolved task ID or business data to a requester.
export function pendingTasks(folder: string) {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    if (!/^[a-f0-9]{64}\.sqlite$/.test(entry.name)) return [];
    if (!entry.isFile()) throw new Error("invalid_cost_ledger");
    const file = join(folder, entry.name);
    const task = inspect(file, ledger => ledger?.running());
    return task ? [{ file, task }] : [];
  });
}
