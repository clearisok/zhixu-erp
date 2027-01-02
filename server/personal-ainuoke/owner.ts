import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import type { Owner } from "./accounts.js";

type Request =
  | { actor: string; action: "view" | "drop" | "prepare" }
  | { actor: string; action: "login"; username: string; password: string; generation?: string };
// One private pipe per installation. Only closed status codes cross back to Node.
export function createOwner(
  start: typeof spawn = spawn,
  tools?: {
    root: string; directory: string; socket: string; python: string; actor: string;
    readOnly: boolean; grantSocket?: string; planDrafts?: boolean; edgeUploads?: boolean; edgeAutoUploads?: boolean; edgeReviewDrafts?: boolean;
  },
): Owner & { close(): void; prepare(actor: string): Promise<boolean>; readonly generation?: string } {
  // Local correlation only. An in-flight file may reach the handler after a
  // replacement login. It must never be looked up with the replacement account.
  let generation: string | undefined;
  let worker: ChildProcessWithoutNullStreams | null = null;
  let pending: ((line: string) => void) | null = null;
  let previous = Promise.resolve();
  function send(message: Request): Promise<string> {
    if (!worker && message.action !== "login" && message.action !== "prepare") return Promise.resolve("idle");
    if (!worker) {
      const child = start(
        tools?.python ?? "python3",
        ["-B", "-m", tools ? "ainuoke_bridge.personal_tools" : "ainuoke_bridge.personal_session"],
        {
          cwd: resolve("tools/ainuoke-bridge"),
          env: {
            NODE_ENV: "production",
            ...(process.env.WEAVEOPS_EDGE_ONLY === "1" ? {WEAVEOPS_EDGE_ONLY:"1"} : {}),
            PATH: process.env.PATH,
            LANG: "C.UTF-8",
            PYTHONUTF8: "1",
            ...(tools ? {
              TOOL_SOURCE: tools.root,
              TOOL_ACTOR: tools.actor,
              ...(tools.readOnly && tools.planDrafts ? {TOOL_PLAN_DRAFTS:"1"} : {}),
              ...(tools.readOnly && tools.edgeUploads ? { TOOL_EDGE_UPLOADS: "1" } : {}),
              ...(tools.readOnly && tools.edgeUploads && tools.edgeAutoUploads ? { TOOL_EDGE_AUTO_UPLOADS: "1" } : {}),
              ...(tools.readOnly && tools.edgeReviewDrafts ? { TOOL_EDGE_REVIEW_DRAFTS: "1" } : {}),
              ...(tools.grantSocket ? { TOOL_GRANT_SOCKET: tools.grantSocket } : {}),
              TOOL_SOCKET: tools.socket,
              TOOL_READ_ONLY: tools.readOnly ? "1" : "0",
              DATA_DIR: tools.directory,
            } : {}),
          },
          stdio: "pipe",
        },
      );
      worker = child;
      const stop = () => {
        if (worker !== child) return;
        worker = null;
        child.kill();
        pending?.("unavailable");
      };
      child.on("error", stop).on("exit", stop);
      child.stdin.on("error", stop);
      child.stdout.on("error", stop);
      child.stderr.resume();
      createInterface({ input: child.stdout }).on("line", (line) => {
        if (worker !== child) return;
        if (
          !pending ||
          !["idle", "connected", "unavailable", "rejected", "seats", "busy", "ready"].includes(
            line,
          )
        )
          stop();
        else pending(line);
      });
    }
    const current = worker;
    return new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        if (worker === current) {
          worker = null;
          current.kill();
          pending?.("unavailable");
        }
      }, 15500);
      pending = (line) => {
        clearTimeout(timer);
        pending = null;
        resolve(line);
      };
      current.stdin.write(JSON.stringify(message) + "\n");
    });
  }
  function exchange(message: Request) {
    const call = previous.then(() => send(message));
    previous = call.then(
      () => {},
      () => {},
    );
    return call;
  }
  return {
    get generation() {
      return worker ? generation : undefined;
    },
    async prepare(actor) {
      return !!tools && (await exchange({ actor, action: "prepare" })) === "ready";
    },
    async login(actor, username, password) {
      generation = undefined;
      const next = tools || process.env.WEAVEOPS_EDGE_ONLY==="1" ? randomUUID() : undefined;
      const status = await exchange({
        actor,
        action: "login",
        username,
        password,
        generation: next,
      });
      if (status === "connected") generation = next;
      return status === "connected" ||
        status === "busy" ||
        status === "seats" ||
        status === "rejected"
        ? status
        : "unavailable";
    },
    async status(actor) {
      const status = await exchange({ actor, action: "view" });
      if (status === "connected" || status === "idle") return status;
      throw Error("account_status_unavailable");
    },
    async drop(actor) {
      generation = undefined;
      await exchange({ actor, action: "drop" });
    },
    close() {
      worker?.kill();
      worker = null;
      pending?.("unavailable");
    },
  };
}
