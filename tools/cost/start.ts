import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { localReader } from "./connector.ts";
import { Ledger } from "./ledger.ts";
import { localServer, type Assets } from "./local.ts";

export async function bundle(): Promise<Assets> {
  const output = await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    root: resolve("features/cost-tool"),
    logLevel: "error",
    css: { postcss: { plugins: [] } },
    resolve: { alias: { "@": resolve(".") } },
    build: { write: false },
  });
  const assets: Assets = new Map();
  if (!("output" in output)) throw new Error("无法构建本机页面");
  for (const item of output.output) {
    const mime = item.fileName.endsWith(".css")
      ? "text/css"
      : item.fileName.endsWith(".js")
        ? "text/javascript"
        : "text/html";
    assets.set(item.fileName === "index.html" ? "/" : "/" + item.fileName, {
      mime: mime + "; charset=utf-8",
      data: item.type === "asset" ? item.source : item.code,
    });
  }
  for (const file of ["weaveops-original.png", "weaveops-mark-64.png"])
    assets.set("/branding/" + file, {
      mime: "image/png",
      data: readFileSync(join("public/branding", file)),
    });
  const index = assets.get("/");
  if (!index) throw new Error("找不到本机核算入口");
  assets.set("/zhixu", index);
  return assets;
}

async function main() {
  process.umask(0o077);
  const assets = await bundle();
  const home = join(
    homedir(),
    "Library",
    "Application Support",
    "WeaveOps Cost",
  );
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const ledger = new Ledger(join(home, "cost-v1.sqlite"));
  const app = localServer(ledger, localReader(home), assets);
  app.on("error", () => {
    console.error("无法启动，请检查本机 4321 端口是否已占用");
    process.exitCode = 1;
    ledger.close();
  });
  app.listen(4321, "127.0.0.1", () =>
    console.log(
      "织序页面版  http://127.0.0.1:4321/zhixu\n独立版  http://127.0.0.1:4321/",
    ),
  );
}
if (process.argv[1]?.endsWith("/tools/cost/start.ts")) void main();
