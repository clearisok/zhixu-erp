import { lstat } from "node:fs/promises";
import type { Pool } from "pg";
import { personalRecoveryMarker } from "../edge/continuity.js";
import { actorPattern, type PersonalPort } from "./contract.js";

// Read only the public ID. Recovery must neither load a cookie nor extend a
// session. Re-evaluate eligibility at dispatch, including for queued users.
export async function signedInUsers(pool: Pool, actor?: string) {
  const result = await pool.query<{ id: string }>(
    `SELECT u.public_id::text AS id FROM app_users u
       WHERE u.active AND u.archived_at IS NULL AND NOT u.password_reset_required
         AND ($1::uuid IS NULL OR u.public_id = $1::uuid)
         AND EXISTS (SELECT 1 FROM app_sessions s WHERE s.user_id = u.id
           AND s.session_kind = 'v1' AND s.revoked_at IS NULL AND s.expires_at > now())
       ORDER BY u.public_id`, [actor ?? null]);
  return result.rows.map(row => row.id).filter(id => actorPattern.test(id));
}

const started = Date.now();
export async function readerGeneration(binding: string, socket: string) {
  const stat = await lstat(socket, { bigint: true });
  if (!stat.isSocket() || Number(stat.uid) !== 10002 || (Number(stat.mode) & 0o777) !== 0o660)
    return null;
  // A live-looking file from before the restart is not readiness evidence.
  const marker = await personalRecoveryMarker(binding, Math.max(started, Number(stat.ctimeMs)));
  return marker && [marker, stat.ino, stat.ctimeNs].join("/");
}

// Even on a fresh service with no local handle, do not mistake a broken
// channel for expiry. Viewing status or editing a profile stays independent.
export function guardRecovery(
  run: PersonalPort,
  ready: () => Promise<string | null>,
  signedIn: (actor: string) => Promise<boolean>,
): PersonalPort {
  return async (actor, command) => {
    if (command.action === "auto" || command.action === "connect") {
      try {
        if (!await signedIn(actor)) return { error: "unavailable" };
        if (!await ready()) {
          const view = await run(actor, { action: "view" });
          if ("error" in view || view.state !== "enabled" || !view.connected)
            return { error: "unavailable" };
          if ("revision" in command && command.revision !== view.revision)
            return { error: "conflict" };
          return view;
        }
      } catch {
        return { error: "unavailable" };
      }
    }
    return run(actor, command);
  };
}

// Only changes to a local service or the private reader trigger a sweep.
// No ERP keepalive, account enumeration on disk or retries of business calls.
export function recoveryQueue(
  generation: () => Promise<string | null>,
  users: (id?: string) => Promise<string[]>,
  run: PersonalPort,
  clock = Date.now,
) {
  let boot: string | undefined;
  let busy = false;
  let stopped = false;
  const pending = new Map<string, { due: number; expires: number }>();
  async function tick() {
    if (stopped || busy) return;
    busy = true;
    try {
      const current = await generation();
      if (!current || stopped) return;
      if (boot !== current) {
        const actors = await users();
        if (stopped) return;
        pending.clear();
        for (const actor of actors)
          pending.set(actor, { due: 0, expires: clock() + 600_000 });
        boot = current;
      }
      for (const [actor, entry] of [...pending]) {
        if (stopped) return;
        if (clock() >= entry.expires) {
          pending.delete(actor);
          continue;
        }
        if (clock() < entry.due) continue;
        if (await generation() !== current || stopped) return;
        if (!(await users(actor)).includes(actor)) {
          pending.delete(actor);
          continue;
        }
        if (stopped) return;
        // Consume the trigger before I/O. Only a definite local refusal
        // before login (busy/limit) can return to this queue.
        pending.delete(actor);
        const result = await run(actor, { action: "auto" });
        if (!stopped && "error" in result && (result.error === "busy" || result.error === "limit")) {
          entry.due = clock() + (result.error === "limit" ? 60_000 : 10_000);
          pending.set(actor, entry);
        }
      }
    } finally {
      busy = false;
    }
  }
  return { tick, stop() { stopped = true; pending.clear(); } };
}

export function watchRecovery(pool: Pool, binding: string, socket: string, run: PersonalPort) {
  const queue = recoveryQueue(
    () => readerGeneration(binding, socket),
    id => signedInUsers(pool, id),
    run,
  );
  const timer = setInterval(() => {
    void queue.tick().catch(() => console.warn("personal_recovery_unavailable"));
  }, 5000);
  timer.unref();
  return () => { clearInterval(timer); queue.stop(); };
}
