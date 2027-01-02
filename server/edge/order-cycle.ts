import { join } from "node:path";
import { hash, SourceError } from "../ainuoke-source/contract.js";
import { digest, hex } from "../ainuoke-source/edge-policy.js";
import { previewCatalog } from "../ainuoke-source/catalog.js";
import { captureOrderColors } from "../ainuoke-source/next-order-capture.js";
import {
  validateOrderBatch,
  type OrderBatch,
} from "../ainuoke-source/next-order-batch.js";
import { syncSchedule } from "../ainuoke-source/sync-schedule.js";
import type { NextWindow } from "../ainuoke-source/next-directory.js";
import type { Directory } from "../local-edition/direct-sync.js";
import { ensure, read, optional, atomic, seal, unseal, MiB } from "./files.js";

type Phase = OrderBatch["phase"];
type Plan = {
  version: 1;
  binding: string;
  priority: string[];
  verify: string[];
};
type Progress = {
  phase: Phase;
  done: string[];
  attempts: Record<string, string>;
  last?: string;
  after?: string;
  due: number;
};
type Row = Awaited<ReturnType<typeof previewCatalog>>["rows"][number];
export const orderKey = (row: Pick<Row, "sourceId" | "salesContractNo">) =>
  hash([row.sourceId, row.salesContractNo]);
const iso = (at: number) => new Date(at).toISOString();
const validSet = (s: string[]) =>
  Array.isArray(s) &&
  s.length > 0 &&
  s.length <= 1400 &&
  s.every(hex) &&
  new Set(s).size === s.length;
export function selectOrders(
  rows: Row[],
  plan: Plan,
  p: Progress,
  now: number,
) {
  const selected = rows.map((row) => ({ row, id: orderKey(row) }));
  if (p.phase !== "automatic") {
    const byKey = new Map(selected.map((s) => [s.id, s]));
    const completed = new Set(p.done);
    const pending = plan[p.phase]
      .filter((k) => !completed.has(k))
      .flatMap((k) => byKey.get(k) ?? []);
    return { due: pending.length ? now : Number.MAX_SAFE_INTEGER, pending };
  }
  const ranked = selected
    .map((s) => {
      const last = p.attempts[s.id] ?? null;
      const next = syncSchedule({
        contractDate: s.row.contractDate,
        deliveryDate: s.row.deliveryDate,
        now,
        lastSuccessAt: null,
        lastAutomaticAttemptAt: last,
      });
      return {
        ...s,
        at: Date.parse(next.nextAt!),
        last: last ? Date.parse(last) : 0,
      };
    })
    .sort((a, b) => a.at - b.at || a.last - b.last);
  return {
    due: ranked[0]?.at ?? Number.MAX_SAFE_INTEGER,
    pending: ranked.filter((r) => r.at <= now),
  };
}

// The source is read only under the existing public lease. Only the confirmed
// local directory, restored by the encrypted outbox, advances attempted slots.
export async function orderCycle(
  root: string,
  privateRoot: string,
  binding: string,
  secret: Buffer,
  pin: string,
  clock = Date.now,
  collect = captureOrderColors,
) {
  const raw = await read(join(privateRoot, "order-plan.json"), 256 * 1024);
  ensure(hex(pin) && digest(raw) === pin, "edge_order_plan");
  const plan: Plan = JSON.parse(raw.toString());
  ensure(
    plan.version === 1 &&
      plan.binding === binding &&
      validSet(plan.priority) &&
      validSet(plan.verify) &&
      plan.priority.every((k) => plan.verify.includes(k)),
    "edge_order_plan",
  );
  const path = join(root, "orders.bin"),
    tag = binding + ":order-cycle:" + pin;
  const saved = await optional(path, MiB);
  const p: Progress = saved
    ? JSON.parse(unseal(secret, tag, saved).toString())
    : { phase: "priority", attempts: {}, done: [], due: 0 };
  async function save() {
    await atomic(path, seal(secret, tag, Buffer.from(JSON.stringify(p))));
  }
  // A phase change requires the operator's independent DB reconciliation of
  // the terminal receipt. A stale phase file cannot authorize another pass.
  async function wake() {
    if (p.phase === "automatic" || p.done.length !== plan[p.phase].length)
      return p.due;
    const gate = await optional(join(privateRoot, "order-phase.json"), 512);
    if (!gate) return Number.MAX_SAFE_INTEGER;
    const g = JSON.parse(gate.toString());
    const next = p.phase === "priority" ? "verify" : "automatic";
    if (g.plan !== pin || g.after !== p.last || g.phase !== next)
      return Number.MAX_SAFE_INTEGER;
    p.phase = next;
    p.done = [];
    p.after = p.last;
    p.due = 0;
    await save();
    return p.due;
  }
  async function confirm(value: Directory) {
    if (value.requestId === p.last) return;
    const at = Date.parse(value.bundle.discoveryAfter.at(-1)!.fetchedAt);
    const { rows } = await previewCatalog(value.bundle, at);
    const keys = new Map(rows.map((r) => [r.salesContractNo, orderKey(r)]));
    const orders = value.orders;
    if (orders) {
      ensure(p.phase === orders.phase, "edge_order_phase");
      for (const r of orders.reads) {
        const key = keys.get(r.contract);
        ensure(key, "edge_order_membership");
        if (p.phase !== "automatic") {
          ensure(
            plan[p.phase].includes(key) && !p.done.includes(key),
            "edge_order_membership",
          );
          p.done.push(key);
        }
        p.attempts[key] =
          "pages" in r ? r.verification.at(-1)!.fetchedAt : iso(at);
      }
      p.last = value.requestId;
    }
    const now = clock();
    const withdrawn = new Set(value.withdrawn);
    const { due } = selectOrders(rows.filter(r => !withdrawn.has(hash([binding, "id", r.sourceId]))), plan, p, now);
    p.due = Math.max(due, orders ? now + 5000 : now);
    await save();
    if (orders)
      console.log(
        JSON.stringify({
          event: "order_batch_confirmed",
          phase: p.phase,
          attempted: orders.reads.length,
          covered: p.done.length,
          at: now,
        }),
      );
  }
  async function batch(
    cfg: Parameters<typeof captureOrderColors>[0],
    owner: Parameters<typeof captureOrderColors>[1],
    window: NextWindow,
    check: () => Promise<void>,
    inactive: ReadonlySet<string> = new Set(),
  ) {
    const directory = window.directory;
    ensure(directory, "edge_order_directory");
    const start = clock(),
      first = Date.parse(directory.bundle.discoveryBefore[0].fetchedAt);
    const { pending } = selectOrders(directory.rows.filter(r => !inactive.has(r.sourceId)), plan, p, start);
    const orders: OrderBatch = { version: 1, phase: p.phase, reads: [] };
    let bytes = 0;
    const count = p.phase === "priority" && !p.done.length ? 1 : 25;
    for (const { row } of pending.slice(0, count)) {
      await check();
      if (clock() - start >= 90000 || clock() - first >= 300000) break;
      const r = await collect(cfg, owner, window, row.salesContractNo, clock);
      bytes += Buffer.byteLength(JSON.stringify(r));
      if (bytes > 16 * MiB) {
        if (!orders.reads.length) throw new SourceError("edge_order_size");
        break;
      }
      orders.reads.push(r);
    }
    await check();
    if (clock() - first >= 510000)
      throw new SourceError("next_directory_expired");
    if (!orders.reads.length) return;
    validateOrderBatch(orders, directory, clock());
    return orders;
  }
  return { wake, confirm, batch };
}
export type OrderCycle = Awaited<ReturnType<typeof orderCycle>>;
