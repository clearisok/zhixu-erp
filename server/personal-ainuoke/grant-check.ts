import { chmod, lstat, unlink } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { dirname } from "node:path";
import type { Pool } from "pg";
import { currentGrants, type GrantPolicy, type ToolAction } from "../auth/toolbox-grants.js";
import { actorPattern } from "./contract.js";

export const grantSocket = "/tool-rights/check.sock";

// Private Unix socket only. The account service can check one action for a
// known actor and revision, never list accounts, read the DB or grant access.
export async function serveGrantChecks(pool: Pool, policy: GrantPolicy, path = grantSocket) {
  const parent = await lstat(dirname(path));
  if (!parent.isDirectory() || parent.uid !== process.getuid?.() || (parent.mode & 0o027))
    throw Error("unsafe_grant_directory");
  const prior = await lstat(path).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return null;
  });
  if (prior) {
    if (!prior.isSocket() || prior.uid !== parent.uid) throw Error("invalid_grant_socket");
    await unlink(path);
  }
  const server = createServer({allowHalfOpen:true}, s => {
    let line = "";
    s.setTimeout(2500, () => s.destroy());
    s.on("error", () => s.destroy());
    s.on("data", chunk => {
      line += chunk.toString("utf8");
      if (line.length > 90) s.destroy();
    });
    s.once("end", async () => {
      const [actor, action, revision] = line.split(" ");
      try {
        if (!s.destroyed && actorPattern.test(actor) && actorPattern.test(revision) &&
            (action === "upload" || action === "review") && line === [actor,action,revision].join(" ")) {
          const grants = await currentGrants(pool, policy, actor);
          if (grants[action] && grants.revision === revision) return void s.end("yes");
        }
      } catch { /* Fail closed without exposing a database error. */ }
      s.end("no");
    });
  });
  server.maxConnections = 32;
  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(path, ok);
  });
  try {
    await chmod(path, 0o660);
  } catch (error) {
    server.close();
    throw error;
  }
  return server;
}

export function verifyGrant(path: string, actor: string, action: ToolAction, revision: string): Promise<boolean> {
  if (!actorPattern.test(actor) || !actorPattern.test(revision)) return Promise.resolve(false);
  return new Promise(resolve => {
    const s = createConnection(path);
    let answer = "";
    s.setTimeout(3000, () => s.destroy());
    s.once("connect", () => s.end([actor,action,revision].join(" ")));
    s.on("data", b => { answer += b.toString(); if (answer.length > 3) s.destroy(); });
    s.once("end", () => resolve(answer === "yes"));
    s.once("error", () => resolve(false));
    s.once("close", () => resolve(false));
  });
}
