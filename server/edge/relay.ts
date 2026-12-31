import { randomUUID } from "node:crypto";
import { createServer, type Socket } from "node:net";
import { lstat, chmod, unlink } from "node:fs/promises";
import { join } from "node:path";
import { sourceUuidValid } from "../ainuoke-source/contract.js";
import { ensure, MiB } from "./files.js";
import { checkPlan, planLimit, planSteps } from "./plan-drafts.js";
import { type Role, Temporary, type Request } from "./network.js";

export type Job = { id: string; until: number; input: Record<string, unknown> };
const text = (x: unknown, max: number) =>
  typeof x === "string" &&
  x.length > 0 &&
  x.length <= max &&
  !/[\x00-\x1f\x7f]/.test(x);
const fields = (input: object, expected: string) =>
  Object.keys(input).sort().join(" ") === expected;
export function validate(role: Role, input: Record<string, unknown>) {
  if (role === "public") {
    ensure(
      fields(input, "action style") &&
        input.action === "cost" &&
        text(input.style, 100) &&
        /^[\p{L}\p{N} ./\\()+_&-]+$/u.test(String(input.style)),
    );
    return 220000;
  }
  ensure(sourceUuidValid(input.actor) && sourceUuidValid(input.generation));
  switch (input.action) {
    case "view":
    case "drop":
      ensure(fields(input, "action actor generation"));
      return 4000;
    case "login":
      ensure(
        fields(input, "action actor generation password username") &&
          text(input.username, 128) &&
          text(input.password, 512),
      );
      return 13800;
    case "plan-draft":
      checkPlan(input);
      return 180000;
    case "read":
      ensure(
        fields(input, "action actor args generation op") &&
          ["profile", "department", "report", "attachments", "form"].includes(
            String(input.op),
          ) &&
          !!input.args &&
          typeof input.args === "object" &&
          JSON.stringify(input.args).length <= 16384,
      );
      return 29000;
    default:
      throw Error("edge_action");
  }
}

