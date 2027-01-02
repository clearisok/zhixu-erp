// Local, disposable QA only. The upstream worker has no IP transport.
// Use a unique local cookie namespace so a demo login cannot log out another site.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createApp } from "../app.ts";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";
import { syntheticEdition } from "./gps-fixture.mjs";
import { isolatedTools, missing, source, writeExamples } from "./toolbox-personal-fixture.mjs";
import { createToolSite } from "../toolbox-site.ts";
import { nextToolbox } from "../toolbox.ts";

assert(!missing && process.argv[2] === "--offline", "Use the offline QA installation");
const linked = process.argv[3] === "--linked";
const payments = process.argv[3] === "--payment";
const port = Number(process.argv[4] ?? 0);
assert(port === 0 || ((linked || payments) && Number.isInteger(port) && port >= 1024 && port <= 65535));
const cleanups = [];
const t = {after: (fn) => cleanups.unshift(fn)};
let stopping = false;
async function close() {
  if (stopping) return;
  stopping = true;
  for (const fn of cleanups) await fn();
}
// The additional loopback demo needs no ERP database. Its only identity is a
// random synthetic employee and its only connection is the IP-denied fixture.
// The integration suites exercise normal PostgreSQL-backed logins separately.
async function linkedDemo(actor, personalAccount, toolbox, landingPage) {
  const cookie = "weaveops_trial531_session=" + randomUUID();
  const allowedOrigins = [];
  const app = createApp({
    allowedOrigins, localCargo: true, localEdition: { personalAccount }, toolbox,
    identityAuthority: {
      mode: "session",
      resolve: async req => req.headers.cookie?.split(/;\s*/).includes(cookie) ? {userId:actor} : undefined,
    },
  });
  const server = createServer((req, res) => {
    const url = req.url;
    if (req.headers.host !== "127.0.0.1:" + server.address().port) return res.writeHead(403).end();
    if (req.method === "GET" && (url === "/toolbox" || url === "/system-settings/ainuoke-account"))
      return res.writeHead(303, {Location: landingPage()}).end();
    if (!(url === "/toolbox/upload" || url === "/toolbox/reconcile" || url === "/toolbox/reconcile/invoices" ||
          url === "/api/v1/toolbox" || url.startsWith("/api/v1/toolbox/ui/") ||
          url.startsWith("/api/v1/toolbox/tasks/") ||
          (req.method === "GET" && url === "/api/v1/me/ainuoke-account")))
      return res.writeHead(404).end();
    app(req, res);
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  t.after(() => new Promise(ok => server.close(ok)));
  const origin = "http://127.0.0.1:" + server.address().port;
  allowedOrigins.push(origin);
  return {origin, cookie};
}
async function preview() {
  const cookieScope = payments ? "trial359" : linked ? "trial531" : "trial315";
  const f = linked ? null : await startFulfillment(t, {withUi:true, cookieScope});
  const actor = linked ? randomUUID() : (await f.request("finance","auth/me")).user.id;
  const tools = await isolatedTools(t, {
    edgeUploadUsers: new Set([actor]),
    ...(linked ? {edgeReviewUsers:new Set([actor])} : {}),
    transport:"toolbox-edge-fixture.py",
  });
  if (!payments) writeExamples(tools.base);
  const result = await tools.port(actor, {action:"save",username:"sample-one",password:randomUUID(),
    consent:true,revision:(await tools.port(actor,{action:"view"})).revision});
  assert(result.connected);
  if (linked) await writeFile(join(tools.storage,actor,"offline-scenario"), "paired invoices");
  const site = createToolSite(source, "public", tools.socket, "intranet-simulation");
  const policy = nextToolbox({
    WEAVEOPS_NEXT_TOOLBOX:"1", WEAVEOPS_EDGE_ONLY:"1", WEAVEOPS_TOOLBOX_WRITES:"0",
    WEAVEOPS_TOOLBOX_ACTIONS:payments ? "upload,plan,review" : linked ? "upload,review" : "upload",
    WEAVEOPS_TOOLBOX_UPLOAD_USERS:actor,
    ...(payments ? {WEAVEOPS_TOOLBOX_RECONCILE_USERS:actor} : {}),
    ...(linked ? {WEAVEOPS_TOOLBOX_RECONCILE_USERS:actor, WEAVEOPS_EDGE_REVIEW_DRAFTS:"1", WEAVEOPS_EDGE_REVIEW_USERS:actor} : {}),
    WEAVEOPS_EDGE_UPLOADS:"1", WEAVEOPS_EDGE_UPLOAD_USERS:actor,
  }, site);
  const demo = linked ? await linkedDemo(actor, tools.port, policy,
    () => "http://127.0.0.1:" + server.address().port + "/") : null;
  const origin = demo?.origin ?? await f.serve("enabled", {...await syntheticEdition(f.pool),personalAccount:tools.port},policy);
  const entry = payments ? "/toolbox/reconcile" : "/toolbox/upload";
  const heading = payments ? "付款资料核对 · 本机验收" : linked ? "已上传发票对账测试" : "合同和发票手动上传测试";
  const docs = new Set(payments ? [] : linked ? ["linked.pdf","linked-1.pdf","linked-2.pdf"] : ["contract.pdf", "invoice.pdf", "split.pdf"]);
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
      if (req.method === "POST" && req.headers.origin === "http://" + base && url === entry) {
        const cookie = demo?.cookie ?? await f.login("finance",origin);
        assert(cookie.startsWith(`weaveops_${cookieScope}_session=`));
        return res.writeHead(303,{"Set-Cookie":cookie+"; HttpOnly; SameSite=Strict; Path=/",
          Location:origin+url}).end();
      }
      if (req.method !== "GET" || url !== "/") return res.writeHead(404).end();
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
      res.end(`<!doctype html><html lang="zh-CN"><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${heading} · WeaveOps</title>
<style>body{margin:8vh auto;max-width:640px;padding:0 24px;font:16px/1.7 system-ui;color:#172a49}h1{font-size:26px}h2{margin:0;font-size:19px}section{margin:28px 0;border-top:1px solid #dce4ef;padding-top:24px}a{color:#274bc4;margin-right:16px;display:inline-block}button{background:#344bce;color:white;padding:10px 18px;font:inherit;border:0;border-radius:8px;cursor:pointer}form{margin-top:18px}</style>
<main><h1>${heading}</h1><p>本机模拟艾诺科，不连接真实内网。请仅使用下方合成样例，别导入真实资料或填写真实账号。</p>
${payments ? `<section><h2>合成付款申请</h2>
<p>资料齐全可试 PP0000001、PP00000001 或 PP000000001。</p>
<p>缺件可试 PP0000002，损坏实票可试 PP0000003，无权查看可试 PP0000004。</p>
<p>下载时请允许本站保存多个文件，核对两份 PDF。此处不会写入真实艾诺科。</p>` :
linked ? `<section><h2>两张同供应商发票</h2><p>选择合并样例，或分两批导入单张样例。模拟上传后勾选两张发票，点击「发起对账」。核对后可取消或确认模拟草稿。</p>
<a href="/linked.pdf">合并样例</a><a href="/linked-1.pdf">单张 1</a><a href="/linked-2.pdf">单张 2</a>` : `
<section><h2>下载测试样例</h2><p>导入文件后只核对。确认前可取消，手动确认后可查模拟回执。重复提交同一份文件不会再次上传。</p>
<a href="/contract.pdf">合同 PDF</a><a href="/invoice.pdf">发票 PDF</a><a href="/split.pdf">两份合同合并样例</a>`}
<form action="${entry}" method="post" target="_blank" rel="noopener"><button>${payments ? "打开付款资料核对" : "测试上传"}</button></form></section>
</main></html>`);
    } catch {
      res.writeHead(503).end("Offline preview unavailable");
    }
  });
  await new Promise((ok,fail)=>server.once("error",fail).listen(port,"127.0.0.1",ok));
  t.after(()=>new Promise(ok=>server.close(ok)));
  console.log("Toolbox QA http://127.0.0.1:"+server.address().port+"/");
  for (const sig of ["SIGTERM","SIGINT"]) process.once(sig,close);
}
try { await preview(); } catch (error) { await close(); throw error; }
