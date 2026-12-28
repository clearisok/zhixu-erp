import { join } from "node:path";
import { unlink } from "node:fs/promises";
import { hash } from "../ainuoke-source/contract.js";
import { DEFAULT_SYNC_POLICY } from "../ainuoke-source/sync-schedule.js";
import {
  validateSchedule,
  type Schedule,
} from "../local-edition/next-schedule.js";
import { atomic, ensure, optional, seal, sync, unseal } from "./files.js";

// A completed publication can precede the schedule write by one process crash.
// Recover the outbox FIRST. For unfinished operations we cannot tell if ERP
// answered, so keep the previous successful watermark and wait one normal slot.
// The business pointer and receipts remain authoritative throughout.
export function flight(root: string, secret: Buffer, binding: string) {
  const path = join(root, "inflight.bin"),
    tag = binding + ":inflight";
  async function begin(plan: Schedule, started = Date.now()) {
    const record = { plan: validateSchedule(plan), started };
    await atomic(
      path,
      seal(secret, tag, Buffer.from(JSON.stringify(record))),
      0o600,
      true,
    );
  }
  async function finish() {
    await unlink(path);
    await sync(root);
  }
  async function resume(
    plan: Schedule,
    save: (s: Schedule) => Promise<void>,
    now = Date.now(),
  ) {
    const data = await optional(path, 16384);
    if (!data) return false;
    const record = JSON.parse(unseal(secret, tag, data).toString());
    const before = validateSchedule(record.plan),
      start = record.started;
    ensure(
      Number.isSafeInteger(start) && start > 0 && start <= now + 10000,
      "edge_clock",
    );
    const next = structuredClone(plan);
    const until = start + DEFAULT_SYNC_POLICY.catalogMinutes * 60000;
    for (const stage of ["directory", "material", "freight"] as const) {
      const slot = before[stage];
      if (
        (stage === "directory" || slot.due <= start) &&
        hash(slot) === hash(next[stage])
      ) {
        next[stage] = {
          ...slot,
          due: Math.max(until, slot.due),
          failures: Math.max(slot.failures, 1),
        };
      }
    }
    if (hash(plan) !== hash(next)) {
      await save(validateSchedule(next));
      Object.assign(plan, next);
    }
    await finish();
    return true;
  }
  return { begin, finish, resume };
}
