import { spawn, spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { open, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  instancePort,
  makeBackup,
  restoreDrill,
  verifyBackup,
} from "./backup.mjs";
import { environment, postgresTools, processName } from "./postgres.mjs";
import {
  exists,
  LocalError,
  privateJson,
  privatePath,
  requireCondition,
  readText,
  verifyRelease,
  verifyMarker,
  writeNew,
} from "./private-files.mjs";

process.umask(0o077);
const release = dirname(fileURLToPath(import.meta.url));
const app = join(release, "app");
const root = dirname(dirname(release));
const node = join(root, "runtime", "node");
const tools = postgresTools(root);
const address = "127.0.0.1";
const server = join(
  app,
  "dist",
  "server",
  "server",
  "local-edition",
  "server.js",
);
const conflict = "本机端口正被其他服务使用，已保留原进程。";
const wrong = "运行进程与本机副本不匹配，未执行停止操作。";

async function lock(name, fn) {
  const file = join(root, "." + name + ".lock");
  // The macOS utility acquires the lock atomically and handles a dead owner after a crash.
  if (await exists(file)) await privatePath(file);
  const result = spawnSync(
    "/usr/bin/shlock",
    ["-p", String(process.pid), "-f", file],
    { env: environment(root), timeout: 5000 },
  );
  requireCondition(
    !result.error && result.status === 0,
    "另一项操作正在执行，请稍后重试。",
  );
  try {
    requireCondition(
      (await readText(file)).trim() === String(process.pid),
      "当前操作未获得独占访问。",
    );
    return await fn();
  } finally {
    if ((await readText(file)).trim() === String(process.pid))
      await unlink(file);
  }
}

async function assertFree(port) {
  const guard = createServer((socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    guard.once("error", () => reject(new LocalError(conflict)));
    guard.listen({ host: address, port, exclusive: true }, () =>
      guard.close(resolve),
    );
  });
}

function service(folder, port, marker) {
  const origin = "http://" + address + ":" + port;
  const pidFile = join(folder, "server.json");
  const db = tools.database(folder, marker.id);
  const args = [server, folder, String(port)];
  const expected = [node, ...args].join(" ");
  async function pid() {
    if (!(await exists(pidFile))) return null;
    const record = await privateJson(pidFile);
    const current = await processName(record.pid);
    requireCondition(
      record.port === port &&
        record.install === marker.id &&
        (!current || current === expected),
      wrong,
    );
    if (current) return record.pid;
    await unlink(pidFile);
    return null;
  }
  async function health() {
    try {
      const response = await fetch(origin + "/__edition_ready", {
        signal: AbortSignal.timeout(1500),
        redirect: "error",
      });
      return (
        response.status === 200 &&
        (await response.text()) === "weaveops-local-" + marker.id
      );
    } catch {
      return false;
    }
  }
  async function endApp() {
    const running = await pid();
    if (running) {
      requireCondition((await processName(running)) === expected, wrong);
      process.kill(running, "SIGTERM");
      for (let i = 0; i < 125; i++) {
        if (!(await pid())) break;
        await delay(120);
      }
      requireCondition(!(await pid()), "仍有进行中的操作，请稍后再停止。");
    }
    await assertFree(port);
  }
  async function start(build) {
    if (await pid()) {
      requireCondition(
        (await db.live()) && (await health()),
        "应用尚未就绪，请先停止再启动。",
      );
      return;
    }
    await assertFree(port);
    await verifyRelease(release, build);
    await privatePath(server);
    const logfile = join(folder, "app.log");
    if (await exists(logfile)) await privatePath(logfile);
    const log = await open(
      logfile,
      constants.O_WRONLY |
        constants.O_APPEND |
        constants.O_CREAT |
        constants.O_NOFOLLOW,
      0o600,
    );
    let started = false;
    try {
      started = await db.start();
      const child = spawn(node, args, {
        cwd: app,
        env: environment(root),
        detached: true,
        stdio: ["ignore", log.fd, log.fd],
      });
      await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("spawn", resolve);
      });
      child.unref();
      try {
        await writeNew(
          pidFile,
          JSON.stringify({ pid: child.pid, port, install: marker.id }),
        );
      } catch (error) {
        if ((await processName(child.pid)) === expected) child.kill("SIGTERM");
        throw error;
      }
      for (let i = 0; i < 180; i++) {
        if (child.exitCode !== null || child.signalCode !== null) break;
        if ((await health()) && (await pid()) === child.pid) return;
        await delay(160);
      }
      throw new LocalError("应用启动失败，请检查本机应用日志和附件完整性。");
    } catch (error) {
      await endApp();
      if (started) await db.stop();
      throw error;
    } finally {
      await log.close();
    }
  }
  async function status() {
    const running = await pid();
    const postgres = await db.live();
    if (running)
      requireCondition(
        (await health()) && postgres,
        "本机应用或数据库未就绪，请先停止再启动。",
      );
    return { running: !!running, postgres, origin, sourceTime: marker.when };
  }
  async function stop() {
    await endApp();
    await db.stop();
  }
  return { start, status, stop };
}

