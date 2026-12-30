// Local, disposable QA only. The upstream worker has no IP transport.
// Use a unique local cookie namespace so a demo login cannot log out another site.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { isolatedTools, missing, source, writeExamples } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";
import { nextToolbox } from "../toolbox.ts";

assert(!missing && process.argv[2] === "--offline", "Use the offline QA installation");
const cleanups = [];
const t = {after: (fn) => cleanups.unshift(fn)};
let stopping = false;
async function close() {
  if (stopping) return;
  stopping = true;
  for (const fn of cleanups) await fn();
}
async function preview() {
  const f = await startFulfillment(t, {withUi:true, cookieScope:"trial315"});
  const actor = (await f.request("finance","auth/me")).user.id;
  const tools = await isolatedTools(t, {
    edgeUploadUsers:new Set([actor]),edgeReviewUsers:new Set([actor]),
    transport:"toolbox-edge-fixture.py",
  });
  writeExamples(tools.base);
  const result = await tools.port(actor, {action:"save",username:"sample-one",password:randomUUID(),
    consent:true,revision:(await tools.port(actor,{action:"view"})).revision});
  assert(result.connected);
  const site = createToolSite(source, "public", tools.socket, "intranet-simulation");
  const policy = nextToolbox({
    WEAVEOPS_NEXT_TOOLBOX:"1", WEAVEOPS_EDGE_ONLY:"1", WEAVEOPS_TOOLBOX_WRITES:"0",
    WEAVEOPS_TOOLBOX_ACTIONS:"upload,review", WEAVEOPS_TOOLBOX_UPLOAD_USERS:actor,
    WEAVEOPS_TOOLBOX_RECONCILE_USERS:actor, WEAVEOPS_EDGE_UPLOADS:"1", WEAVEOPS_EDGE_UPLOAD_USERS:actor,
    WEAVEOPS_EDGE_REVIEW_DRAFTS:"1", WEAVEOPS_EDGE_REVIEW_USERS:actor,
  }, site);
  const origin = await f.serve("enabled", {...await syntheticEdition(f.pool),personalAccount:tools.port},policy);
  const docs = new Set(["contract.pdf","invoice.pdf","review.pdf","split.pdf"]);
  const targets = new Set(["/toolbox/upload","/toolbox/reconcile"]);
  const server = createServer(async (req,res) => {
    try {
      const url = req.url;
      const base = "127.0.0.1:" + server.address().port;
      res.setHeader("Cache-Control","no-store");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
      if (req.headers.host !== base) return res.writeHead(403).end();
      if (req.method === "GET" && docs.has(url.slice(1))) {
        const file = url.slice(1);
        const data = await readFile(join(tools.base,file));
        return res.writeHead(200,{"Content-Type":"application/pdf",
          "Content-Disposition":'attachment; filename="'+file+'"'}).end(data);
      }
      if (req.method === "POST" && req.headers.origin === "http://" + base && targets.has(url)) {
        const cookie = await f.login("finance",origin);
        assert(cookie.startsWith("weaveops_trial315_session="));
        return res.writeHead(303,{"Set-Cookie":cookie+"; HttpOnly; SameSite=Strict; Path=/",
          Location:origin+url}).end();
      }
      if (req.method !== "GET" || url !== "/") return res.writeHead(404).end();
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
      res.end(`<!doctype html><html lang="zh-CN"><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>工具箱测试 · WeaveOps</title>
<style>body{margin:8vh auto;max-width:640px;padding:0 24px;font:16px/1.7 system-ui;color:#172a49}h1{font-size:26px}h2{margin:0;font-size:19px}section{margin:28px 0;border-top:1px solid #dce4ef;padding-top:24px}a{color:#274bc4;margin-right:16px;display:inline-block}button{background:#344bce;color:white;padding:10px 18px;font:inherit;border:0;border-radius:8px;cursor:pointer}form{margin-top:18px}</style>
<main><h1>工具箱测试</h1><p>本机模拟艾诺科。仅使用下方样例，不要导入真实资料或填写真实账号。所有操作仅保存在临时测试环境。</p>
<section><h2>合同和发票上传</h2><p>下载样例后进入上传页，选择文件。核对后可单份确认或批量上传。每份样例只办理一次。</p>
<a href="/contract.pdf">合同 PDF</a><a href="/invoice.pdf">发票 PDF</a><a href="/split.pdf">两份合同合并样例</a>
<form action="/toolbox/upload" method="post" target="_blank"><button>测试上传</button></form></section>
<section><h2>收票对账</h2><p>导入下方对账专用发票，核对 3 行合计 30.00 元。确认后查看模拟草稿单号和金额。</p>
<a href="/review.pdf">对账专用 PDF</a><form action="/toolbox/reconcile" method="post" target="_blank"><button>测试对账建单</button></form></section></main></html>`);
    } catch {
      res.writeHead(503).end("Offline preview unavailable");
    }
  });
  await new Promise((ok,fail)=>server.once("error",fail).listen(0,"127.0.0.1",ok));
  t.after(()=>new Promise(ok=>server.close(ok)));
  console.log("Toolbox QA http://127.0.0.1:"+server.address().port+"/");
  for (const sig of ["SIGTERM","SIGINT"]) process.once(sig,close);
}
try { await preview(); } catch (error) { await close(); throw error; }
