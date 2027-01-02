import { randomUUID } from "node:crypto";
import { createServer, type Socket } from "node:net";
import { lstat, chmod, unlink } from "node:fs/promises";
import { join } from "node:path";
import { sourceUuidValid } from "../ainuoke-source/contract.js";
import { ensure, MiB } from "./files.js";
import { checkPlan, planLimit, planSteps } from "./plan-drafts.js";
import { checkUpload, uploadSteps } from "./upload.js";
import { checkReview, reviewSteps } from "./review-drafts.js";
import { type Role, Temporary, type Request } from "./network.js";

// Both endpoints check their own grants. A job selects a fixed business
// operation, never a grant name, path, identity token or HTTP request.
export function writeGrant(action: unknown) {
  switch (action) {
    case "plan-draft":
      return process.env.WEAVEOPS_PLAN_DRAFTS === "1" ? "allow-plan-drafts" : undefined;
    case "upload":
      return process.env.WEAVEOPS_EDGE_UPLOADS === "1" ? "allow-uploads" : undefined;
    case "review-draft":
      return process.env.WEAVEOPS_EDGE_REVIEW_DRAFTS === "1" ? "allow-review-drafts" : undefined;
  }
}

// This exact response can release a local reservation only while the relay
// can prove it never granted the first mutation. Never use it on lost replies.
function refusedUpload() {
  return { state: "rejected", proofs: [], attachment: "", confirmed: false };
}

function requestLimit(action: unknown) {
  // Parse a bounded personal request even when its write grant is disabled.
  // Otherwise a larger file looks like a lost receipt instead of a refusal.
  if (action === "upload") return 16 * MiB;
  if (action === "review-draft" || (action === "plan-draft" && writeGrant(action))) return planLimit;
  return 65536;
}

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
    case "cancel-upload":
      ensure(fields(input, "action actor generation requestId") && sourceUuidValid(input.requestId)
        && input.requestId[14] === "4");
      return 3000;
    case "upload":
    case "review-draft":
      ensure(writeGrant(input.action) && fields(input, "action actor generation payload requestId") &&
        sourceUuidValid(input.requestId) && input.requestId[14] === "4" && input.generation[14] === "4" &&
        Buffer.byteLength(JSON.stringify(input)) <= requestLimit(input.action));
      if (input.action === "upload") checkUpload(input);
      else checkReview(input);
      return 180000;
    case "plan-draft":
      checkPlan(input);
      return 180000;
    case "read": {
      if (input.op === "payment-open" || input.op === "payment-next") {
        const args = input.args as Record<string, unknown>;
        ensure(role === "personal" && fields(input, "action actor args generation op") &&
          !!args && typeof args === "object" && !Array.isArray(args));
        if (input.op === "payment-open") {
          ensure(fields(args, "pp") && text(args.pp, 80) && /^PP[0-9]+$/.test(String(args.pp)));
        } else {
          ensure(fields(args, "seq ticket") && text(args.ticket, 48) && /^[a-f0-9]{48}$/.test(String(args.ticket)) &&
            Number.isSafeInteger(args.seq) && Number(args.seq) >= 0 && Number(args.seq) <= 1024);
        }
        return 90000;
      }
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
    }
    default:
      throw Error("edge_action");
  }
}

// Only this local refusal proves that no login was handed to the reader.
class LoginBusy extends Temporary {}