async function main() {
  const [action, value, restoredName] = process.argv.slice(2);
  requireCondition(
    ["start", "status", "stop", "backup", "verify", "restore-drill"].includes(
      action,
    ) && process.argv.length <= (action === "restore-drill" ? 5 : 4),
    "本机操作参数无效。",
  );
  requireCondition(
    node === process.execPath && dirname(release) === join(root, "releases"),
    "请使用独立本机运行环境。",
  );
  for (const dir of [
    root,
    dirname(release),
    release,
    app,
    join(root, "runtime"),
  ])
    await privatePath(dir, true);
  await privatePath(node);
  const build = await privateJson(join(release, "release.json"));
  const info = await privateJson(
    join(app, "dist", "client", "build-info.json"),
  );
  requireCondition(
    build.format === "weaveops-local-v1" &&
      /^[0-9a-f]{40}$/.test(build.revision) &&
      build.revision.slice(0, 8) === info.gitCommit &&
      info.buildId === "weaveops-next-v5" &&
      info.orderRead === "snapshot" &&
      info.identityMode === "session" &&
      info.masterSettingsAuthority === "server" &&
      info.quoteAuthority === "server" &&
      info.quoteWriterMode === "writable",
    "应用版本、身份认证或报价存储模式不匹配。",
  );
  if (action === "verify") return verifyBackup(root, value, tools.client);
  if (action === "restore-drill") {
    instancePort(restoredName);
    return lock(restoredName, () =>
      restoreDrill(root, value, restoredName, tools.client),
    );
  }
  const name = value ?? "edition";
  const port = instancePort(name);
  requireCondition(
    name !== "edition" || build.candidate === false,
    "测试包只能使用演练目录。",
  );
  return lock(name, async () => {
    const folder = join(root, name);
    await privatePath(folder, true);
    await privatePath(join(folder, "socket"), true);
    // A corrupted attachment must never prevent orderly shutdown.
    const marker =
      action === "stop"
        ? await privateJson(join(folder, "ready.json"))
        : await verifyMarker(folder);
    const appService = service(folder, port, marker);
    if (action === "start") await appService.start(build);
    if (action === "stop" || action === "backup") await appService.stop();
    const backup =
      action === "backup"
        ? await makeBackup(root, name, build.revision, tools.client)
        : undefined;
    return {
      action,
      name,
      ...(await appService.status()),
      revision: build.revision,
      backup,
    };
  });
}

try {
  console.log(JSON.stringify(await main()));
} catch (error) {
  const message =
    error instanceof LocalError
      ? error.message
      : error.code === "ENOSPC"
        ? "可用磁盘空间不足，请保留原数据。"
        : error.code === "ENOENT"
          ? "本机文件缺失，未初始化或重建数据库。"
          : "本机校验或操作失败，未自动重置数据。";
  console.error(message);
  process.exitCode = 1;
}
