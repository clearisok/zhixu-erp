import { createServer } from "node:http";
import { chmod, lstat, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { Accounts, Vault } from "./accounts.js";
import { createOwner } from "./owner.js";
import { actorPattern, parseChange, type PersonalPort } from "./contract.js";
import { readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { assertJuntoBuild } from "../local-edition/junto.js";

export function accountServer(run: PersonalPort) {
  const server = createServer(async (req, res) => {
    try {
      if (req.url !== "/command" || req.method !== "POST") throw Error();
      const { actor, command } = await readJsonBody(req, 4096);
      if (
        typeof actor !== "string" ||
        !actorPattern.test(actor) ||
        typeof command !== "object" ||
        !command ||
        Array.isArray(command)
      )
        throw Error();
      const raw = command as Record<string, unknown>;
      const cmd =
        (raw.action === "view" || raw.action === "auto") &&
        Object.keys(raw).length === 1
          ? ({ action: raw.action } as const)
          : parseChange(raw);
      if (!cmd) throw Error();
      const result = await run(actor, cmd);
      if (
        cmd.action !== "view" &&
        !("error" in result) &&
        !(cmd.action === "auto" && !result.account)
      ) {
        console.info(
          JSON.stringify({
            event: "personal_account",
            actor,
            action: cmd.action,
            state: result.state,
            problem: result.problem,
          }),
        );
      }
      sendJson(res, 200, result);
    } catch {
      sendJson(res, 503, { error: "unavailable" });
    }
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 5000;
  server.on("clientError", (_e, client) => client.destroy());
  return server;
}
async function serve() {
  process.umask(0o077);
  if (
    process.platform !== "linux" ||
    process.getuid?.() !== 10002 ||
    process.getgid?.() !== 65534
  )
    throw Error();
  assertJuntoBuild(
    JSON.parse(await readFile("dist/client/build-info.json", "utf8")),
    process.env.WEAVEOPS_REVISION ?? "",
  );
  const state = "/personal-state",
    channel = "/personal-channel",
    key = "/private/personal-key";
  for (const [path, mode] of [
    [state, 0o700],
    [channel, 0o750],
    [key, 0o400],
  ] as const) {
    const stat = await lstat(path);
    if (
      stat.uid !== 10002 ||
      (stat.mode & 0o777) !== mode ||
      (path === key ? !stat.isFile() : !stat.isDirectory())
    )
      throw Error();
  }
  const vault = new Vault(state, await readFile(key));
  await vault.checkKey();
  const owner = createOwner();
  const accounts = new Accounts(vault, owner);
  const server = accountServer((actor, cmd) => accounts.run(actor, cmd));
  const socket = join(channel, "accounts.sock");
  const stale = await lstat(socket).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (stale) {
    if (!stale.isSocket() || stale.uid !== 10002) throw Error();
    await unlink(socket);
  }
  server.on("error", () => process.exit(1));
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  await chmod(socket, 0o660);
  const close = () => {
    server.close(() => {
      owner.close();
      process.exit(0);
    });
  };
  process.once("SIGTERM", close);
  process.once("SIGINT", close);
}
if (process.argv[2] === "--personal-next")
  serve().catch(() => {
    console.error("personal_service_unavailable");
    process.exit(1);
  });