// One volatile offer, handed out once. Lost replies fail the original caller.
// No login, private request or response is ever journaled or replayed.
export function relay(
  role: Role,
  check: () => Promise<void>,
  checkWrite?: (grant: string) => Promise<void>,
) {
  const live = new Map<string, string>();
  // Cancellation can beat a large document to the local socket. Keep only
  // request IDs for this generation, never the document or employee data.
  const stopped = new Map<string, Set<string>>();
  function forget(actor: string) {
    const generation = live.get(actor);
    if (generation) stopped.delete(generation);
    live.delete(actor);
  }
  let pending: {
    job: Job;
    finish: (value: unknown) => void;
    taken: boolean;
    step?: ReturnType<typeof planSteps>;
  } | undefined;
  let wake: (() => void) | undefined;
  async function offer(input: Record<string, unknown>, signal: AbortSignal) {
    const draft = role === "personal" && input.action === "plan-draft";
    const review = role === "personal" && input.action === "review-draft";
    const disabled = { state: "rejected", pp: "", message: review ? "内网尚未开放对账建单。" : "内网尚未开放开票建单。" };
    if (draft && process.env.WEAVEOPS_PLAN_DRAFTS !== "1") return disabled;
    if (role === "personal" && input.action === "upload" && !writeGrant(input.action)) return refusedUpload();
    if (review && !writeGrant(input.action)) return disabled;
    const ttl = validate(role, input);
    const actor = String(input.actor),
      generation = String(input.generation);
    if (role === "personal") {
      if (input.action === "drop") {
        if (live.get(actor) === generation) forget(actor);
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
    if (input.action === "cancel-upload") {
      // A stop can only withdraw permits, including after revoke or expiry.
      // In-flight ERP requests might already have reached the server.
      const id = String(input.requestId);
      const ids = stopped.get(generation) ?? new Set<string>();
      if (ids.size >= 128) forget(actor);
      else stopped.set(generation, ids.add(id));
      const active = pending?.job.input;
      if (active?.action === "upload" && active.actor === actor && active.generation === generation &&
          (active.requestId === id || !live.has(actor))) pending?.finish({ error: "unavailable" });
      return { stopped: true };
    }
    await check();
    const grant = writeGrant(input.action);
    if (grant) {
      // This refusal is still provably before dispatch. Never convert an
      // in-flight timeout, cancellation or permission change into a rejection.
      const refused = draft || review ? disabled : refusedUpload();
      if (!checkWrite) return refused;
      try {
        await checkWrite(grant);
      } catch {
        return refused;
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
      if (draft || review) return { state: "rejected", pp: "", message: "内网通道正忙，尚未建单，请稍后重新确认。" };
      if (input.action === "upload") return refusedUpload();
      if (role === "personal" && input.action === "login") throw new LoginBusy("edge_busy");
      throw new Temporary("edge_busy");
    }
    if (role === "personal") {
      if (input.action === "login") forget(actor);
      else ensure(live.get(actor) === generation);
      if (input.action === "upload" && stopped.get(generation)?.has(String(input.requestId)))
        return { error: "unavailable" };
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
        step: draft ? planSteps((input.plan as { existing?: { pp: string } }).existing?.pp) : input.action === "upload" ? uploadSteps(input) :
          input.action === "review-draft" ? reviewSteps(input) : undefined,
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
    ensure(role === "personal" && checkWrite && fields(msg, "id step"));
    await check();
    const grant = writeGrant(pending?.job.input.action);
    ensure(grant && pending?.job.id === msg.id);
    await checkWrite(grant);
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
        forget(String(actor));
    }
    const valid = !pending.step || pending.step.accepts(msg.result);
    pending.finish(valid ? msg.result : { error: "unavailable" });
    return { accepted: true };
  }
  return {
    role,
    offer,
    permit,
    poll,
    reply,
    available: () => !pending && !!wake,
    keep: () => [...live.values()],
    cancel: () => {
      live.clear();
      stopped.clear();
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
    const limit = host.role === "personal" ? requestLimit("upload") : 65536;
    const chunks: Buffer[] = [];
    let bytes = 0;
    // The Python caller sends EOF with SHUT_WR before awaiting the result.
    // A default stream iterator destroys the writable half on that EOF.
    for await (const part of socket.iterator({ destroyOnReturn: false })) {
      bytes += part.length;
      ensure(bytes <= limit);
      chunks.push(part);
    }
    socket.setTimeout(0);
    const input = JSON.parse(Buffer.concat(chunks).toString());
    ensure(bytes <= requestLimit(input.action));
    const result = await host.offer(input, abort.signal);
    // Never accept a pre-dispatch marker from a remote reply.
    const safe = (result as { error?: string })?.error === "login_busy" ? { error: "unavailable" } : result;
    socket.end(JSON.stringify(safe) + "\n");
  } catch (error) {
    socket.end(error instanceof LoginBusy ? '{"error":"login_busy"}\n' : '{"error":"unavailable"}\n');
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
  boot?: string,
) {
  await check();
  const poll = role === "personal" && boot ? { wait, boot } : { wait };
  const response = await post("/poll", poll, wait + 4500);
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
  if (role === "personal" && (job.input.action === "upload" || job.input.action === "review-draft")
      && !writeGrant(job.input.action)) {
    ensure(sourceUuidValid(job.id));
    await post("/reply", {
      id: job.id, result: job.input.action === "upload" ? refusedUpload() :
        { state: "blocked", pp: "", located: "", message: "内网尚未开放对账建单。" },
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