// One volatile offer, handed out once. Lost replies fail the original caller.
// No login, private request or response is ever journaled or replayed.
export function relay(
  role: Role,
  check: () => Promise<void>,
  checkDraft?: () => Promise<void>,
) {
  const live = new Map<string, string>();
  let pending: {
    job: Job;
    finish: (value: unknown) => void;
    taken: boolean;
    step?: ReturnType<typeof planSteps>;
  } | undefined;
  let wake: (() => void) | undefined;
  async function offer(input: Record<string, unknown>, signal: AbortSignal) {
    const draft = role === "personal" && input.action === "plan-draft";
    const disabled = { state: "rejected", pp: "", message: "内网尚未开放开票建单。" };
    if (draft && process.env.WEAVEOPS_PLAN_DRAFTS !== "1") return disabled;
    const ttl = validate(role, input);
    const actor = String(input.actor),
      generation = String(input.generation);
    if (role === "personal") {
      if (input.action === "drop") {
        if (live.get(actor) === generation) live.delete(actor);
        if (
          pending?.job.input.actor === actor &&
          pending.job.input.generation === generation
        )
          pending.finish({ error: "expired" });
        wake?.();
        return { status: "idle" };
      }
      if (input.action !== "login" && live.get(actor) !== generation)
        return { status: "idle", error: "expired" };
    }
    await check();
    if (draft) {
      // This refusal is still provably before dispatch. Never convert an
      // in-flight timeout, cancellation or permission change into a rejection.
      if (!checkDraft) return disabled;
      try {
        await checkDraft();
      } catch {
        return disabled;
      }
    }
    signal.throwIfAborted();
    if (pending) {
      if (
        role === "personal" &&
        input.action === "view" &&
        live.get(actor) === generation
      )
        return { status: "connected" };
      if (draft) return { state: "rejected", pp: "", message: "内网通道正忙，尚未建单，请稍后重新确认。" };
      throw new Temporary("edge_busy");
    }
    if (role === "personal") {
      if (input.action === "login") live.delete(actor);
      else ensure(live.get(actor) === generation);
    }
    const job = { id: randomUUID(), until: Date.now() + ttl, input };
    return new Promise<unknown>((resolve) => {
      const cancel = () => finish({ error: "unavailable" });
      function finish(value: unknown) {
        if (pending?.job !== job) return;
        pending = undefined;
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        resolve(value);
      }
      const timer = setTimeout(cancel, ttl);
      signal.addEventListener("abort", cancel, { once: true });
      pending = {
        job, finish, taken: false,
        step: draft ? planSteps((input.plan as { existing?: { pp: string } }).existing?.pp) : undefined,
      };
      wake?.();
    });
  }
  async function poll(wait: number) {
    ensure(Number.isSafeInteger(wait) && wait >= 0 && wait <= 12000);
    await check();
    if (!pending && wait) {
      if (wake) throw new Temporary("edge_poll_busy");
      await new Promise<void>((done) => {
        const timer = setTimeout(() => wake?.(), wait);
        wake = () => {
          clearTimeout(timer);
          wake = undefined;
          done();
        };
      });
    }
    await check();
    if (!pending || pending.taken || pending.job.until < Date.now() + 500)
      return null;
    pending.taken = true;
    return pending.job;
  }
  async function permit(msg: { id: string; step: string }) {
    ensure(role === "personal" && checkDraft && fields(msg, "id step"));
    await check();
    await checkDraft();
    ensure(
      pending?.taken && pending.step && pending.job.id === msg.id &&
      pending.job.until > Date.now() + 1000 &&
      live.get(String(pending.job.input.actor)) === pending.job.input.generation,
    );
    pending.step.permit(msg.step);
    return { allowed: true, id: msg.id, step: msg.step };
  }
  async function reply(msg: { id: string; result: unknown }) {
    await check();
    if (
      !pending ||
      !pending.taken ||
      msg.id !== pending.job.id ||
      pending.job.until <= Date.now()
    )
      return { accepted: false };
    ensure(
      msg.result &&
        typeof msg.result === "object" &&
        Buffer.byteLength(JSON.stringify(msg.result)) <= 16 * MiB,
    );
    if (role === "personal") {
      const { actor, generation, action } = pending.job.input;
      const v = msg.result as { status?: string; error?: string };
      if (action === "login" && v.status === "connected")
        live.set(String(actor), String(generation));
      if (v.status === "idle" || v.error === "expired")
        live.delete(String(actor));
    }
    const valid = !pending.step || pending.step.accepts(msg.result);
    pending.finish(valid ? msg.result : { error: "unavailable" });
    return { accepted: true };
  }
  return {
    offer,
    permit,
    poll,
    reply,
    keep: () => [...live.values()],
    cancel: () => {
      live.clear();
      pending?.finish({ error: "unavailable" });
      wake?.();
    },
  };
}
export type Relay = ReturnType<typeof relay>;
async function incoming(socket: Socket, host: Relay) {
  const abort = new AbortController();
  socket.on("error", () => abort.abort());
  socket.once("close", () => abort.abort());
  socket.setTimeout(3000, () => socket.destroy());
  try {
    const chunks: Buffer[] = [];
    let bytes = 0;
    // The Python caller sends EOF with SHUT_WR before awaiting the result.
    // A default stream iterator destroys the writable half on that EOF.
    for await (const part of socket.iterator({ destroyOnReturn: false })) {
      bytes += part.length;
      ensure(bytes <= (process.env.WEAVEOPS_PLAN_DRAFTS === "1" ? planLimit : 65536));
      chunks.push(part);
    }
    socket.setTimeout(0);
    const input = JSON.parse(Buffer.concat(chunks).toString());
    ensure(bytes <= 65536 || input.action === "plan-draft");
    const result = await host.offer(input, abort.signal);
    socket.end(JSON.stringify(result) + "\n");
  } catch {
    socket.end('{"error":"unavailable"}\n');
  }
}
export function roleServer(host: Relay) {
  const srv = createServer(
    { allowHalfOpen: true },
    (s) => void incoming(s, host),
  );
  srv.maxConnections = 16;
  return srv;
}
// Each socket is in its own mount, shared read-only with one local service.
export async function listen(path: string, host: Relay) {
  const root = await lstat(path);
  ensure(
    root.isDirectory() &&
      root.uid === process.getuid?.() &&
      root.gid === process.getgid?.() &&
      (root.mode & 0o777) === 0o750,
  );
  const name = join(path, "read.sock");
  try {
    ensure((await lstat(name)).isSocket());
    await unlink(name);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const srv = roleServer(host);
  await new Promise<void>((ok, fail) => {
    srv.once("error", fail);
    srv.listen(name, ok);
  });
  await chmod(name, 0o660);
  return () => {
    host.cancel();
    srv.close();
  };
}
export async function receive(
  post: Request,
  role: Role,
  wait: number,
  check: () => Promise<void>,
  run: (job: Job) => Promise<unknown>,
  prune?: (keys: string[]) => Promise<void>,
) {
  await check();
  const response = await post("/poll", { wait }, wait + 4500);
  let job = response as Job | null;
  if (role === "personal") {
    const scoped = response as { keep: string[]; job: Job | null };
    ensure(
      prune &&
        Array.isArray(scoped.keep) &&
        scoped.keep.length <= 64 &&
        scoped.keep.every(sourceUuidValid),
    );
    await prune(scoped.keep);
    job = scoped.job;
  }
  if (!job) return;
  if (role === "personal" && job.input.action === "plan-draft" &&
      process.env.WEAVEOPS_PLAN_DRAFTS !== "1") {
    ensure(sourceUuidValid(job.id));
    await post("/reply", {
      id: job.id, result: { state: "rejected", pp: "", message: "内网尚未开放开票建单。" },
    });
    return;
  }
  const ttl = validate(role, job.input);
  ensure(
    sourceUuidValid(job.id) &&
      Number.isSafeInteger(job.until) &&
      job.until <= Date.now() + ttl + 10000,
  );
  if (job.until <= Date.now() + 200) return;
  await check();
  let result: unknown;
  try {
    result = await run(job);
  } catch {
    result = { error: "unavailable" };
  }
  if (Date.now() >= job.until) return;
  await check();
  await post("/reply", { id: job.id, result });
}
