import type { Pool } from "pg";
import { setTimeout as delay } from "node:timers/promises";
import { HttpError } from "../http/errors.js";
import { drainWindow, HostedLedger, pendingTasks, traceCost } from "./receipts.js";

export const busy = () => new HttpError(409, "costing_busy", "正在同步或核对上次结果，请稍后再试");
const maintenance = () => new HttpError(503, "costing_maintenance", "网页正在维护，本次核算未受理");

// Two session-scoped keys, scoped to this database. A rollout holds admission
// exclusively; a writer transfers from shared admission to exclusive execution.
// Destroy the dedicated connection rather than return a locked session to pg.
const namespace = 0x574f434f;
async function connect(pool: Pool) {
  const client = await pool.connect();
  let live = true;
  const lost = () => { live = false; };
  client.on("error", lost);
  client.on("end", lost);
  const query = async (text: string) => {
    if (!live) throw new Error("cost_lock_lost");
    let timeout: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        client.query<{ ok: boolean }>(text, [namespace]),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("cost_lock_timeout")), 4000);
        }),
      ]);
      return live && result.rows[0]?.ok;
    } finally {
      clearTimeout(timeout);
    }
  };
  return {
    active: () => live,
    enter: () => query("SELECT pg_try_advisory_lock_shared($1, 1) AS ok"),
    leave: () => query("SELECT pg_advisory_unlock_shared($1, 1) AS ok"),
    pause: () => query("SELECT pg_try_advisory_lock($1, 1) AS ok"),
    execute: () => query("SELECT pg_try_advisory_lock($1, 2) AS ok"),
    verify: async (count = 1) => {
      if (!await query(`SELECT count(*)=${count} AS ok FROM pg_locks
          WHERE locktype='advisory' AND pid=pg_backend_pid() AND granted
          AND classid=$1::oid AND objsubid=2 AND mode='ExclusiveLock'
          AND objid BETWEEN ${count === 1 ? 2 : 1} AND 2`))
        throw new Error("cost_lock_lost");
    },
    close: () => {
      live = false;
      client.release(true);
    },
  };
}

export async function execution(pool?: Pool) {
  // Only the isolated local trial and synthetic tests have no PostgreSQL pool.
  if (!pool) return { active: () => true, verify: async () => {}, close: () => {} };
  const lease = await connect(pool);
  try {
    if (!await lease.enter()) throw maintenance();
    if (!await lease.execute()) throw busy();
    if (!await lease.leave()) throw maintenance();
    return lease;
  } catch (error) {
    lease.close();
    throw error;
  }
}

// An expired timer alone is never evidence that a reader stopped. Orphans
// require an operator's independent check of the old process AND the channel.
export async function withCostMaintenance(
  pool: Pool,
  folder: string,
  work: (verify: () => Promise<void>) => Promise<void>,
  options: { waitMs?: number; confirmedOrphan?: string } = {},
) {
  const end = Date.now() + Math.min(options.waitMs ?? drainWindow, drainWindow);
  const lease = await connect(pool);
  try {
    if (!await lease.pause()) throw busy();
    while (!await lease.execute()) {
      if (Date.now() >= end) throw busy();
      await delay(250);
    }
    const verify = () => lease.verify(2);
    await verify();
    const pending = pendingTasks(folder);
    if (options.confirmedOrphan) {
      const record = pending.find(p => p.task.id === options.confirmedOrphan);
      if (!record || pending.length !== 1 || record.task.started + drainWindow > Date.now())
        throw busy();
      const ledger = new HostedLedger(record.file);
      try {
        if (!ledger.fail(record.task, "维护期间核算中断，未保存新记录")) throw busy();
        traceCost(record.task.id, "reconcile", record.task.started, "interrupted");
      } finally { ledger.close(); }
    }
    if (pendingTasks(folder).length) throw busy();
    // Keep admission closed until the operator verifies the new build.
    await work(verify);
    await verify();
  } finally {
    lease.close();
  }
}
