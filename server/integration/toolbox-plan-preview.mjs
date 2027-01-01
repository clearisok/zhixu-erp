// Disposable loopback demonstration. The test transport prevents all ERP networking.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { isolatedTools, missing, source, writeExamples } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";

assert(!missing && process.argv[2] === "--offline", "Offline QA installation required");
const hooks = [];
const t = { after: fn => hooks.unshift(fn) };
async function close() {
  for (const fn of hooks.splice(0)) await fn();
}

async function preview() {
  const f = await startFulfillment(t, { cookieScope: "trial289" });
  const tools = await isolatedTools(t, { planDrafts: true });
  writeExamples(tools.base);
  const policy = {
    site: createToolSite(source, "public", tools.socket, "simulation"),
    audience: { upload: new Set(), reconcile: new Set() },
    enabled: new Set(["plan"]), allPlanUsers: true,
  };
  const site = await f.serve("enabled", { ...await syntheticEdition(f.pool), personalAccount: tools.port }, policy);
  for (const [role, username] of [["finance", "sample-one"], ["buyer", "sample-two"]]) {
    const actor = (await f.request(role, "auth/me")).user.id;
    const bound = await tools.port(actor, { action: "save", username, password: randomUUID(),
      consent: true, revision: (await tools.port(actor, { action: "view" })).revision });
    assert(bound.connected);
    if (role === "finance") await writeFile(join(tools.storage, actor, "offline-scenario"), "manual large");
  }
  const server = createServer(async (req, res) => {
    const home = "127.0.0.1:" + server.address().port;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Frame-Options", "DENY");
    if (req.headers.host !== home) return res.writeHead(403).end();
    try {
      if (req.method === "POST" && ["/sheet", "/pp"].includes(req.url)) {
        if (req.headers.origin !== "http://" + home) return res.writeHead(403).end();
        const cookie = await f.login(req.url === "/pp" ? "finance" : "buyer", site);
        return res.writeHead(303, { "Set-Cookie": cookie + "; Path=/; HttpOnly; SameSite=Strict",
          Location: site + "/toolbox/plan#new" }).end();
      }
      if (req.method === "GET" && req.url === "/sample.xlsx")
        return res.writeHead(200, { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": "attachment; filename=sample.xlsx" }).end(await readFile(join(tools.base, "plan-draft.xlsx")));
      if (req.method !== "GET" || req.url !== "/") return res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>开票需求测试 · WeaveOps</title>
<style>body{color:#192948;font:16px/1.65 system-ui;max-width:640px;margin:9vh auto;padding:0 22px}
section{border-top:1px solid #dde4f1;margin-top:28px;padding-top:8px}h1{font-size:28px}h2{font-size:19px}
a{color:#374dc4}button{font:inherit;background:#4156da;border:0;border-radius:8px;padding:8px 18px;color:white;cursor:pointer}</style>
<main><h1>开票需求测试</h1><p>本机模拟艾诺科。只用下方样例，两个入口分别使用独立测试账号，切换前请先关闭上一个测试页。</p>
<section><h2>已有付款单</h2><p>进入后选择「已有付款单」，输入 <strong>PP9900001</strong> 和 <strong>332.41</strong> 元。原额 335.00 元，67 行分为 7 组。</p>
<form action="/pp" method="post" target="_blank"><button>测试原草稿更新</button></form></section>
<section><h2>待应付表格</h2><p><a href="/sample.xlsx">下载样例表格</a>，导入后输入 <strong>30.00</strong> 元。</p>
<form action="/sheet" method="post" target="_blank"><button>测试表格建单</button></form></section></main></html>`);
    } catch {
      res.writeHead(503).end();
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(ok => server.close(ok)));
  console.log("Plan QA http://127.0.0.1:" + server.address().port + "/");
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, close);
}
try { await preview(); } catch (error) { await close(); throw error; }
