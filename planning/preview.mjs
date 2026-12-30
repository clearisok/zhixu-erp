// Local-only entry point. Never import the application startup, sync or database configuration.
import { demoBuild } from "./demo-build.mjs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { resolve, join, extname } from "node:path";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  openSync,
  existsSync,
  readdirSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
const here = fileURLToPath(new URL(".", import.meta.url));
const action = process.argv[2] ?? "start";
const real = action.startsWith("real-");
const cmd = real ? action.slice(5) : action;
if (real) process.umask(0o077);
const local = resolve(
  here,
  real ? "../.tmp-planning-real" : "../.tmp-planning-preview",
);
const dist = real
  ? resolve(
      here,
      cmd.startsWith("test-")
        ? "../outputs/planning-local-test-site"
        : "../outputs/planning-local-site",
    )
  : resolve(
      here,
      process.argv[2]?.startsWith("test-")
        ? "../outputs/planning-test-site"
        : "../outputs/planning-site",
    );
mkdirSync(local, { recursive: true, mode: 0o700 });
const port = real ? 43862 : 43861,
  host = "127.0.0.1",
  url = "http://" + host + ":" + port;
const file = join(local, "owner.json");

const owner = () =>
  existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
async function running() {
  const record = owner();
  if (!record) return false;
  try {
    const reply = await fetch(url + "/instance", {
      signal: AbortSignal.timeout(700),
    });
    return reply.ok && (await reply.text()) === record.instance;
  } catch {
    return false;
  }
}
if (cmd === "stop" || cmd === "restart") {
  if (await running()) {
    process.kill(owner().pid, "SIGTERM");
    for (let i = 0; i < 50 && (await running()); i++) await wait(100);
    console.log("已停止本工作树的预览进程");
  } else console.log("未发现本工作树的预览实例");
  if (cmd === "stop") process.exit(0);
}
if (cmd === "status") {
  console.log((await running()) ? url + " 正在运行" : "未运行");
  process.exit(0);
}
if (cmd === "serve" || cmd === "test-server") {
  const test = cmd === "test-server";
  const { api } = await import("./api.ts");
  const files = new Map([
    ...[
      "/",
      "/workbench",
      "/materials",
      "/production-scheduling",
      "/transit",
      "/order-center",
    ].map((route) => [route, join(dist, "index.html")]),
    [
      "/manual/index.html",
      join(here, real ? "local-manual.html" : "manual.html"),
    ],
    ["/branding/weaveops-next.svg", resolve(here,"../public/branding/weaveops-next.svg")],
    ["/branding/jingwei.svg", resolve(here, "../public/branding/jingwei.svg")],
    ["/mark.png", resolve(here, "../public/branding/weaveops-mark-64.png")],
  ]);
  for (const f of readdirSync(join(dist, "assets")))
    files.set("/assets/" + f, join(dist, "assets", f));
  const types = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".html": "text/html",
  };
  const source = real
    ? await (await import("./local-source.ts")).loadLocalSource().catch(() => {
        throw Error("本机订单或物流副本校验未通过，已停止启动");
      })
    : undefined;
  const localApi = api(
    test ? ":memory:" : join(local, "scenarios.sqlite"),
    false,
    source,
  );
  const instance = randomUUID();
  const server = createServer(async (req, res) => {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.host !== host + ":" + req.socket.localPort)
      return res.writeHead(403).end();
    const path = req.url?.split("?")[0];
    if (path?.startsWith("/api/")) return localApi.handle(req, res);
    if (path === "/instance") return res.end(instance);
    if (!files.has(path) || req.method !== "GET")
      return res.writeHead(404).end();
    const entry = files.get(path);
    res
      .writeHead(200, {
        "Content-Type": types[extname(entry)] ?? "application/octet-stream",
      })
      .end(
        real && entry === join(dist, "index.html")
          ? readFileSync(entry, "utf8").replace(
              "<html ",
              '<html data-local="yes" ',
            )
          : readFileSync(entry),
      );
  });
  server.listen(test ? 0 : port, host, () => {
    if (test) {
      process.send?.("http://" + host + ":" + server.address().port);
      return;
    }
    writeFileSync(file, JSON.stringify({ instance, pid: process.pid }));
    console.log(url);
  });
  process.on("SIGTERM", () =>
    server.close(() => {
      localApi.close();
      process.exit();
    }),
  );
} else {
  if (!["build", "test-build", "start", "restart"].includes(cmd))
    throw Error("start | stop | restart | status | build");
  if (cmd !== "test-build" && (await running())) {
    console.log(url + " 已在运行，更新用 restart");
    process.exit(0);
  }
  const { build } = await import("vite");
  await build({
    configFile: false,
    envFile: false,
    plugins: [demoBuild()],
    root: here,
    publicDir: false,
    resolve: { alias: { "@": resolve(here, "..") } },
    css: { postcss: { plugins: [] } },
    build: { outDir: dist, emptyOutDir: true },
  });
  if (!cmd.endsWith("build")) {
    const log = openSync(join(local, "server.log"), "a");
    const proc = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        fileURLToPath(import.meta.url),
        real ? "real-serve" : "serve",
      ],
      { cwd: resolve(here, ".."), detached: true, stdio: ["ignore", log, log] },
    );
    proc.unref();
    for (let i = 0; i < 60; i++) {
      await wait(150);
      if ((await running()) && owner().pid === proc.pid) {
        console.log(url);
        process.exit(0);
      }
      if (proc.exitCode !== null) break;
    }
    throw Error("启动失败，请核查端口及 " + join(local, "server.log"));
  }
}
