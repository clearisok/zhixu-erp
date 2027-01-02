import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/responses.js";
import type { Owner } from "./accounts.js";
import { actorPattern, type PersonalPort } from "./contract.js";
import { verifyGrant } from "./grant-check.js";
import { createOwner } from "./owner.js";
import { sendTool, toolOperation, type EdgeToolUsers, type Operation } from "./tool-port.js";

type Options = EdgeToolUsers & { root: string; python: string; storage: string; readOnly: boolean; planDrafts?: boolean; grantSocket?: string };
type Instance = { owner: ReturnType<typeof createOwner>; socket: string };

function requirePrivateDirectory(path: string) {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())
    throw Error("unsafe_tool_storage");
}

// Used only inside the private account service. Each owner has its own Python
// interpreter, SQLite queue, review snapshots, files and session. Never map a
// browser parameter to an account and never hand the website a session token.
export class PersonalTools implements Owner {
  private users = new Map<string, Instance>();
  constructor(private options: Options) {
    const { root, storage, python } = options;
    if (![root, storage, python].every(isAbsolute) || root === storage)
      throw Error("invalid_tool_config");
    requirePrivateDirectory(storage);
  }
  private worker(actor: string) {
    if (!actorPattern.test(actor)) throw Error("invalid_actor");
    const existing = this.users.get(actor);
    if (existing) return existing;
    const directory = join(this.options.storage, actor);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    requirePrivateDirectory(directory);
    // macOS has a short sockaddr_un limit. The socket is under a private root.
    const socket = join(this.options.storage, "d-" + randomUUID().slice(0, 13));
    if (Buffer.byteLength(socket) > 101) throw Error("tool_socket_path");
    const owner = createOwner(undefined, {
      ...this.options, directory, socket, actor,
      // In managed mode these are service capabilities only. Each action
      // requires a live grant, even in a worker started before an admin edit.
      grantSocket: this.options.grantSocket,
      edgeUploads: this.options.grantSocket ? !!this.options.edgeUploadUsers : this.options.edgeUploadUsers?.has(actor),
      edgeAutoUploads: !this.options.grantSocket && this.options.edgeAutoUploadUsers?.has(actor),
      edgeReviewDrafts: this.options.grantSocket ? !!this.options.edgeReviewUsers : this.options.edgeReviewUsers?.has(actor),
    });
    this.users.set(actor, { socket, owner });
    return { socket, owner };
  }
  login(actor: string, username: string, password: string) {
    return this.worker(actor).owner.login(actor, username, password);
  }
  async status(actor: string) {
    return this.users.get(actor)?.owner.status(actor) ?? ("idle" as const);
  }
  async drop(actor: string) {
    await this.users.get(actor)?.owner.drop(actor);
  }
  close() {
    for (const { owner } of this.users.values()) owner.close();
    this.users.clear();
  }
  async serve(req: IncomingMessage, res: ServerResponse, run: PersonalPort) {
    const actor = req.headers["x-tool-actor"];
    const path = req.url!.slice("/tasks/".length);
    // Internal RPC only. Never add this to the browser toolOperation allowlist.
    const draft = req.method === "POST" && path === "plan-draft";
    const check = req.method === "POST" && path === "plan-check";
    const readback = req.method === "POST" && path === "plan-readback";
    const existing = req.method === "POST" && path === "plan-existing";
    const internal = draft || check || readback || existing;
    if (internal && (!this.options.planDrafts || !this.options.readOnly ||
        req.headers["x-plan-existing"] !== (existing ? "1" : undefined) ||
        req.headers["x-plan-check"] !== (check ? "1" : undefined) ||
        req.headers["x-plan-drafts"] !== (draft ? "1" : undefined) ||
        req.headers["x-plan-readback"] !== (readback ? "1" : undefined) ||
        req.headers["x-tool-writes"] !== undefined ||
        req.headers["content-type"] !== "application/json"))
      return sendJson(res, 403, { error: "开票操作未启用。", beforeDispatch: true });
    const operation: Operation | undefined = internal ? { id: "plan", needsAccount: true } : toolOperation(req.method, path);
    if (typeof actor !== "string" || !actorPattern.test(actor) || !operation)
      return sendJson(res, 403, { error: "无权使用该工具" });
    const scope = req.headers["x-payment-scope"];
    if (operation.payment ? (!this.options.readOnly || typeof scope !== "string" ||
        !/^(?:audience|[a-f0-9-]{36})$/.test(scope) || req.headers["content-type"] !== "application/json" ||
        Number(req.headers["content-length"]) > 512 ||
        Object.keys(req.headers).some(k => k.startsWith("x-plan-") || ["x-tool-writes", "x-tool-upload", "x-tool-review", "x-tool-grant"].includes(k)))
        : scope !== undefined)
      return sendJson(res, 403, { error: "付款资料只允许本人通过内网核对。" });
    const upload = req.headers["x-tool-upload"];
    const review = req.headers["x-tool-review"];
    const managed = this.options.grantSocket;
    const revision = req.headers["x-tool-grant"];
    if (revision !== undefined && (!managed || (upload === undefined && review === undefined)))
      return sendJson(res, 403, { error: "无效的工具箱授权。" });
    if (upload !== undefined || review !== undefined) {
      if (!this.options.readOnly || req.headers["x-tool-writes"] !== undefined ||
          req.headers["x-plan-drafts"] !== undefined || req.headers["x-plan-check"] !== undefined ||
          req.headers["x-plan-readback"] !== undefined || req.headers["x-plan-existing"] !== undefined ||
          (upload !== undefined && (upload !== "1" || operation.edgeWrite !== "upload" ||
            !(managed ? this.options.edgeUploadUsers : this.options.edgeUploadUsers?.has(actor)) ||
            (path === "batches" && (managed || !this.options.edgeAutoUploadUsers?.has(actor))))) ||
          (review !== undefined && (review !== "1" || operation.edgeWrite !== "review" ||
            !(managed ? this.options.edgeReviewUsers : this.options.edgeReviewUsers?.has(actor)))))
        return sendJson(res, 403, { error: "当前账号未获此操作授权。" });
      if (managed && (typeof revision !== "string" || !operation.edgeWrite ||
          !(await verifyGrant(managed, actor, operation.edgeWrite, revision))))
        return sendJson(res, 403, { error: "工具箱授权已变化或暂不可用，请重新核对。" });
    }
    // A new login, pause or unbind invalidates an already open form. Session
    // creation is always via the existing consent, revision and rate checks.
    const headers: Record<string, string> = {};
    if (operation.payment && typeof scope === "string") headers["X-Payment-Scope"] = scope;
    if (operation.id === "plan") {
      const rule = req.headers["x-plan-rule"];
      if (typeof rule !== "string" || rule.length > 256)
        return sendJson(res, 409, { error: "开票上限规则不可用，请刷新后重试。" });
      headers["X-Plan-Rule"] = rule;
    }
    if (operation.needsAccount) {
      const generation = this.users.get(actor)?.owner.generation;
      const status = await run(actor, { action: "view" });
      if (
        !generation ||
        generation !== this.users.get(actor)?.owner.generation ||
        "error" in status ||
        status.state !== "enabled" ||
        !status.connected ||
        status.revision !== req.headers["x-tool-revision"]
      )
        return sendJson(res, 409, { error: "本人连接已变化。请核对系统设置中的艾诺科账号。", ...(draft ? {beforeDispatch:true} : {}) });
      headers["X-Tool-Generation"] = generation;
      if (draft) headers["X-Plan-Drafts"] = "1";
      if (check) headers["X-Plan-Check"] = "1";
      if (existing) headers["X-Plan-Existing"] = "1";
      if (managed && typeof revision === "string") headers["X-Tool-Grant"] = revision;
      if (upload === "1") headers["X-Tool-Upload"] = "1";
      if (review === "1") headers["X-Tool-Review"] = "1";
      if (readback) headers["X-Plan-Readback"] = "1";
      if (!this.options.readOnly && req.headers["x-tool-writes"] === "1")
        headers["X-Tool-Writes"] = "1";
    }
    const { owner, socket } = this.worker(actor);
    if (!(await owner.prepare(actor)))
      return sendJson(res, draft ? 409 : 503, {
        error: "本人工具未就绪，请稍后重试", ...(draft ? { beforeDispatch:true } : {}),
      });
    if (operation.needsAccount && owner.generation !== headers["X-Tool-Generation"])
      return sendJson(res, 409, { error: "本人连接已变化，请重新核对。", ...(draft ? { beforeDispatch: true } : {}) });
    await sendTool(req, res, socket, "/api/" + path, headers, !!operation.file, undefined,
      operation.payment ? async () => {
        const latest = await run(actor, { action: "view" });
        return owner.generation === headers["X-Tool-Generation"] && !("error" in latest) &&
          latest.connected && latest.state === "enabled" && latest.revision === req.headers["x-tool-revision"];
      } : undefined);
  }
}
